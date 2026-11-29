import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadAdapter, logged, type Page, plain, sampleProfile, TIZEN_10 } from '../helpers/adapter.ts';

const screenOf = async (page: Page): Promise<unknown> => {
    const { AppHost } = loadAdapter(TIZEN_10, page).NativeShell;
    await AppHost.init();
    return plain(AppHost.screen());
};

test('the UI resolution is scaled to the panel: Full HD, UHD, 8K', async () => {
    assert.deepEqual(await screenOf({ uhd: false }), { width: 1920, height: 1080 });
    assert.deepEqual(await screenOf({}), { width: 3840, height: 2160 });
    assert.deepEqual(await screenOf({ is8K: true }), { width: 7680, height: 4320 });
});

test('a UI already in UHD (3840 wide) is not scaled again, 3839 is', async () => {
    assert.deepEqual(await screenOf({ display: { resolutionWidth: 3840, resolutionHeight: 2160 } }), { width: 3840, height: 2160 });
    assert.deepEqual(await screenOf({ display: { resolutionWidth: 3839, resolutionHeight: 2160 } }), { width: 7678, height: 4320 });
});

test('no screen size before init', () => {
    assert.equal(loadAdapter(TIZEN_10).NativeShell.AppHost.screen(), null);
});

test('a failing display info (error callback or exception) leaves no screen size, init still resolves', async () => {
    for (const display of ['error', 'throw'] as const) {
        const adapter = loadAdapter(TIZEN_10, { display });
        const info = plain(await adapter.NativeShell.AppHost.init());
        assert.equal(info.appName, 'Jellyfin for Tizen');
        assert.equal(adapter.NativeShell.AppHost.screen(), null);
        assert.deepEqual(logged(adapter, 'error'), ['DISPLAY info failed'], display);
    }
});

test('init waits at most 2 s for the display info, a late answer is still applied', async () => {
    const adapter = loadAdapter(TIZEN_10, { display: 'never', storage: { _deviceId2: 'stored' } });
    let done = false;
    const init = adapter.NativeShell.AppHost.init().then(() => { done = true; });

    await adapter.advance(1999);
    assert.equal(done, false);
    await adapter.advance(1);
    assert.equal(done, true);
    await init;
    assert.equal(adapter.NativeShell.AppHost.screen(), null);
    assert.deepEqual(logged(adapter, 'warn'), ['DISPLAY info timed out']);

    adapter.calls.display[0]!({ resolutionWidth: 1920, resolutionHeight: 1080 });
    assert.deepEqual(plain(adapter.NativeShell.AppHost.screen()), { width: 3840, height: 2160 });
});

test('the display info is read once, however many times init is called', async () => {
    const adapter = loadAdapter(TIZEN_10, { display: 'never', storage: { _deviceId2: 'stored' } });
    const first = adapter.NativeShell.AppHost.init();
    const second = adapter.NativeShell.AppHost.init();
    await adapter.advance(2000);
    await Promise.all([first, second]);
    assert.equal(adapter.calls.display.length, 1);
    assert.equal(adapter.clock.pending, 0); // the timeout is gone
});

test('an answer in time cancels the timeout', async () => {
    const adapter = loadAdapter(TIZEN_10);
    await adapter.NativeShell.AppHost.init();
    assert.equal(adapter.clock.pending, 0);
    assert.deepEqual(logged(adapter, 'warn'), []);
});

test('the panel is read once from the product info', async () => {
    const adapter = loadAdapter(TIZEN_10, { uhd: false });
    await adapter.NativeShell.AppHost.init(); // the panel scales the display info
    adapter.NativeShell.AppHost.getDeviceProfile(sampleProfile); // and decides the HEVC fix
    adapter.NativeShell.AppHost.getDeviceProfile(sampleProfile);
    assert.deepEqual(adapter.calls.productinfo.filter((name) => name.endsWith('PanelSupported')), ['is8KPanelSupported', 'isUdPanelSupported']);
});
