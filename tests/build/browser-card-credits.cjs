const assert = require('node:assert/strict');
const { readFileSync, mkdirSync } = require('node:fs');
const { resolve } = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const { creditTracker } = require('../amex/fixtures/synthetic-credits.cjs');
const userscript = readFileSync(resolve(__dirname, '../../dist/card-offer-hub-all.user.js'), 'utf8');
const SCREENSHOTS = resolve(__dirname, '../../work/browser');
mkdirSync(SCREENSHOTS, { recursive: true });
const CITI = 'https://online.citi.com/US/nga/products-offers/merchantoffers', AMEX = 'https://global.americanexpress.com/offers';
const TRACKERS_URL = 'https://functions.americanexpress.com/ReadBestLoyaltyBenefitsTrackers.v1';

// Real Chromium, synthetic pages, every request intercepted. Userscript storage
// lives in Node, so it is shared by all banks like Tampermonkey's own storage.
async function openPage(browser, storage, answerTrackers) {
    const context = await browser.newContext({ viewport: { width: 1200, height: 1000 }, timezoneId: 'America/New_York' });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const requests = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.clock.install({ time: new Date('2026-12-23T17:00:00Z') });
    await page.exposeFunction('__persistGmValue', (key, value) => storage.set(key, value));
    await page.route('**/*', async route => {
        const request = route.request();
        if (!request.isNavigationRequest()) {
            requests.push({ url: request.url(), body: request.postDataJSON(), headers: request.headers() });
            if (request.url() !== TRACKERS_URL) return route.abort();
            return route.fulfill({ contentType: 'application/json', body: JSON.stringify(answerTrackers(request.postDataJSON()[0].accountToken)) });
        }
        const seed = JSON.stringify(Object.fromEntries(storage)).replace(/</g, '\\u003c');
        const accounts = [['card-gold', 'Gold', 'BASIC'], ['card-extra', 'Gold extra', 'SUPP'], ['card-platinum', 'Platinum', 'BASIC']]
            .map(([token, name, relationship]) => ({ account_token: token, product: { description: name }, account: { relationship } }));
        return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><head><script>window.__gmSeed = ${seed}; window.__INITIAL_STATE__ = ${JSON.stringify({ accounts })};</script></head>`
            + '<body style="background:#e8ede8;font-family:system-ui"><h1>Synthetic bank page</h1></body></html>' });
    });
    await page.addInitScript({ content: `window.unsafeWindow = window;
        window.__gmWrites = Promise.resolve();
        window.GM_getValue = (key, fallback) => window.__gmSeed && key in window.__gmSeed ? structuredClone(window.__gmSeed[key]) : fallback;
        window.GM_setValue = (key, value) => {
            if (window.__failGmWrites) throw new Error('Synthetic storage failure');
            (window.__gmSeed ||= {})[key] = structuredClone(value);
            window.__gmWrites = window.__gmWrites.then(() => window.__persistGmValue(key, structuredClone(value)));
        };
        ${userscript}` });
    const open = async url => { await page.evaluate(() => window.__gmWrites).catch(() => {}); await page.goto(url); };
    return { page, requests, errors, open };
}

async function addCredit(page, { card, name, amount, used = '', resets = 'Every month', renewal = '' }) {
    await page.getByRole('button', { name: 'Add a credit', exact: true }).click();
    await page.getByRole('combobox', { name: 'Card name' }).fill(card);
    await page.getByRole('textbox', { name: 'Credit name' }).fill(name);
    await page.getByRole('spinbutton', { name: 'Amount each period in dollars' }).fill(amount);
    await page.getByRole('spinbutton', { name: 'Amount used this period in dollars' }).fill(used);
    await page.getByRole('combobox', { name: 'How often the credit resets' }).selectOption({ label: resets });
    if (renewal) await page.getByLabel('Card renewal date').fill(renewal);
    await page.getByRole('button', { name: 'Save credit', exact: true }).click();
}

async function run() {
    const browser = await chromium.launch({ headless: true });
    try {
        const storage = new Map();
        const trackers = {
            'card-gold': [creditTracker('dining', { benefitName: '$10 Dining Credit', total: '10.00', used: '0.00' }),
                creditTracker('lounge', { category: 'spend' })],
            'card-platinum': [creditTracker('airline', { benefitName: '$200 Airline Fee Credit', total: '200.00', used: '80.00', start: '2026-01-01', end: '2026-12-31' })]
        };
        const { page, requests, errors, open } = await openPage(browser, storage, token => [{ accountToken: token, trackers: trackers[token] }]);
        const strip = page.locator('.hub-credit-reminder-open'), dialog = page.getByRole('dialog', { name: 'Card credits' });
        const credits = page.getByRole('button', { name: 'Card credits', exact: true });
        const names = group => page.locator('.hub-credit-group').filter({ hasText: group }).locator('.hub-credit-text > strong').allTextContents();

        // Any bank page: add credits by hand and see what is about to expire.
        await open(CITI);
        await credits.waitFor();
        assert.equal(await strip.count(), 0, 'nothing to remind about yet');
        assert.equal(await page.getByRole('link', { name: 'Open Citi offers' }).count(), 0, 'no link to the page you are already on');
        await credits.click();
        await dialog.waitFor();
        assert.match(await dialog.innerText(), /No credits yet/);
        assert.equal(await page.getByRole('button', { name: 'Download calendar reminders' }).isDisabled(), true);
        assert.equal(await page.getByRole('link', { name: 'Open Amex to check credits' }).getAttribute('href'), AMEX);
        await addCredit(page, { card: 'Sapphire Reserve', name: 'Travel', amount: '300', used: '120.50', resets: 'Every card year', renewal: '2024-03-15' });
        await addCredit(page, { card: 'Strata Elite', name: 'Dining', amount: '15' });
        assert.deepEqual(await names('Use soon'), ['Dining']);
        assert.deepEqual(await names('Later'), ['Travel']);
        assert.match(await page.locator('.hub-credit.later').innerText(), /Sapphire Reserve · ends Mar 14, 2027\s+\$179\.50\s+left of \$300/);
        assert.match(await page.locator('.hub-credit.soon').innerText(), /ends Dec 31 · 8 days left/);
        assert.match(await page.locator('#hub-credit-total').innerText(), /\$194\.50\s*unused · \$15 to use soon/);
        await page.screenshot({ path: resolve(SCREENSHOTS, 'card-credits-dialog.png') });

        const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download calendar reminders' }).click()]);
        const calendar = readFileSync(await download.path(), 'utf8');
        assert.equal(download.suggestedFilename(), 'card-credit-reminders.ics');
        assert.match(calendar, /RRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=-8\r\n/);
        assert.match(calendar, /DTSTART;VALUE=DATE:20270307\r\n/);

        await page.getByRole('button', { name: 'Edit: Travel, Sapphire Reserve' }).click();
        assert.equal(await page.getByLabel('Card renewal date').inputValue(), '2027-03-15');
        await page.screenshot({ path: resolve(SCREENSHOTS, 'card-credits-form.png') });
        await page.getByRole('button', { name: 'Delete this credit' }).click();
        assert.deepEqual(await names('Later'), []);
        await page.keyboard.press('Escape');
        assert.equal(await dialog.count(), 0);
        assert.equal(await strip.innerText(), '$15 in credits ends Dec 31 · 8 days left');

        // A minimized panel keeps the reminder and stays small.
        await page.getByRole('button', { name: 'Minimize Citi panel' }).click();
        assert.equal(await strip.isVisible(), true);
        assert.ok((await page.locator('.panel').boundingBox()).height < 96, 'still a compact bar');
        await page.screenshot({ path: resolve(SCREENSHOTS, 'card-credits-minimized.png') });
        await page.getByRole('button', { name: 'Hide the credit reminder until tomorrow' }).click();
        assert.equal(await strip.count(), 0);
        await open(CITI);
        await page.locator('.hub-credits-launcher').waitFor({ state: 'attached' });
        assert.equal(await strip.count(), 0, 'hidden for the rest of the day');
        await page.clock.setSystemTime(new Date('2026-12-24T17:00:00Z'));
        await open('https://www.citi.com/');
        assert.equal(await strip.innerText(), '$15 in credits ends Dec 31 · 7 days left', 'back the next day, also on a public bank page');
        assert.deepEqual(requests, [], 'reminders and manual credits never send a request');

        // Amex: one click reads the selected primary cards, one request each.
        await open(AMEX);
        await credits.click();
        const check = page.getByRole('button', { name: 'Check Amex credits', exact: true });
        assert.equal(await check.isDisabled(), true);
        assert.match(await dialog.innerText(), /Detect and select your cards in the Amex panel first/);
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'Detect cards', exact: true }).click();
        for (const name of ['Gold', 'Gold extra', 'Platinum']) await page.getByRole('checkbox', { name: `Whitelist ${name}`, exact: true }).check();
        assert.deepEqual(requests, []);
        await credits.click();
        await check.click();
        const status = page.locator('#hub-credit-status');
        for (let turn = 0; turn < 40 && !/^Checked/.test(await status.innerText()); turn++) await page.clock.runFor(500);
        assert.equal(await status.innerText(), 'Checked 2 cards: 2 credits found.');
        assert.deepEqual(requests.map(request => [request.url, request.body]), ['card-gold', 'card-platinum']
            .map(accountToken => [TRACKERS_URL, [{ accountToken, locale: 'en-US', limit: 'ALL' }]]), 'the additional card is not asked');
        assert.equal(requests[0].headers.accept, '*/*');
        assert.equal(requests[0].headers['ce-source'], undefined);
        assert.deepEqual(await names('Use soon'), ['$10 Dining Credit', '$200 Airline Fee Credit', 'Dining']);
        await page.screenshot({ path: resolve(SCREENSHOTS, 'card-credits-amex.png') });
        await page.getByRole('button', { name: 'Mark used: $10 Dining Credit, Gold' }).click();
        await page.keyboard.press('Escape');
        assert.equal(await strip.innerText(), '$135 in credits ends Dec 31 · 7 days left');
        await page.screenshot({ path: resolve(SCREENSHOTS, 'card-credits-amex-panel.png') });

        // A failed save is visible and changes nothing.
        await strip.click();
        await page.evaluate(() => { window.__failGmWrites = true; });
        await page.getByRole('button', { name: 'Mark used: Dining, Strata Elite' }).click();
        assert.match(await status.innerText(), /could not be saved/);
        assert.deepEqual(await names('Use soon'), ['$200 Airline Fee Credit', 'Dining']);

        // In the new year the old Amex numbers are not counted; the manual credit starts over.
        await page.clock.setSystemTime(new Date('2027-01-05T17:00:00Z'));
        await open(AMEX);
        assert.equal(await strip.innerText(), '2 credits have a new period · check again');
        await strip.click();
        assert.deepEqual(await names('New period'), ['$10 Dining Credit', '$200 Airline Fee Credit']);
        assert.match(await page.locator('#hub-credit-total').innerText(), /\$15\s*unused · nothing ends soon/);
        await page.setViewportSize({ width: 390, height: 844 });
        const overflow = await dialog.evaluate(element => element.scrollWidth - element.clientWidth);
        assert.ok(overflow <= 0, `the dialog fits a phone-width window (overflow ${overflow}px)`);
        await page.screenshot({ path: resolve(SCREENSHOTS, 'card-credits-390.png') });
        await open(CITI);
        await page.locator('.hub-credits-launcher').waitFor({ state: 'attached' });
        assert.equal(await strip.count(), 0, 'only Amex pages ask for a new Amex check');
        assert.equal(requests.length, 2, 'nothing was requested without a click');
        assert.deepEqual(errors, []);
        console.log('PASS: manual credits, reminder strip (also minimized and on public pages), hide until tomorrow, calendar file, Amex check with one request per primary card, used marks, visible save failure, and a new period that asks for a new check.');
    } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
