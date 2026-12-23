// Same-origin account list. Card detection and the signed-in check both read it.
const AMEX_MEMBER_URL = 'https://global.americanexpress.com/api/servicing/v1/member';

// Same rule as Amex's own card switcher: a card is canceled when either status
// list says CANCELED. Canceled cards cannot take offers, so they are never listed.
function isCanceledAmexAccount(account) {
    const statuses = [account.status?.account_status, account.status?.card_status].flatMap(list => Array.isArray(list) ? list : []);
    return statuses.some(value => typeof value === 'string' && value.toUpperCase() === 'CANCELED');
}

// An additional cardholder's card shares the primary card's credits. Amex marks
// it with relationship SUPP, or lists it under the primary card.
function isSupplementaryAmexAccount(account, nestedUnderPrimary) {
    const relationship = account.account?.relationship ?? account.relationship;
    return typeof relationship === 'string' && relationship ? relationship.toUpperCase() !== 'BASIC' : nestedUnderPrimary;
}

function normalizeAccounts(accountList) {
    const accounts = new Map();
    function visit(account, nestedUnderPrimary) {
        if (!account || typeof account !== 'object') return;
        // A canceled basic card can still carry active supplementary cards below.
        if (typeof account.account_token === 'string' && account.account_token && !isCanceledAmexAccount(account)) {
            const cardType = account.product?.description || 'Amex card';
            const cardholder = account.profile?.first_name || '';
            const displayNumber = account.account?.display_account_number || '';
            accounts.set(account.account_token, {
                token: account.account_token,
                cardName: [cardType, cardholder, displayNumber ? `(${displayNumber})` : ''].filter(Boolean).join(' · '),
                supplementary: isSupplementaryAmexAccount(account, nestedUnderPrimary)
            });
        }
        if (Array.isArray(account.supplementary_accounts)) account.supplementary_accounts.forEach(nested => visit(nested, true));
    }
    accountList.forEach(account => visit(account, false));
    return [...accounts.values()];
}

function accountsFromPage(pageState) {
    for (const moduleName of ['axp-consumer-context-switcher', 'axp-loyalty-root']) {
        const products = pageState?.modules?.[moduleName]?.products?.details?.types?.CARD_PRODUCT?.productsList;
        if (products && typeof products === 'object') {
            const accounts = normalizeAccounts(Object.values(products));
            if (accounts.length) return accounts;
        }
    }
    return Array.isArray(pageState?.accounts) ? normalizeAccounts(pageState.accounts) : [];
}

async function detectAccountSnapshot({ forceRefresh = false } = {}) {
    if (!forceRefresh) {
        try {
            const accounts = accountsFromPage(readPageState());
            if (accounts.length) return { accounts, source: 'existing page data; no network request' };
        } catch {
            log('Page card data is unavailable. Trying one account-list request.');
        }
    }
    // One fallback or explicit refresh request; never iterate through cards here.
    const member = await requestJson(AMEX_MEMBER_URL, {
        validateResponse: payload => Array.isArray(payload?.accounts) && normalizeAccounts(payload.accounts).length > 0
    });
    if (!Array.isArray(member?.accounts)) throw new Error('Account-list format was not recognized. Open the Amex Offers page and reload.');
    const accounts = normalizeAccounts(member.accounts);
    if (!accounts.length) throw new Error('No active cards were found in this session.');
    return { accounts, source: 'one account-list request' };
}
