/**
 * Checks that the jellyfin-web bundle in www/ still has what the adapter (src/) relies on
 * (test/fixtures/jellyfin-web-contract.ts), and that the built adapter runs on the oldest TVs.
 * The jellyfin-web checks are skipped locally until www/ is built from a jellyfin-web dist, but fail in CI.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';
import { LATER_APIS } from './fixtures/chromium.ts';
import { CONTRACT } from './fixtures/jellyfin-web-contract.ts';
import { findWebVersion, majorMinor } from '../scripts/build.ts';

const root = new URL('../', import.meta.url);
const www = new URL('www/', root);
const read = (name: string): string => readFileSync(new URL(name, www), 'utf8');
const bundleName = existsSync(www) ? readdirSync(www).find((name) => /^main\..*bundle\.js$/.test(name)) : undefined;
const bundle = bundleName ? read(bundleName) : '';
// Every jellyfin-web script: the player buttons, for instance, are in lazy-loaded chunks
const scriptNames = bundleName ? readdirSync(www).filter((name) => name.endsWith('.js') && name !== 'tizen.js') : [];
const scripts = new Map(scriptNames.map((name) => [name, read(name)]));
const srcDir = new URL('src/', root);
const adapterSource = readdirSync(srcDir).filter((name) => name.endsWith('.ts') && !name.endsWith('.d.ts'))
    .map((name) => readFileSync(new URL(name, srcDir), 'utf8')).join('\n');
const skip = !bundle && !process.env.CI && 'www/ not built';

/** A file name glob of the manifest (* for any characters) as a regular expression */
const globToRegExp = (glob: string): RegExp => new RegExp('^' + glob.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');

test('the file globs of the manifest', () => {
    assert.ok(globToRegExp('main.*.bundle.js').test('main.jellyfin.bundle.js'));
    assert.ok(!globToRegExp('main.*.bundle.js').test('xmain.jellyfin.bundle.js'));
    assert.ok(!globToRegExp('main.*.bundle.js').test('main.jellyfin.bundle.js.map'));
    assert.ok(globToRegExp('*.js').test('12.chunk.js'));
    assert.equal(new Set(CONTRACT.map((entry) => entry.what)).size, CONTRACT.length, 'each entry says what it checks');
});

test('www/ has a jellyfin-web main bundle', { skip }, () => {
    assert.ok(bundleName, 'no main*.bundle.js in www/: did jellyfin-web rename it?');
});

test('index.html loads the Tizen scripts before the bundle, and every local script exists', { skip }, () => {
    const { document } = parseHTML(read('index.html'));
    assert.equal(document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]').length, 1, 'one CSP');

    const sources = [...document.querySelectorAll('script[src]')].map((script) => script.getAttribute('src') ?? '');
    const main = sources.findIndex((src) => src.startsWith('main'));
    assert.ok(main > 0, 'main bundle script not found');
    assert.deepEqual(sources.slice(main - 2, main), ['$WEBAPIS/webapis/webapis.js', 'tizen.js']);
    for (const script of ['$WEBAPIS/webapis/webapis.js', 'tizen.js']) {
        assert.equal(sources.filter((src) => src === script).length, 1, script + ' is loaded once');
    }
    const inline = [...document.querySelectorAll('script:not([src])')].map((script) => script.textContent ?? '');
    assert.ok(inline.some((code) => code.includes("window.appMode='cordova'")), 'appMode cordova is set');

    for (const src of sources.filter((src) => !src.startsWith('$WEBAPIS'))) {
        assert.ok(existsSync(new URL(src.split('?')[0]!, www)), src + ' is missing from www/');
    }
});

for (const entry of CONTRACT) {
    test('jellyfin-web: ' + entry.what, { skip }, () => {
        const pattern = globToRegExp(entry.files);
        const files = [...scripts.keys()].filter((name) => pattern.test(name));
        assert.ok(files.length, 'no www/ file matches ' + entry.files);
        const found = files.some((name) => {
            const code = scripts.get(name)!;
            return typeof entry.needle === 'string' ? code.includes(entry.needle) : entry.needle.test(code);
        });
        assert.ok(found, String(entry.needle) + ' is gone from ' + entry.files + ': ' + entry.what);
    });
}

test('the jellyfin-web of www/ is the version of .jellyfin-web-version (major.minor)', { skip }, () => {
    const pinned = /^v?(\d+)\.(\d+)/.exec(readFileSync(new URL('.jellyfin-web-version', root), 'utf8').trim());
    assert.ok(pinned, '.jellyfin-web-version is not vMAJOR.MINOR');
    // The same lookup as the build's version check
    const found = findWebVersion(bundle);
    assert.ok(found, 'no jellyfin-web version in the main bundle');
    assert.equal(majorMinor(found), pinned[1] + '.' + pinned[2], 'www/ was not built from the pinned jellyfin-web');
});

test('jellyfin-web still knows the features the adapter declares', { skip }, () => {
    const declared = /SupportedFeatures: AppFeature\[\] = \[([^\]]*)\]/.exec(adapterSource)?.[1];
    assert.ok(declared, 'SupportedFeatures not found in src/');

    for (const [, feature] of declared.matchAll(/'([a-z]+)'/g)) {
        assert.ok(bundle.includes('="' + feature + '"'), 'AppFeature "' + feature + '" is gone from jellyfin-web');
    }
});

