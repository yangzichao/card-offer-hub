const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { loadScriptRegistry, readScriptManifest, manifestFileName } = require('../../scripts/build/script-registry.cjs');

const VALID_MANIFEST = {
    id: 'demo-script',
    name: 'Demo Script',
    description: 'Fixture manifest for registry validation',
    author: 'Tester',
    issuer: 'demo',
    matches: ['https://example.com/*'],
    adapterMatches: ['https://example.com/*'],
    offersUrl: 'https://example.com/offers',
    grants: [],
    connects: [],
    sharedModules: [],
    workflow: 'per-card',
    capabilities: { activation: true, scope: 'card' },
    sources: ['main.js']
};

function createFixtureTool(manifestOverrides = {}, sourceFileNames = ['main.js']) {
    const toolDirectory = mkdtempSync(join(tmpdir(), 'card-offer-hub-registry-'));
    mkdirSync(join(toolDirectory, 'src'), { recursive: true });
    for (const sourceFileName of sourceFileNames) {
        const sourcePath = join(toolDirectory, 'src', sourceFileName);
        mkdirSync(join(sourcePath, '..'), { recursive: true });
        writeFileSync(sourcePath, 'const demoValue = 1;\n');
    }
    writeFileSync(join(toolDirectory, manifestFileName), JSON.stringify({ ...VALID_MANIFEST, ...manifestOverrides }, null, 4));
    return toolDirectory;
}

function withFixture(manifestOverrides, sourceFileNames, assertion) {
    const toolDirectory = createFixtureTool(manifestOverrides, sourceFileNames);
    try {
        assertion(toolDirectory);
    } finally {
        rmSync(toolDirectory, { recursive: true, force: true });
    }
}

test('every script in the repository has a valid manifest', () => {
    const scripts = loadScriptRegistry();
    assert.ok(scripts.length >= 1, 'at least one script should be registered');
    const identifiers = scripts.map((script) => script.id);
    assert.deepEqual(identifiers, [...new Set(identifiers)], 'script ids must be unique');
    assert.deepEqual(identifiers, [...identifiers].sort(), 'registry should be sorted by id for stable output');
});

test('bank adapters require explicit hosts covered by the install metadata', () => {
    for (const adapterMatches of [[], ['https://*.example.com/*'], ['https://other.example/*'], ['https://example.com/offers*']]) {
        withFixture({ adapterMatches }, ['main.js'], directory => {
            assert.throws(() => readScriptManifest(directory), /adapterMatches/);
        });
    }
});

test('a source file that is not registered fails the build', () => {
    withFixture({}, ['main.js', 'core/forgotten.js'], (toolDirectory) => {
        assert.throws(() => readScriptManifest(toolDirectory), /core\/forgotten\.js.*missing from "sources"/s);
    });
});

test('a registered source file that does not exist fails the build', () => {
    withFixture({ sources: ['main.js', 'core/missing.js'] }, ['main.js'], (toolDirectory) => {
        assert.throws(() => readScriptManifest(toolDirectory), /core\/missing\.js, which does not exist/);
    });
});

test('a source file listed twice fails the build', () => {
    withFixture({ sources: ['main.js', 'main.js'] }, ['main.js'], (toolDirectory) => {
        assert.throws(() => readScriptManifest(toolDirectory), /lists main\.js more than once/);
    });
});

test('independent bank versions are rejected in favor of the unified release', () => {
    withFixture({ version: '1.0.0' }, ['main.js'], (toolDirectory) => {
        assert.throws(() => readScriptManifest(toolDirectory), /bank modules must not declare a version/);
    });
});

test('an id that would not make a clean published file name fails the build', () => {
    withFixture({ id: 'Demo Script' }, ['main.js'], (toolDirectory) => {
        assert.throws(() => readScriptManifest(toolDirectory), /"id" must be lowercase kebab-case/);
    });
});

test('a shared module that does not exist fails the build', () => {
    withFixture({ sharedModules: ['nowhere/missing.js'] }, ['main.js'], (toolDirectory) => {
        assert.throws(() => readScriptManifest(toolDirectory), /shared\/nowhere\/missing\.js, which does not exist/);
    });
});

test('a repeated shared dependency fails before publication', () => {
    withFixture({ sharedModules: ['ui/design-system.js', 'ui/design-system.js'] }, ['main.js'], toolDirectory => {
        assert.throws(() => readScriptManifest(toolDirectory), /duplicate shared module/);
    });
});

test('offline snapshot readers must belong to the declared source inventory', () => {
    withFixture({ savedResultsSource: 'missing-reader.js' }, ['main.js'], toolDirectory => {
        assert.throws(() => readScriptManifest(toolDirectory), /savedResultsSource must be listed/);
    });
});

test('invalid issuer capabilities cannot silently enable activation or invent a scope', () => {
    for (const capabilities of [{ activation: 'yes', scope: 'card' }, { activation: true, scope: 'all-banks' }]) {
        withFixture({ capabilities }, ['main.js'], toolDirectory => {
            assert.throws(() => readScriptManifest(toolDirectory), /capabilities must declare/);
        });
    }
});

test('workflow declarations are required, registered, and compatible with bank scope', () => {
    for (const workflow of [undefined, 'unknown', 'account']) {
        withFixture({ workflow }, ['main.js'], toolDirectory => {
            assert.throws(() => readScriptManifest(toolDirectory), /workflow/);
        });
    }
    withFixture({ workflow: 'per-card', capabilities: { activation: false, scope: 'card' } }, ['main.js'], toolDirectory => {
        const script = readScriptManifest(toolDirectory);
        assert.equal(script.workflow, 'per-card', 'activation capability never chooses a different template');
        assert.ok(script.sharedModules.includes('workflows/per-card/planner.js'));
    });
});

test('savedCreditsSource is optional, and must be its own registered file', () => {
    withFixture({}, ['main.js'], directory => assert.equal(readScriptManifest(directory).savedCreditsSource, null));
    withFixture({ sources: ['main.js', 'credits.js'], savedCreditsSource: 'credits.js' }, ['main.js', 'credits.js'],
        directory => assert.equal(readScriptManifest(directory).savedCreditsSource, 'credits.js'));
    for (const manifest of [{ savedCreditsSource: 'missing.js' }, { savedResultsSource: 'main.js', savedCreditsSource: 'main.js' }]) {
        withFixture(manifest, ['main.js'], directory => assert.throws(() => readScriptManifest(directory), /savedCreditsSource/));
    }
});
