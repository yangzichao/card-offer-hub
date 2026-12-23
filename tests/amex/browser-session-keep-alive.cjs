const { readPublishedIssuerSource } = require('../helpers/published-issuer-source.cjs');
const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const { resolve } = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const { createBrowserStorageFixture } = require('./helpers/browser-storage.cjs');

const projectRoot = resolve(__dirname, '../..');
const userscript = readPublishedIssuerSource('amex-offer-lite');
const screenshotDirectory = resolve(projectRoot, 'work/browser');
mkdirSync(screenshotDirectory, { recursive: true });
const MEMBER_URL = 'https://global.americanexpress.com/api/servicing/v1/member';
const MINUTE = 60 * 1000;

async function waitUntil(condition, message) {
    for (let attempt = 0; attempt < 200; attempt++) {
        if (await condition()) return;
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error(`Timed out: ${message}`);
}

async function run() {
    const browser = await chromium.launch({ headless: true });
    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
        const errors = [];
        const requests = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.clock.install({ time: new Date('2026-12-09T12:00:00Z') });
        await page.clock.pauseAt(new Date('2026-12-09T12:00:01Z'));
        await page.route('**/*', async route => {
            const request = route.request();
            if (request.isNavigationRequest()) {
                await route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><meta charset="utf-8"><title>Synthetic Amex fixture</title><body><h1>Amex fixture · synthetic data only</h1></body>' });
                return;
            }
            if (request.url() !== MEMBER_URL || request.method() !== 'GET') {
                await route.abort();
                throw new Error(`Unexpected request: ${request.method()} ${request.url()}`);
            }
            requests.push(request.url());
            await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ accounts: [
                { account_token: 'card-a', product: { description: 'Gold' }, profile: { first_name: 'TEST' }, account: { display_account_number: '10001' } }
            ] }) });
        });
        await page.goto('https://global.americanexpress.com/offers');
        const storageFixture = await createBrowserStorageFixture(page);
        await storageFixture.restore();
        await page.addScriptTag({ content: userscript });
        await page.clock.runFor(10 * MINUTE);
        assert.equal(requests.length, 0, 'page load must not start the signed-in check');

        const start = page.getByRole('button', { name: 'Keep me signed in for 1 hour', exact: true });
        const stop = page.getByRole('button', { name: 'Stop keeping me signed in', exact: true });
        const note = page.locator('#hub-keep-alive-status');
        await start.click();
        await waitUntil(() => requests.length === 1, 'first check after the click');
        await stop.waitFor();
        assert.equal(await stop.getAttribute('aria-pressed'), 'true');
        await waitUntil(async () => (await note.textContent()).includes('Last check'), 'last-check time shown');
        assert.match(await note.textContent(), /every 4 min until .*Keep this tab open\./);
        await page.screenshot({ path: resolve(screenshotDirectory, 'amex-keep-alive.png') });

        await page.clock.runFor(4 * MINUTE);
        await waitUntil(() => requests.length === 2, 'second check four minutes later');
        await stop.click();
        await start.waitFor();
        assert.equal(await note.textContent(), 'Stopped keeping you signed in.');
        await page.clock.runFor(30 * MINUTE);
        assert.equal(requests.length, 2, 'stop cancels every later check');

        await start.click();
        await waitUntil(() => requests.length === 3, 'restart checks at once');
        for (let minute = 0; minute < 61; minute++) {
            await page.clock.runFor(MINUTE);
            await new Promise(resolve => setTimeout(resolve, 5));
        }
        await start.waitFor();
        assert.equal(requests.length, 2 + 15, 'one hour holds fifteen checks, then the keep-alive ends');
        assert.match(await note.textContent(), /hour is up/);
        await page.clock.runFor(30 * MINUTE);
        assert.equal(requests.length, 17, 'nothing runs after the hour');
        assert.deepEqual(errors, []);
        console.log('Amex keep-signed-in browser regression passed.');
    } finally {
        await browser.close();
    }
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
