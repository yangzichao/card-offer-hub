const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const { loadScriptRegistry, projectRoot } = require('../../scripts/build/script-registry.cjs');
const { loadAllInOneManifest } = require('../../scripts/build/all-in-one-manifest.cjs');
const { openCardPicker } = require('../helpers/browser-disclosures.cjs');

const scripts = loadScriptRegistry();
const manifest = loadAllInOneManifest(scripts);
const userscript = readFileSync(join(projectRoot, `dist/${manifest.id}.user.js`), 'utf8');
// Issuers whose one-click action replaces the generic Scan / Add all pair.
const actionLabels = {
    citi: { scan: 'Refresh & add offers', bulk: 'Add saved offers' },
    chase: { scan: 'Refresh & add offers', bulk: 'Add saved offers' },
    kroger: { scan: 'Load coupons', bulk: 'Clip all coupons' }
};
const seeds = {};
for (const script of scripts) {
    const prefix = `issuer:${script.id}:`;
    if (script.issuer === 'amex') {
        seeds[prefix + `${script.id}:view`] = { schemaVersion: 1, filter: 'synthetic', minimized: false };
        continue;
    }
    const perCard = ['citi', 'chase'].includes(script.issuer);
    const offer = script.issuer === 'bank-of-america'
        ? { id: 'offer-a', name: 'synthetic', headline: 'Synthetic offer', eligible: true, activated: false, reason: '', result: '' }
        : { accountId: 'card-a', offerId: 'offer-a', status: 'AVAILABLE', merchant: 'synthetic', title: 'Synthetic offer', category: '', starts: '', expires: '' };
    seeds[prefix + `${script.id}:workspace`] = {
        schemaVersion: 1, savedAt: 1800000000000, lastScanAt: 1800000000000,
        scopeIdentity: 'synthetic-scope', consent: true, search: 'synthetic', collapsed: false,
        accounts: perCard ? [{ accountId: 'card-a', name: 'Synthetic card', lastFour: '0000', eligible: true }] : [],
        offers: [offer], selected: perCard ? ['card-a'] : script.issuer === 'usbank' ? ['offer-a'] : []
    };
}

