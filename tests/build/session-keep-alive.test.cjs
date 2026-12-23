const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runInNewContext } = require('node:vm');
const { readPublishedSharedRuntime } = require('../helpers/published-issuer-source.cjs');

const MINUTE = 60 * 1000;

// A manual clock: timers fire only when the test advances time.
function keepAliveHarness() {
    let now = 1_000_000;
    let nextTimerId = 1;
    const timers = new Map();
    class TestDate extends Date { static now() { return now; } }
    const context = {
        Date: TestDate,
        setTimeout(callback, milliseconds) {
            const id = nextTimerId++;
            timers.set(id, { callback, at: now + milliseconds });
            return id;
        },
        clearTimeout(id) { timers.delete(id); }
    };
    runInNewContext(`${readPublishedSharedRuntime()}
globalThis.access = { createHubSessionKeepAlive, HUB_KEEP_ALIVE_DURATION_MILLISECONDS, HUB_KEEP_ALIVE_INTERVAL_MILLISECONDS };`, context);
    async function settle() {
        for (let round = 0; round < 10; round++) await new Promise(resolve => setImmediate(resolve));
    }
    async function advance(milliseconds) {
        const target = now + milliseconds;
        for (;;) {
            const due = [...timers.entries()].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
            if (!due) break;
            timers.delete(due[0]);
            now = due[1].at;
            due[1].callback();
            await settle();
        }
        now = target;
        await settle();
    }
    return { ...context.access, timers, advance, settle, now: () => now };
}

function createController(harness, runCheck) {
    const changes = [];
    const controller = harness.createHubSessionKeepAlive({ runCheck, onChange: status => changes.push(status) });
    return { controller, changes };
}

test('the defaults are one hour, checked every four minutes', () => {
    const harness = keepAliveHarness();
    assert.equal(harness.HUB_KEEP_ALIVE_DURATION_MILLISECONDS, 60 * MINUTE);
    assert.equal(harness.HUB_KEEP_ALIVE_INTERVAL_MILLISECONDS, 4 * MINUTE);
});

test('creating the controller is passive: no timer and no check until start', async () => {
    const harness = keepAliveHarness();
    let checks = 0;
    const { controller } = createController(harness, async () => { checks++; return 'checked'; });
    await harness.advance(120 * MINUTE);
    assert.equal(checks, 0);
    assert.equal(harness.timers.size, 0);
    assert.equal(controller.getStatus().active, false);
});

test('start checks at once, then every four minutes, and ends by itself after one hour', async () => {
    const harness = keepAliveHarness();
    const checkTimes = [];
    const startedAt = harness.now();
    const { controller } = createController(harness, async () => { checkTimes.push(harness.now() - startedAt); return 'checked'; });
    controller.start();
    await harness.settle();
    assert.equal(controller.getStatus().active, true);
    assert.equal(controller.getStatus().endsAt, startedAt + 60 * MINUTE);
    await harness.advance(90 * MINUTE);
    assert.deepEqual(checkTimes, Array.from({ length: 15 }, (_, index) => index * 4 * MINUTE));
    const status = controller.getStatus();
    assert.equal(status.active, false);
    assert.match(status.message, /hour is up/);
    assert.equal(harness.timers.size, 0);
});

test('a skipped check sends nothing new and keeps the schedule; only a real check updates the last-check time', async () => {
    const harness = keepAliveHarness();
    const answers = ['skipped', 'checked', 'skipped'];
    const { controller } = createController(harness, async () => answers.shift() ?? 'checked');
    controller.start();
    await harness.settle();
    assert.equal(controller.getStatus().lastCheckedAt, 0);
    await harness.advance(4 * MINUTE);
    const checkedAt = controller.getStatus().lastCheckedAt;
    assert.equal(checkedAt, harness.now());
    await harness.advance(4 * MINUTE);
    assert.equal(controller.getStatus().lastCheckedAt, checkedAt);
    assert.equal(controller.getStatus().active, true);
});

test('a failed check ends the keep-alive with its reason and never retries', async () => {
    const harness = keepAliveHarness();
    let checks = 0;
    const { controller } = createController(harness, async () => {
        checks++;
        if (checks === 2) throw new Error('HTTP 401.');
        return 'checked';
    });
    controller.start();
    await harness.settle();
    await harness.advance(60 * MINUTE);
    assert.equal(checks, 2);
    assert.equal(controller.getStatus().active, false);
    assert.match(controller.getStatus().message, /Stopped keeping you signed in\. HTTP 401\./);
    assert.equal(harness.timers.size, 0);
});

test('stop cancels the next check, and an answer that arrives after stop is ignored', async () => {
    const harness = keepAliveHarness();
    let release;
    let checks = 0;
    const { controller, changes } = createController(harness, () => {
        checks++;
        return new Promise(resolve => { release = resolve; });
    });
    controller.start();
    await harness.settle();
    controller.stop();
    release('checked');
    await harness.advance(60 * MINUTE);
    assert.equal(checks, 1);
    assert.equal(controller.getStatus().active, false);
    assert.equal(controller.getStatus().lastCheckedAt, 0);
    assert.match(changes.at(-1).message, /^Stopped keeping you signed in\.$/);
});

test('start while active does nothing; start after it ended begins a new hour', async () => {
    const harness = keepAliveHarness();
    let checks = 0;
    const { controller } = createController(harness, async () => { checks++; return 'checked'; });
    controller.start();
    controller.start();
    await harness.settle();
    assert.equal(checks, 1);
    controller.stop();
    controller.start();
    await harness.settle();
    assert.equal(checks, 2);
    assert.equal(controller.getStatus().endsAt, harness.now() + 60 * MINUTE);
});
