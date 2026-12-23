const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createUserscriptHarness, jsonResponse, configureAccounts } = require('./helpers/userscript-harness.cjs');
const { creditTracker } = require('./fixtures/synthetic-credits.cjs');

const SAVED_CREDITS_KEY = 'card_offer_hub_amex_saved_credits_v1';
const plain = value => JSON.parse(JSON.stringify(value));
const answer = (...trackers) => request => jsonResponse([{ accountToken: request.body[0].accountToken, trackers }]);
function configureCreditCards(harness, roles) {
    configureAccounts(harness, Object.keys(roles));
    for (const account of harness.state.accounts) if (roles[account.token] !== undefined) account.supplementary = roles[account.token];
}
function rawAccount(token, overrides = {}) {
    return { account_token: token, product: { description: 'Test Gold' }, ...overrides };
}

test('only money credits are kept, and an unreadable one is counted instead of guessed', () => {
    const { normalizeCreditTrackers } = createUserscriptHarness();
    const result = normalizeCreditTrackers([{ trackers: [
        creditTracker('dining', { benefitName: ' $10  Dining Credit ', total: '10.00', used: '4.50' }),
        creditTracker('big', { total: '$1,200.00', used: '200.00', remaining: undefined, tracker: { targetAmount: '$1,200.00', spentAmount: '200.00', targetUnit: 'MONETARY' } }),
        creditTracker('spend-goal', { category: 'spend' }), creditTracker('lounge', { unit: 'PASSES' }),
        creditTracker('no-amount', { total: 'N/A' }), creditTracker('bad-date', { end: '2026-13-45' }),
        creditTracker('reversed', { start: '2026-12-31', end: '2026-12-01' }), creditTracker('new-kind', { category: 'something-new' }), null
    ] }], 'card-a');
    assert.deepEqual(plain(result), { unrecognized: 5, credits: [
        { id: 'sor-dining', name: '$10 Dining Credit', total: 10, remaining: 5.5, symbol: '$', start: '2026-12-01', end: '2026-12-31' },
        { id: 'sor-big', name: 'Credit big', total: 1200, remaining: 1000, symbol: '$', start: '2026-12-01', end: '2026-12-31' }
    ] });
});

test('an unknown answer, or one about another card, is an error and never "no credits"', () => {
    const { normalizeCreditTrackers } = createUserscriptHarness();
    for (const payload of [null, {}, [], [{ accountToken: 'card-b', trackers: [] }], [{ accountToken: 'card-a' }]]) {
        assert.throws(() => normalizeCreditTrackers(payload, 'card-a'), /does not recognize/);
    }
    assert.deepEqual(plain(normalizeCreditTrackers([{ accountToken: 'card-a', trackers: [] }], 'card-a')), { credits: [], unrecognized: 0 });
});

test('supplementary cards are recognized by relationship or by nesting', () => {
    const { normalizeAccounts } = createUserscriptHarness();
    const accounts = normalizeAccounts([
        rawAccount('basic', { account: { relationship: 'BASIC' }, supplementary_accounts: [rawAccount('nested'), rawAccount('nested-basic', { relationship: 'BASIC' })] }),
        rawAccount('flat-supplementary', { relationship: 'SUPP' }), rawAccount('unmarked')
    ]);
    assert.deepEqual(Array.from(accounts, account => [account.token, account.supplementary]),
        [['basic', false], ['nested', true], ['nested-basic', false], ['flat-supplementary', true], ['unmarked', false]]);
});

test('a check sends one serial request per selected primary card and saves each result', async () => {
    const harness = createUserscriptHarness(answer(creditTracker('dining')));
    configureCreditCards(harness, { 'card-a': false, 'card-extra': true, 'card-b': false, 'card-unselected': false });
    harness.state.whitelist.delete('card-unselected');
    const messages = [];
    await harness.startCreditCheck(message => messages.push(message));
    assert.deepEqual(harness.requests.map(request => request.body), ['card-a', 'card-b'].map(accountToken => [{ accountToken, locale: 'en-US', limit: 'ALL' }]));
    for (const request of harness.requests) {
        assert.equal(request.url, 'https://functions.americanexpress.com/ReadBestLoyaltyBenefitsTrackers.v1');
        assert.deepEqual(plain(request.options.headers), { Accept: '*/*', 'Content-Type': 'application/json' });
    }
    assert.equal(harness.maximumActiveRequests(), 1);
    assert.ok(harness.requests[1].startedAt - harness.requests[0].startedAt >= 500, 'requests keep the normal spacing');
    const saved = harness.userscriptStorage.get(SAVED_CREDITS_KEY);
    assert.equal(saved.schemaVersion, 1);
    assert.deepEqual(saved.cards.map(card => [card.accountToken, card.credits.length]), [['card-a', 1], ['card-b', 1]]);
    assert.equal(messages.at(-1), 'Checked 2 cards: 2 credits found.');
    assert.equal(harness.state.busy, null);
});

