// Reads the credit trackers of your selected primary cards, one request per card,
// only after a click in the Card credits dialog. It never changes anything at Amex.
function creditCheckBlockedReason() {
    if (state.busy) return 'Wait for the current Amex action to finish.';
    if (!state.detected || !selectedAccounts().length) return 'Detect and select your cards in the Amex panel first.';
    if (Date.now() < state.cooldownUntil) return 'Amex is cooling down after a rate limit. Try again when the timer ends.';
    return state.storageError || state.savedCardsError;
}

// Cards saved by an older version do not say whether they are supplementary.
// Page data usually answers; otherwise this is one account-list request.
async function resolveSupplementaryCards() {
    if (selectedAccounts().every(account => typeof account.supplementary === 'boolean')) return;
    const { accounts } = await detectAccountSnapshot();
    const roles = new Map(accounts.map(account => [account.token, account.supplementary]));
    for (const account of state.accounts) if (roles.has(account.token)) account.supplementary = roles.get(account.token);
    persistCardSettings();
}

async function startCreditCheck(report = () => {}) {
    const tell = message => { setStatus(message); report(message); };
    const blockedReason = creditCheckBlockedReason();
    if (blockedReason) return tell(blockedReason);
    let checked = 0, found = 0, unrecognized = 0, cardName = '';
    return runAmexAction('credits', async () => {
        tell('Checking which cards are primary cards…');
        await resolveSupplementaryCards();
        const accounts = selectedAccounts().filter(account => !account.supplementary);
        if (!accounts.length) return tell('Only additional-cardholder cards are selected. Their credits belong to the primary card; select it to check them.');
        for (const account of accounts) {
            requireActiveRequest();
            cardName = account.cardName;
            tell(`Checking credits ${checked + 1}/${accounts.length}: ${cardName}`);
            const result = await readCardCredits(account.token);
            saveCardCredits(account, result);
            checked++;
            found += result.credits.length;
            unrecognized += result.unrecognized;
        }
        tell(`Checked ${checked} ${checked === 1 ? 'card' : 'cards'}: ${found} ${found === 1 ? 'credit' : 'credits'} found.`
            + (unrecognized ? ` ${unrecognized} more could not be read; check them at Amex.` : ''));
    }, error => tell(`${cardName ? `Stopped at ${cardName}: ` : ''}${error.message} ${checked} ${checked === 1 ? 'card was' : 'cards were'} checked and saved.`));
}