async function run() {
    const browser = await chromium.launch({ headless: true });
    try {
        for (const script of scripts) {
            const page = await browser.newPage();
            page.setDefaultTimeout(5000);
            const errors = [], requests = [];
            page.on('pageerror', error => errors.push(error.message));
            await page.clock.install();
            await page.route('**/*', async route => {
                if (!route.request().isNavigationRequest()) {
                    requests.push(route.request().url());
                    return route.abort();
                }
                await route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><head>
                    <script>window.observerAtPageStart = window.fetch.name;</script>
                    </head><body><h1>Synthetic bank fixture</h1></body></html>` });
            });
            // One init script makes storage setup and document-start execution ordered.
            await page.addInitScript({ content: `
                window.unsafeWindow = window;
                window.syntheticStore = JSON.parse(sessionStorage.getItem('fixture-storage') || ${JSON.stringify(JSON.stringify(seeds))});
                window.GM_getValue = (key, fallback) => structuredClone(window.syntheticStore[key] ?? fallback);
                window.GM_setValue = (key, value) => {
                    window.syntheticStore[key] = structuredClone(value);
                    sessionStorage.setItem('fixture-storage', JSON.stringify(window.syntheticStore));
                };
                ${userscript}` });
            await page.goto(new URL(script.offersUrl).origin + '/');
            await page.clock.runFor(5000);
            const hostId = script.id + (script.issuer === 'amex' ? '-ui' : '');
            await page.locator(`[id="${hostId}"]`).waitFor();
            await page.evaluate(url => history.pushState({}, '', url), script.offersUrl);
            assert.equal(await page.locator(`[id="${hostId}"]`).count(), 1, 'starting outside Offers must not miss later SPA navigation');
            assert.equal(await page.locator('.hub-eyebrow').innerText(), 'CARD OFFER HUB');
            assert.equal(await page.getByRole('button', { name: 'Search all banks', exact: true }).count(), 1);
            const accent = await page.locator(`[id="${hostId}"]`).evaluate(element => getComputedStyle(element).getPropertyValue('--hub-accent').trim());
            assert.equal(accent, '#176653', 'all banks share the same design tokens');
            const headings = { 'per-card': ['Your cards', 'Offers by card'], 'account': ['Your account', 'Account offers'],
                'amex-combination': ['Cards & priority', 'Offers & target cards'] };
            assert.equal(await page.locator('.panel').getAttribute('data-workflow'), script.workflow);
            assert.deepEqual(await page.locator('.hub-step > h3').allTextContents(), headings[script.workflow]);
            assert.equal(await page.getByRole('button', { name: 'Stop', exact: true }).count(), 0);
            const labels = actionLabels[script.issuer] || { scan: 'Scan offers', bulk: 'Add all offers' };
            for (const name of [labels.scan, 'Clear search']) {
                assert.equal(await page.getByRole('button', { name, exact: true }).count(), 1);
            }
            const bulk = page.getByRole('button', { name: labels.bulk, exact: true, includeHidden: true });
            assert.equal(await bulk.isVisible(), script.capabilities.activation);
            const bulkBeforeSearch = await bulk.textContent();
            const panelIds = await page.evaluate(() => [...document.querySelectorAll('body > div')]
                .filter(node => node.shadowRoot).map(node => node.id));
            assert.deepEqual(panelIds, [hostId], 'only the matching issuer panel may mount');
            assert.equal(await page.evaluate(() => window.observerAtPageStart === 'observedChaseFetch'), script.issuer === 'chase');
            if (script.issuer !== 'amex') {
                assert.equal(await page.locator('.offer').count(), 1, 'saved result restores');
                await openCardPicker(page);
                if (!['kroger'].includes(script.issuer)) assert.ok(await page.getByRole('checkbox', { checked: true }).count() > 0, 'saved choice restores');
                assert.equal(await page.locator('.offer .offer-status').count(), 1, 'every offer row shows its status');
            }
            assert.equal(await page.locator('.hub-primary-actions > button.primary:visible').count(), 1, 'one primary next step at a time');
            assert.equal(await page.getByRole('progressbar', { name: 'Task progress', includeHidden: true }).count(), 1);
            assert.equal(await page.getByRole('progressbar').count(), 0, 'progress stays hidden while idle');
            await page.getByRole('button', { name: /^Minimize .+ panel$/ }).click();
            assert.equal(await page.getByRole('button', { name: 'Search all banks', exact: true }).isVisible(), false, 'minimizing hides the shortcuts');
            assert.ok((await page.locator('.panel').boundingBox()).height < 96, 'a minimized panel is a compact header bar');
            assert.equal(await page.getByRole('link', { name: 'Update Card Offer Hub', exact: true }).isVisible(), true);
            await page.getByRole('button', { name: /^Expand .+ panel$/ }).click();
            assert.equal(await page.getByRole('button', { name: 'Search all banks', exact: true }).isVisible(), true);
            const search = page.getByRole('searchbox');
            if (await search.count()) {
                assert.equal(await search.inputValue(), 'synthetic');
                await search.fill('changed query');
                assert.equal(await bulk.textContent(), bulkBeforeSearch,
                    'display filtering never changes the bulk scope or label');
            } else {
                await page.getByRole('checkbox').uncheck();
            }
            const beforeReload = await page.evaluate(() => window.syntheticStore);
            const otherEntries = Object.entries(seeds).filter(([key]) => !key.startsWith(`issuer:${script.id}:`));
            for (const [key, value] of otherEntries) assert.deepEqual(beforeReload[key], value, 'other banks remain unchanged');
            assert.deepEqual(requests, [], 'restoration and preference edits are offline');
            await page.reload();
            await page.clock.runFor(60000);
            if (await search.count()) assert.equal(await search.inputValue(), 'changed query');
            else assert.equal(await page.getByRole('checkbox').isChecked(), false);
            await page.addScriptTag({ content: userscript });
            assert.equal(await page.locator(`[id="${hostId}"]`).count(), 1, 'reinjection is idempotent');
            assert.deepEqual(requests, [], 'reloading must never scan or resume');
            await page.setViewportSize({ width: 390, height: 844 });
            const bounds = await page.locator('.panel').boundingBox();
            assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390, 'template fits a narrow viewport');
            const overflow = await page.locator('.panel').evaluate(panel => panel.scrollWidth > panel.clientWidth);
            assert.equal(overflow, false, 'template controls do not overflow horizontally');
            // One scroll area: the header stays put and the actions stick while the list scrolls.
            await page.setViewportSize({ width: 390, height: 480 });
            const scroller = page.locator('.panel > #body, .panel > #content');
            assert.equal(await scroller.evaluate(body => body.scrollHeight > body.clientHeight), true, 'short viewports scroll the panel body');
            await scroller.evaluate(body => { body.scrollTop = body.scrollHeight; });
            const viewport = await scroller.boundingBox();
            const actions = await page.locator('.hub-primary-actions').boundingBox();
            assert.ok(actions.y >= viewport.y - 1 && actions.y + actions.height <= viewport.y + viewport.height, 'actions remain reachable at the end of the list');
            assert.equal(await page.locator('header').first().isVisible(), true);
            await page.setViewportSize({ width: 390, height: 844 });
            assert.deepEqual(errors, []);
            // A bank can replace its application shell during same-document navigation.
            // Keep the existing panel, saved choices and handlers attached.
            await page.evaluate(() => {
                history.pushState({}, '', '/');
                document.body.replaceChildren(document.createElement('main'));
            });
            await page.locator(`[id="${hostId}"]`).waitFor();
            const offersLink = page.getByRole('link', { name: `Open ${script.bankLabel} offers`, exact: true, includeHidden: true });
            assert.equal(await offersLink.getAttribute('href'), script.offersUrl);
            assert.equal(await offersLink.isVisible(), !page.url().startsWith(script.offersUrl), 'the link shows only away from the Offers page');
            await page.evaluate(url => history.replaceState({}, '', url), script.offersUrl);
            assert.equal(await page.locator(`[id="${hostId}"]`).count(), 1);
            assert.deepEqual(requests, [], 'SPA navigation and panel repair do not scan');
            await page.close();
        }
        console.log('PASS: all-in-one on seven synthetic bank and store sites, early Chase observer, one matching panel, isolated storage, saved results and choices, reload, and no automatic requests.');
    } finally {
        await browser.close();
    }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