test('cards saved without a role are looked up once, from page data when possible', async () => {
    const accounts = [rawAccount('card-a', { account: { relationship: 'BASIC' } }), rawAccount('card-extra', { account: { relationship: 'SUPP' } })];
    const fromPage = createUserscriptHarness(answer(), { initialState: { accounts } });
    configureCreditCards(fromPage, { 'card-a': undefined, 'card-extra': undefined });
    await fromPage.startCreditCheck();
    assert.deepEqual(fromPage.requests.map(request => request.body[0].accountToken), ['card-a']);
    const savedAccounts = fromPage.userscriptStorage.get(fromPage.SETTINGS.savedCardsKey).accounts;
    assert.deepEqual(savedAccounts.map(account => account.supplementary), [false, true], 'the role is saved for next time');

    const fromMember = createUserscriptHarness(request => request.url.endsWith('/member') ? jsonResponse({ accounts }) : answer()(request));
    configureCreditCards(fromMember, { 'card-a': undefined, 'card-extra': undefined });
    await fromMember.startCreditCheck();
    await fromMember.startCreditCheck();
    assert.equal(fromMember.requests.filter(request => request.url.endsWith('/member')).length, 1);
    assert.equal(fromMember.requests.length, 3);
});

test('only additional-cardholder cards selected sends no credit request', async () => {
    const harness = createUserscriptHarness();
    configureCreditCards(harness, { 'card-extra': true });
    await harness.startCreditCheck();
    assert.equal(harness.requests.length, 0);
    assert.match(harness.state.status, /belong to the primary card/);
});

test('an error stops the check, is not retried and keeps what was already saved', async () => {
    for (const [failure, message] of [[() => jsonResponse({}, 500), /Stopped at Test card-b: HTTP 500/], [() => jsonResponse({}, 429), /HTTP 429/],
        [() => { throw new TypeError('Failed to fetch'); }, /most likely its rate limit/], [() => jsonResponse([]), /does not recognize/]]) {
        const harness = createUserscriptHarness(request => request.body[0].accountToken === 'card-b' ? failure() : answer(creditTracker('new'))(request));
        configureCreditCards(harness, { 'card-a': false, 'card-b': false, 'card-c': false });
        const earlier = { accountToken: 'card-b', cardName: 'Test card-b', checkedAt: 1, unrecognized: 0, credits: [] };
        harness.userscriptStorage.set(SAVED_CREDITS_KEY, { schemaVersion: 1, cards: [earlier, { ...earlier, accountToken: 'card-removed' }] });
        await harness.startCreditCheck();
        assert.equal(harness.requests.length, 2, 'card-c is not asked after the failure');
        assert.match(harness.state.status, message);
        assert.match(harness.state.status, /1 card was checked and saved/);
        assert.deepEqual(harness.userscriptStorage.get(SAVED_CREDITS_KEY).cards.map(card => [card.accountToken, card.checkedAt > 1]),
            [['card-b', false], ['card-a', true]], 'a card you no longer select is dropped, the rest stays');
        assert.equal(harness.state.busy, null);
    }
});

test('Stop ends the check before the next card', async () => {
    const harness = createUserscriptHarness(request => { harness.cancelRun(); return answer(creditTracker('dining'))(request); });
    configureCreditCards(harness, { 'card-a': false, 'card-b': false });
    await harness.startCreditCheck();
    assert.equal(harness.requests.length, 1);
    assert.match(harness.state.status, /Stopped/);
});

test('an unknown saved format is not overwritten, and a failed save is reported', async () => {
    const future = { schemaVersion: 9, valuable: 'keep' };
    const harness = createUserscriptHarness(answer(creditTracker('dining')), { userscriptStorage: new Map([[SAVED_CREDITS_KEY, future]]) });
    configureCreditCards(harness, { 'card-a': false });
    await harness.startCreditCheck();
    assert.deepEqual(harness.userscriptStorage.get(SAVED_CREDITS_KEY), future);
    assert.match(harness.state.status, /not overwritten/);

    const failing = createUserscriptHarness(answer(creditTracker('dining')), { onSave: key => { if (key === SAVED_CREDITS_KEY) throw new Error('No storage'); } });
    configureCreditCards(failing, { 'card-a': false });
    await failing.startCreditCheck();
    assert.match(failing.state.status, /Could not save card credits/);
});

test('the check is blocked while busy, cooling down or without selected cards', async () => {
    const harness = createUserscriptHarness();
    assert.match(harness.creditCheckBlockedReason(), /Detect and select/);
    configureCreditCards(harness, { 'card-a': false });
    assert.equal(harness.creditCheckBlockedReason(), '');
    harness.state.busy = 'scan';
    assert.match(harness.creditCheckBlockedReason(), /Wait for the current/);
    harness.state.busy = null;
    harness.state.cooldownUntil = Date.now() * 2;
    assert.match(harness.creditCheckBlockedReason(), /cooling down/);
    await harness.startCreditCheck();
    assert.equal(harness.requests.length, 0);
});
