const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, writeFileSync, readdirSync, mkdirSync, cpSync, mkdtempSync, rmSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { tmpdir } = require('node:os');
const { execFileSync } = require('node:child_process');
const { runInNewContext } = require('node:vm');
const { loadScriptRegistry, projectRoot } = require('../../scripts/build/script-registry.cjs');
const { loadAllInOneManifest } = require('../../scripts/build/all-in-one-manifest.cjs');
const { buildAllInOneBundle, matchPatternExpression } = require('../../scripts/build/all-in-one-bundle.cjs');
const { bundleIssuerBody } = require('../../scripts/build/source-bundle.cjs');
const { publishedFileUrl } = require('../../scripts/build/repository.cjs');

const scripts = loadScriptRegistry();
const manifest = loadAllInOneManifest(scripts);
const published = readFileSync(resolve(projectRoot, `dist/${manifest.id}.user.js`), 'utf8');
function metadata(key) {
    return [...published.matchAll(new RegExp(`^// @${key}\\s+(.+)$`, 'gm'))].map(match => match[1]);
}

test('all-in-one embeds every exact issuer body with a single install and update identity', () => {
    assert.equal(published, buildAllInOneBundle(scripts));
    assert.equal(published.split('// ==UserScript==').length - 1, 1);
    assert.deepEqual(metadata('version'), [manifest.version]);
    assert.deepEqual(metadata('updateURL'), [publishedFileUrl(`${manifest.id}.user.js`)]);
    assert.deepEqual(metadata('downloadURL'), metadata('updateURL'));
    assert.deepEqual(metadata('match'), manifest.matches);
    assert.deepEqual(metadata('grant'), manifest.grants);
    assert.deepEqual(metadata('run-at'), ['document-start']);
    for (const script of scripts) {
        const issuerBody = bundleIssuerBody(script, manifest.version);
        assert.ok(published.includes(issuerBody), script.id);
    }
});

// Replace the already-verified issuer bodies with probes to isolate routing,
// timing, frame boundaries and storage collisions without mocking issuer APIs.
function probe(url, readyState = 'loading', inFrame = false) {
    let source = published;
    source = source.replace('installHubSearchLauncher(configuration, issuerActions);', '');
    source = source.replace('() => installHubBankEntry(configuration)', '() => entries.push(configuration.id)');
    for (const script of scripts) {
        const issuerBody = bundleIssuerBody(script, manifest.version);
        source = source.replace(issuerBody,
            `started.push(${JSON.stringify(script.id)}); GM_setValue('shared-key', ${JSON.stringify(script.id)}); reads.push(GM_getValue('shared-key'));`);
    }
    const callbacks = [], started = [], entries = [], reads = [], stored = new Map();
    const window = {};
    window.self = window;
    window.top = inFrame ? {} : window;
    const context = { location: new URL(url), window, started, entries, reads,
        document: { readyState, addEventListener: (event, callback) => { assert.equal(event, 'DOMContentLoaded'); callbacks.push(callback); } },
        GM_getValue: (key, fallback) => stored.get(key) ?? fallback,
        GM_setValue: (key, value) => stored.set(key, value) };
    const inject = () => runInNewContext(source, context);
    inject();
    return { started, entries, reads, stored, inject, ready: () => callbacks.forEach(callback => callback()) };
}

test('routing selects only the correct issuer and preserves document-start vs DOM-ready startup', () => {
    for (const script of scripts) {
        for (const match of script.adapterMatches) {
            const result = probe(match.replaceAll('*', 'sample'));
            assert.deepEqual(result.started, script.runAt === 'document-start' ? [script.id] : []);
            result.ready();
            assert.deepEqual(result.started, [script.id]);
            assert.deepEqual(result.reads, [script.id]);
            assert.deepEqual([...result.stored.keys()], [`issuer:${script.id}:shared-key`]);
            result.inject();
            result.ready();
            assert.deepEqual(result.started, [script.id], 'repeated injection must not install twice');
            assert.deepEqual(probe(match.replaceAll('*', 'sample'), 'complete').started, [script.id]);
            const framed = probe(match.replaceAll('*', 'sample'), 'complete', true);
            assert.deepEqual(framed.started, []);
        }
    }
});

