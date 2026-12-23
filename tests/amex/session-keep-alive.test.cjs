const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createUserscriptHarness, jsonResponse } = require('./helpers/userscript-harness.cjs');

const MINUTE = 60 * 1000;

// The harness clock jumps forward on every timer, so a whole hour runs in one turn.
async function settle(harness) {
    for (let round = 0; round < 200 && harness.amexSessionKeepAlive.getStatus().active; round++) {
        await new Promise(resolve => setImmediate(resolve));
    }
}

function memberResponse() {
    return jsonResponse({ accounts: [{ account_token: 'card-a', product: { description: 'Test Gold' } }] });
}

test('loading the script sends nothing and schedules no signed-in check', () => {
    const harness = createUserscriptHarness();
    assert.equal(harness.requests.length, 0);
    assert.equal(harness.amexSessionKeepAlive.getStatus().active, false);
});

test('one click reads the same-origin account list every four minutes, then stops after the hour', async () => {
    const harness = createUserscriptHarness(() => memberResponse());
    harness.toggleSessionKeepAlive();
    await settle(harness);
    assert.equal(harness.requests.length, 15);
    for (const request of harness.requests) {
        assert.equal(request.url, harness.AMEX_MEMBER_URL);
        assert.equal(request.options.method, 'GET');
        assert.equal(request.options.credentials, 'include');
        assert.equal(request.body, null);
    }
    const gaps = harness.requests.slice(1).map((request, index) => request.startedAt - harness.requests[index].startedAt);
    assert.ok(gaps.every(gap => gap >= 4 * MINUTE && gap < 5 * MINUTE), `gaps: ${gaps}`);
    assert.equal(harness.maximumActiveRequests(), 1);
    const status = harness.amexSessionKeepAlive.getStatus();
    assert.equal(status.active, false);
    assert.match(status.message, /hour is up/);
    assert.equal(harness.state.busy, null);
    assert.equal(harness.state.offersByAccount.size, 0);
});

test('a signed-out answer ends the keep-alive after one request', async () => {
    const harness = createUserscriptHarness(() => jsonResponse({}, 401));
    harness.toggleSessionKeepAlive();
    await settle(harness);
    assert.equal(harness.requests.length, 1);
    const status = harness.amexSessionKeepAlive.getStatus();
    assert.equal(status.active, false);
    assert.match(status.message, /HTTP 401: you are probably signed out/);
    assert.equal(harness.state.busy, null);
});

test('a running task or another tab holding the lock makes the check skip without a request', async () => {
    const busy = createUserscriptHarness(() => memberResponse());
    busy.state.busy = 'scan';
    busy.toggleSessionKeepAlive();
    await settle(busy);
    assert.equal(busy.requests.length, 0);
    assert.match(busy.amexSessionKeepAlive.getStatus().message, /hour is up/);
    assert.equal(busy.state.busy, 'scan');

    const otherTab = createUserscriptHarness(() => memberResponse(), { locked: true });
    otherTab.toggleSessionKeepAlive();
    await settle(otherTab);
    assert.equal(otherTab.requests.length, 0);
    assert.match(otherTab.amexSessionKeepAlive.getStatus().message, /hour is up/);
});

test('a 429 cooldown skips the check instead of sending into it', async () => {
    const harness = createUserscriptHarness(() => memberResponse());
    harness.state.cooldownUntil = Number.MAX_SAFE_INTEGER;
    harness.toggleSessionKeepAlive();
    await settle(harness);
    assert.equal(harness.requests.length, 0);
});

test('a 429 on the check itself stops the keep-alive and keeps the cooldown', async () => {
    const harness = createUserscriptHarness(() => jsonResponse({}, 429, { 'Retry-After': '600' }));
    harness.toggleSessionKeepAlive();
    await settle(harness);
    assert.equal(harness.requests.length, 1);
    assert.equal(harness.amexSessionKeepAlive.getStatus().active, false);
    assert.ok(harness.state.cooldownUntil > harness.requests[0].startedAt);
});
