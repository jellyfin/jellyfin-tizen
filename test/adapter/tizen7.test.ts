/**
 * The oldest supported TVs: Tizen 7 runs Chromium 94, Tizen 8 Chromium 108. The harness gives the
 * adapter their globals only, so that a newer API (URL.canParse, structuredClone, ...) fails here.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromiumVersion, dispatchedCodes, loadAdapter, logged, plain, TIZEN_10, TIZEN_7, TIZEN_8, TIZEN_9 } from '../helpers/adapter.ts';
import { LATER_APIS } from '../fixtures/chromium.ts';
import { profileFor, TIZEN_8_PROFILE } from '../helpers/profile.ts';

const TVS = [TIZEN_7, TIZEN_8, TIZEN_9, TIZEN_10];

test('the user agents give the Chromium of each Tizen', () => {
    assert.deepEqual(TVS.map(chromiumVersion), [94, 108, 120, 130]);
    assert.throws(() => chromiumVersion('Mozilla/5.0'), /No Chromium version/);
});

test('the adapter realm has the builtins of the TV browser only', () => {
    const typeOf = (userAgent: string, expression: string): unknown => loadAdapter(userAgent).evaluate('typeof ' + expression);

    for (const expression of ['URL.canParse', 'structuredClone', '[].findLast', '[].toSorted', '[].with', 'Object.groupBy', 'Promise.withResolvers', 'Array.fromAsync',
        '"".isWellFormed', 'new Uint8Array().findLast', 'new Set().union', 'Iterator', '[].values().map', 'new ArrayBuffer(1).transfer', 'Error.isError',
        'RegExp.escape', 'Float16Array', 'URLSearchParams.prototype.size']) {
        assert.equal(typeOf(TIZEN_7, expression), 'undefined', expression);
    }
    // Chromium 94 has these
    for (const expression of ['[].at', 'Object.hasOwn', 'Promise.any', 'String.prototype.replaceAll', 'queueMicrotask', 'crypto.subtle']) {
        assert.notEqual(typeOf(TIZEN_7, expression), 'undefined', expression);
    }

    // Tizen 8 (Chromium 108): findLast and structuredClone, not toSorted nor URL.canParse
    assert.equal(typeOf(TIZEN_8, '[].findLast'), 'function');
    assert.equal(typeOf(TIZEN_8, 'structuredClone'), 'function');
    assert.equal(typeOf(TIZEN_8, '[].toSorted'), 'undefined');
    assert.equal(typeOf(TIZEN_8, 'URL.canParse'), 'undefined');
    // Tizen 9 (Chromium 120): URL.canParse, not URL.parse
    assert.equal(typeOf(TIZEN_9, 'URL.canParse'), 'function');
    assert.equal(typeOf(TIZEN_9, 'URL.parse'), 'undefined');
    assert.equal(typeOf(TIZEN_10, 'URL.parse'), 'function');
});

test('every API of the list is newer than Chromium 94, once', () => {
    for (const { since, name } of LATER_APIS) assert.ok(since > 94, name);
    assert.equal(new Set(LATER_APIS.map(({ name }) => name)).size, LATER_APIS.length);
});

test('what the harness gives the adapter has the builtins of the TV, not the ones of Node.js', async () => {
    const tv7 = loadAdapter(TIZEN_7);
    const tv10 = loadAdapter(TIZEN_10);
    const both = (expression: string): [unknown, unknown] => [tv7.evaluate(expression), tv10.evaluate(expression)];

    // Arrays and buffers: made in the adapter realm
    assert.deepEqual(both('typeof new TextEncoder().encode("a").toSorted'), ['undefined', 'function']);
    assert.deepEqual([typeof tv7.inRealm([1]).with, typeof tv10.inRealm([1]).with], ['undefined', 'function']);
    const transfer = (adapter: typeof tv7): Promise<unknown> => adapter.evaluate('crypto.subtle.digest("SHA-256", new TextEncoder().encode("a")).then((digest) => typeof digest.transfer)') as Promise<unknown>;
    assert.deepEqual([await transfer(tv7), await transfer(tv10)], ['undefined', 'function']);

    // A NodeList, not an Array of Node.js
    assert.deepEqual(both('typeof document.querySelectorAll("body").toSorted'), ['undefined', 'undefined']);
    assert.deepEqual(both('Array.isArray(document.querySelectorAll("body"))'), [false, false]);
    assert.equal(tv7.evaluate('document.querySelectorAll("body").item(0)'), tv7.document.body);
    assert.equal(tv7.evaluate('[...document.querySelectorAll("body, head")].length'), 2);

    // :has() selectors from Chromium 105 (Tizen 8)
    assert.throws(() => tv7.evaluate('document.querySelector("body:has(div)")'), /:has\(\) is Chromium 105\+/);
    assert.throws(() => tv7.evaluate('document.body.closest("html:has(body)")'), /not a valid selector/);
    assert.equal(loadAdapter(TIZEN_8).evaluate('document.querySelector("html:has(body)")?.localName'), 'html');

    // URLSearchParams size from Chromium 113 (Tizen 9), the other members are there
    const size = 'new URL("http://tv/?a=1").searchParams.size + "," + new URLSearchParams("a=1&b=2").size + "," + new URL("http://tv/?a=1").searchParams.get("a")';
    assert.deepEqual([tv7.evaluate(size), loadAdapter(TIZEN_8).evaluate(size), loadAdapter(TIZEN_9).evaluate(size)], ['undefined,undefined,1', 'undefined,undefined,1', '1,2,1']);
    assert.equal(tv7.evaluate('"size" in new URL("http://tv/").searchParams'), false);
});

test('Tizen 7 smoke test: load, init, links, profile and keys', async () => {
    const { adapter, profile, options } = await profileFor(TIZEN_7);
    assert.deepEqual(adapter.calls.errors, []);
    assert.deepEqual(logged(adapter, 'error'), []);
    assert.deepEqual(profile, TIZEN_8_PROFILE);
    assert.deepEqual(options, { enableSsaRender: true, maxVideoWidth: 4096 });
    assert.deepEqual(plain(adapter.NativeShell.AppHost.screen()), { width: 3840, height: 2160 });

    adapter.NativeShell.openUrl('https://jellyfin.org/');
    adapter.NativeShell.openUrl('ftp://jellyfin.org/');
    assert.deepEqual(adapter.calls.appControls.map((control) => control.uri), ['https://jellyfin.org/']);

    adapter.press(19);
    assert.deepEqual(dispatchedCodes(adapter), ['Pause']);
});

test('links open on every TV, with the debug logs on', () => {
    for (const userAgent of TVS) {
        const adapter = loadAdapter(userAgent, { storage: { tizenDebug: 'true' } });
        assert.doesNotThrow(() => adapter.NativeShell.openUrl('https://jellyfin.org/?api_key=secret'), userAgent);
        assert.doesNotThrow(() => adapter.NativeShell.openUrl('not a url'), userAgent);
        assert.deepEqual(adapter.calls.appControls.map((control) => control.uri), ['https://jellyfin.org/?api_key=secret'], userAgent);
    }
});
