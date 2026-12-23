const test = require('node:test');
const assert = require('node:assert/strict');
const { createHarness, jsonResponse, selectCards } = require('./helpers/userscript-harness.cjs');
const { listing, offer, endpoint } = require('./fixtures/offers-response.cjs');

const MINUTE = 60 * 1000;

// The harness clock jumps forward on every timer, so a whole hour runs in one turn.
async function settle(harness) {
    for (let round = 0; round < 200 && harness.chaseSessionKeepAlive.getStatus().active; round++) {
        await new Promise(resolve => setImmediate(resolve));
    }
}

test('loading the script sends nothing and schedules no signed-in check', () => {
    const harness = createHarness(() => { throw new Error('must not fetch'); });
    assert.equal(harness.requests.length, 0);
    assert.equal(harness.chaseSessionKeepAlive.getStatus().active, false);
});

test('one click reads the card the page last used every four minutes, then stops after the hour', async () => {
    const harness = createHarness(() => jsonResponse(listing('101', [offer('synthetic-new-offer')])));
    const savedOffers = harness.state.offers;
    harness.toggleSessionKeepAlive();
    await settle(harness);
    assert.equal(harness.requests.length, 15);
    for (const request of harness.requests) {
        assert.equal(request.method, 'GET');
        assert.equal(request.credentials, 'same-origin');
        assert.equal(request.redirect, 'error');
        assert.equal(new URL(request.url, 'https://secure.chase.com').pathname, new URL(endpoint).pathname);
        assert.deepEqual(JSON.parse(request.headers['path-params']).primaryDigitalAccountIdentifierList, ['101']);
    }
    const gaps = harness.requests.slice(1).map((request, index) => request.startedAt - harness.requests[index].startedAt);
    assert.ok(gaps.every(gap => gap >= 4 * MINUTE && gap < 5 * MINUTE), `gaps: ${gaps}`);
    assert.equal(harness.maximumActive(), 1);
    assert.match(harness.chaseSessionKeepAlive.getStatus().message, /hour is up/);
    assert.equal(harness.state.offers, savedOffers);
    assert.equal(harness.state.busy, false);
    assert.equal(harness.state.activeAction, null);
});

test('a signed-out answer ends the keep-alive after one request', async () => {
    const harness = createHarness(() => jsonResponse({}, 401));
    harness.toggleSessionKeepAlive();
    await settle(harness);
    assert.equal(harness.requests.length, 1);
    const status = harness.chaseSessionKeepAlive.getStatus();
    assert.equal(status.active, false);
    assert.match(status.message, /HTTP 401\. Sign in/);
    assert.equal(harness.state.busy, false);
});

test('a sign-in redirect (network error) ends the keep-alive with a plain explanation', async () => {
    const harness = createHarness(() => { throw new TypeError('Failed to fetch'); });
    harness.toggleSessionKeepAlive();
    await settle(harness);
    assert.equal(harness.requests.length, 1);
    assert.match(harness.chaseSessionKeepAlive.getStatus().message, /did not answer the signed-in check/);
});

test('without a captured Chase session the keep-alive stops at once and sends nothing', async () => {
    const harness = createHarness(() => { throw new Error('must not fetch'); }, { seedSession: false });
    harness.toggleSessionKeepAlive();
    await settle(harness);
    assert.equal(harness.requests.length, 0);
    assert.match(harness.chaseSessionKeepAlive.getStatus().message, /Wait for Chase Offers to finish loading/);
});

test('a running task or another tab holding the lock makes the check skip without a request', async () => {
    const busy = createHarness(() => { throw new Error('must not fetch'); });
    busy.state.busy = true;
    busy.toggleSessionKeepAlive();
    await settle(busy);
    assert.equal(busy.requests.length, 0);
    assert.match(busy.chaseSessionKeepAlive.getStatus().message, /hour is up/);

    const otherTab = createHarness(() => { throw new Error('must not fetch'); }, { locked: true });
    otherTab.toggleSessionKeepAlive();
    await settle(otherTab);
    assert.equal(otherTab.requests.length, 0);
});

test('the check does not disturb a later scan of the selected cards', async () => {
    const harness = createHarness(() => jsonResponse(listing('101', [offer('synthetic-offer-a')])));
    harness.toggleSessionKeepAlive();
    await settle(harness);
    selectCards(harness, ['101']);
    await harness.scanOffers();
    assert.equal(harness.state.offers.length, 1);
    assert.equal(harness.state.busy, false);
});