test('unrelated sites, misleading hostnames and unmatched bank paths do nothing', () => {
    for (const url of ['https://example.com/', 'https://secure.chase.com.evil.example/web/auth/home',
        'http://global.americanexpress.com/', 'https://notciti.com/', 'https://citi.com.evil.example/',
        'https://evil.example/?next=https://www.citi.com/', 'https://merchant-rewards.com/']) {
        const result = probe(url, 'complete');
        assert.deepEqual(result.started, [], url);
        assert.deepEqual(result.entries, [], url);
        assert.equal(result.stored.size, 0);
    }
    assert.throws(() => matchPatternExpression('*://*.example.com/*'), /Unsupported/);
});

const { bankUrlCases } = require('./fixtures/bank-url-cases.cjs');
test('all bank entry domains and login-to-offers paths match both metadata and runtime', () => {
    for (const bank of bankUrlCases) {
        for (const [mode, urls] of Object.entries(bank.urls)) {
            for (const url of urls) {
                const withoutHash = url.split('#')[0];
                assert.ok(metadata('match').some(pattern => new RegExp(matchPatternExpression(pattern)).test(withoutHash)), url);
                const result = probe(url, 'complete');
                assert.deepEqual(result.started, mode === 'adapter' ? [bank.id] : [], url);
                assert.deepEqual(result.entries, mode === 'entry' ? [bank.id] : [], url);
                const framed = probe(url, 'complete', true);
                assert.deepEqual([...framed.started, ...framed.entries], [], 'no duplicate frame UI');
            }
        }
    }
});

test('subdomain wildcards include apex and nested hosts without accepting lookalikes', () => {
    const expression = new RegExp(matchPatternExpression('https://*.citi.com/*'));
    for (const url of ['https://citi.com/', 'https://www.citi.com/', 'https://a.b.citi.com/offers?x=1']) assert.ok(expression.test(url));
    for (const url of ['https://notciti.com/', 'https://citi.com.evil.test/', 'http://citi.com/', 'https://citi.com@evil.test/']) assert.equal(expression.test(url), false);
    for (const pattern of ['https://*citi.com/*', 'https://*/offers', 'https://www.*.com/*', 'https://citi.com/*#offers']) assert.throws(() => matchPatternExpression(pattern), /Unsupported/);
});

test('one release version drives all modules; legacy outputs are removed and cannot return', () => {
    const directory = mkdtempSync(join(tmpdir(), 'card-offer-hub-release-'));
    try {
        for (const entry of ['scripts', 'issuers', 'shared', 'bundles', 'README.md']) {
            cpSync(join(projectRoot, entry), join(directory, entry), { recursive: true });
        }
        const run = (...args) => execFileSync(process.execPath, args, { cwd: directory, stdio: 'pipe' });
        const originalModules = scripts.map(script => readFileSync(join(directory, script.manifestPath), 'utf8'));
        run('scripts/build/bump-version.cjs', 'patch');
        const updated = JSON.parse(readFileSync(join(directory, 'bundles/all/userscript.json')));
        const expected = manifest.version.split('.').map(Number);
        expected[2]++;
        assert.equal(updated.version, expected.join('.'));
        assert.deepEqual(scripts.map(script => readFileSync(join(directory, script.manifestPath), 'utf8')), originalModules);
        mkdirSync(join(directory, 'dist'));
        for (const script of scripts) writeFileSync(join(directory, `dist/${script.id}.user.js`), 'retired standalone');
        assert.throws(() => run('scripts/build/build-userscripts.cjs', '--check'));
        run('scripts/build/build-userscripts.cjs');
        run('scripts/build/build-userscripts.cjs', '--check');
        assert.deepEqual(readdirSync(join(directory, 'dist')).sort(), [`${manifest.id}.user.js`, 'index.json'].sort());
        const catalog = JSON.parse(readFileSync(join(directory, 'dist/index.json')));
        assert.equal(catalog.scripts.length, 1);
        assert.equal(catalog.scripts[0].version, updated.version);
        run('scripts/build/bump-version.cjs', 'minor');
        const wrapperRelease = JSON.parse(readFileSync(join(directory, 'bundles/all/userscript.json')));
        assert.equal(wrapperRelease.version, `${expected[0]}.${expected[1] + 1}.0`);
        assert.throws(() => run('scripts/build/bump-version.cjs', scripts[0].id, 'patch'));
        assert.throws(() => run('scripts/build/build-userscripts.cjs', '--script', scripts[0].id));
        const bankManifest = JSON.parse(originalModules[0]);
        bankManifest.version = '99.0.0';
        writeFileSync(join(directory, scripts[0].manifestPath), JSON.stringify(bankManifest));
        assert.throws(() => run('scripts/build/build-userscripts.cjs'), /bank modules must not declare a version/);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});