test('jellyfin-web still has the player buttons the colour keys click', { skip }, () => {
    const buttons = /const OsdButtons[^}]*}/.exec(adapterSource)?.[0] ?? '';
    const selectors = [...buttons.matchAll(/'\.([\w-]+)'/g)].map(([, name]) => name ?? '');
    assert.ok(selectors.length >= 3, 'OsdButtons not found in src/');
    const code = [...scripts.values()].join('\n');
    for (const name of selectors) {
        assert.ok(code.includes(name), 'player button .' + name + ' is gone from jellyfin-web');
    }
});

test('no jellyfin-web script has a bare core-js import (the PGS worker fix of scripts/build.ts)', { skip }, () => {
    for (const [name, code] of scripts) {
        assert.ok(!code.includes('import"core-js/'), name);
    }
});

// --- The adapter on Chromium 94 (Tizen 7) ---------------------------------------------------------

/** The code without its comments, which may name the APIs to avoid (a // after a : is a URL) */
const withoutComments = (code: string): string => code.replace(/(^|[^:\\])\/\/.*$/gm, '$1').replace(/\/\*[\s\S]*?\*\//g, '');
/** APIs newer than Chromium 94 (test/fixtures/chromium.ts) the code uses: tsc does not check the runtime APIs */
const postChromium94 = (code: string): string[] => LATER_APIS.filter(({ pattern }) => pattern.test(withoutComments(code))).map(({ name, since }) => `${name} (Chromium ${since})`);

test('the adapter uses no API newer than Chromium 94 (Tizen 7)', () => {
    assert.deepEqual(postChromium94(readFileSync(new URL('tizen.js', www), 'utf8')), []);
});

test('the API check finds the APIs, not their names in comments', () => {
    assert.deepEqual(postChromium94('if (URL.canParse(url)) list.findLast(x);'), ['Array findLast (Chromium 97)', 'URL.canParse (Chromium 120)']);
    assert.deepEqual(postChromium94('// URL.canParse is Chromium 120\n/* structuredClone */ const a = "http://x"; // [].toSorted()'), []);
    // The ones the harness cannot remove from the Node.js objects it gives
    assert.deepEqual(postChromium94('list.with(0, 1); document.querySelector("div:has(video)"); url.searchParams.size; buffer.transfer();'),
        [':has() selectors (Chromium 105)', 'Array with (Chromium 110)', 'URLSearchParams size (Chromium 113)', 'ArrayBuffer transfer (Chromium 114)']);
    assert.deepEqual(postChromium94('Error.isError(e); RegExp.escape(s); new Float16Array(1); [].values().map(f); AbortSignal.timeout(1); element.checkVisibility();').length, 6);
    assert.deepEqual(postChromium94('s.startsWith("a"); new URLSearchParams(q); set.size; [].at(-1); Object.hasOwn(o, "a");'), []);
});

test('tsc compiles the adapter to ES2022 at most, which Chromium 94 runs', () => {
    const { compilerOptions } = JSON.parse(readFileSync(new URL('tsconfig.json', root), 'utf8')) as { compilerOptions: { target: string; lib: string[] } };
    const year = (name: string): number => Number(/^es(\d{4})$/i.exec(name)?.[1] ?? Infinity);
    assert.ok(year(compilerOptions.target) <= 2022, 'target ' + compilerOptions.target);
    for (const lib of compilerOptions.lib.filter((name) => /^es/i.test(name))) assert.ok(year(lib) <= 2022, 'lib ' + lib);
});
