import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dispatchedCodes, loadAdapter, logged, plain, TIZEN_10 } from '../helpers/adapter.ts';
import { profileFor, TIZEN_9_PROFILE } from '../helpers/profile.ts';

test('supported features, whatever their case', () => {
    const { AppHost } = loadAdapter(TIZEN_10).NativeShell;
    for (const feature of ['exit', 'Exit', 'EXITMENU', 'externallinks', 'multiserver', 'screensaver', 'htmlvideoautoplay', 'subtitleburnsettings']) {
        assert.equal(AppHost.supports(feature), true, feature);
    }
    for (const feature of ['remotecontrol', 'chromecast', 'fileinput', 'exit ', '', undefined]) assert.equal(AppHost.supports(feature), false, String(feature));
});

test('TV layout, app name and version, no plugins', () => {
    const { NativeShell } = loadAdapter(TIZEN_10);
    assert.equal(NativeShell.AppHost.getDefaultLayout(), 'tv');
    assert.equal(NativeShell.AppHost.appName(), 'Jellyfin for Tizen');
    assert.equal(NativeShell.AppHost.appVersion(), '12.4.3');
    assert.deepEqual(plain(NativeShell.getPlugins()), []);
});

test('the fullscreen and media session calls of jellyfin-web are accepted and do nothing', () => {
    const adapter = loadAdapter(TIZEN_10);
    const { NativeShell } = adapter;
    NativeShell.enableFullscreen();
    NativeShell.disableFullscreen();
    NativeShell.updateMediaSession({ title: 'x' });
    NativeShell.hideMediaSession();
    assert.deepEqual(adapter.calls.errors, []);
    assert.deepEqual(adapter.calls.appControls, []);
});

test('the adapter runs once when its script is loaded twice', () => {
    const adapter = loadAdapter(TIZEN_10);
    const shell = adapter.NativeShell;
    adapter.reload();
    assert.equal(adapter.NativeShell, shell);
    assert.deepEqual(logged(adapter, 'warn'), ['Tizen adapter already loaded']);
    adapter.press(19);
    assert.deepEqual(dispatchedCodes(adapter), ['Pause']);
});

test('the NativeShell calls are logged with tizenDebug only', () => {
    const debug = loadAdapter(TIZEN_10, { storage: { tizenDebug: 'true' } });
    debug.NativeShell.AppHost.appName();
    debug.NativeShell.openUrl('https://jellyfin.org/?api_key=secret');
    const messages = logged(debug, 'log');
    assert.ok(messages.includes('AppHost.appName'), messages.join(', '));
    // Only the host of an opened URL: its query may carry a token
    const openUrl = debug.calls.logs.find(([level, message]) => level === 'log' && message === 'openUrl');
    assert.deepEqual(plain(openUrl?.[2]), { host: 'jellyfin.org' });
    // An invalid URL logs an empty host
    debug.NativeShell.openUrl('not a url');
    const invalid = debug.calls.logs.filter(([level, message]) => level === 'log' && message === 'openUrl')[1];
    assert.deepEqual(plain(invalid?.[2]), { host: '' });

    for (const value of [undefined, 'false', 'TRUE']) {
        const quiet = loadAdapter(TIZEN_10, value === undefined ? {} : { storage: { tizenDebug: value } });
        quiet.NativeShell.AppHost.appName();
        assert.ok(!logged(quiet, 'log').includes('AppHost.appName'), String(value));
    }
});

test('NativeShell is there even when a TV API the features need is missing', () => {
    const adapter = loadAdapter(TIZEN_10, { tvinputdevice: false });
    assert.equal(typeof adapter.NativeShell.AppHost.init, 'function');
    adapter.NativeShell.openUrl('https://jellyfin.org/');
    assert.deepEqual(adapter.calls.appControls.map((control) => control.uri), ['https://jellyfin.org/']);
    assert.deepEqual(adapter.calls.errors, []);
});

test('a localStorage that throws (disabled, full) does not stop the adapter', async () => {
    const { adapter, profile } = await profileFor(TIZEN_10, { storageError: true });
    assert.deepEqual(profile, TIZEN_9_PROFILE);
    assert.match(adapter.NativeShell.AppHost.deviceId(), /^[0-9a-f]{32}$/);
    assert.equal(adapter.store.size, 0);
    assert.deepEqual(logged(adapter, 'warn'), ['Cannot read tizenDebug', 'Cannot read _deviceId2', 'Cannot read subtitlerenderpgs', 'Cannot write subtitlerenderpgs',
        'Cannot read _deviceId2', 'Cannot write _deviceId2', 'Cannot read the credentials',
        // The Tizen settings of the profile, read at each profile: their defaults
        'Cannot read tizen.maxVideoResolution', 'Cannot read tizen.disableHevc']);
    assert.deepEqual(logged(adapter, 'error'), []);
    assert.deepEqual(adapter.calls.errors, []);
});

test('an unreadable app version gives a placeholder, NativeShell is still there', () => {
    const adapter = loadAdapter(TIZEN_10, { appInfo: 'throw' });
    assert.equal(adapter.NativeShell.AppHost.appVersion(), '0.0.0');
    assert.equal(adapter.NativeShell.AppHost.appName(), 'Jellyfin for Tizen');
});

test('a failing install is logged, NativeShell is there and the other installs still run', () => {
    const adapter = loadAdapter(TIZEN_10, { failingListener: 'click', html: '<a id="external" href="https://jellyfin.org/">x</a>' });
    assert.equal(typeof adapter.NativeShell.AppHost.init, 'function');
    assert.deepEqual(logged(adapter, 'error'), ['[tizen] links failed']);
    // links not installed: the click goes to the app window
    assert.equal(adapter.click(adapter.document.querySelector('#external')!), true);
    assert.deepEqual(adapter.calls.appControls, []);
    // the installs after it (keys) still ran
    adapter.press(19);
    assert.deepEqual(dispatchedCodes(adapter), ['Pause']);
});
