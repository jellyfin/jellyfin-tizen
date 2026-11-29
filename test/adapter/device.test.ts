import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { loadAdapter, logged, type Page, plain, TIZEN_10 } from '../helpers/adapter.ts';

const HEX_ID = /^[0-9a-f]{32}$/;
// What the adapter computes from the DUID of the fake TV: SHA-256, first 16 bytes
const HASHED_ID = createHash('sha256').update('jellyfin-tizen|ZPCGVGAGGH73S').digest('hex').slice(0, 32);

const init = async (page: Page = {}) => plain(await loadAdapter(TIZEN_10, page).NativeShell.AppHost.init());

test('init gives a hashed device id from the DUID, the TV model and the app version', async () => {
    assert.deepEqual(await init(), {
        deviceId: HASHED_ID,
        deviceName: 'Samsung QE75QN90F',
        appName: 'Jellyfin for Tizen',
        appVersion: '12.4.3'
    });
});

test('the same TV gets the same id after a reinstall (empty storage), another TV another one', async () => {
    assert.equal((await init()).deviceId, HASHED_ID);
    const other = (await init({ duid: 'OTHERDUID0001' })).deviceId;
    assert.match(other, HEX_ID);
    assert.notEqual(other, HASHED_ID);
});

test('the id is stored once generated, and a stored id is kept', async () => {
    const adapter = loadAdapter(TIZEN_10);
    assert.equal(adapter.NativeShell.AppHost.deviceId(), ''); // before init: nothing stored yet
    await adapter.NativeShell.AppHost.init();
    assert.equal(adapter.store.get('_deviceId2'), HASHED_ID);
    assert.equal(adapter.NativeShell.AppHost.deviceId(), HASHED_ID);

    const kept = loadAdapter(TIZEN_10, { storage: { _deviceId2: 'TW96aWxsYS81LjAgKFNN' } });
    assert.equal(kept.NativeShell.AppHost.deviceId(), 'TW96aWxsYS81LjAgKFNN'); // known at load
    assert.equal(plain(await kept.NativeShell.AppHost.init()).deviceId, 'TW96aWxsYS81LjAgKFNN');
});

test('the base64 DUID id of an older version is replaced by the hashed one, not the one of another TV', async () => {
    const legacy = btoa('tizen|ZPCGVGAGGH73S').replace(/=/g, '1');
    const adapter = loadAdapter(TIZEN_10, { storage: { _deviceId2: legacy } });
    assert.equal(plain(await adapter.NativeShell.AppHost.init()).deviceId, HASHED_ID);
    assert.equal(adapter.store.get('_deviceId2'), HASHED_ID);

    const otherTv = btoa('tizen|OTHERDUID0001').replace(/=/g, '1');
    assert.equal((await init({ storage: { _deviceId2: otherTv } })).deviceId, otherTv);
});

test('without DUID, crypto.subtle or a working digest, a random id is generated and then kept', async () => {
    for (const page of [{ duid: null }, { subtle: false }, { subtle: 'reject' }, { productinfo: false }] satisfies Page[]) {
        const adapter = loadAdapter(TIZEN_10, page);
        const { deviceId } = plain(await adapter.NativeShell.AppHost.init());
        assert.match(deviceId, HEX_ID, JSON.stringify(page));
        assert.notEqual(deviceId, HASHED_ID);
        assert.equal(plain(await adapter.NativeShell.AppHost.init()).deviceId, deviceId);
        assert.equal(adapter.store.get('_deviceId2'), deviceId);
    }
    assert.notEqual((await init({ duid: null })).deviceId, (await init({ duid: null })).deviceId);
});

test('a failing digest is logged', async () => {
    const adapter = loadAdapter(TIZEN_10, { subtle: 'reject' });
    await adapter.NativeShell.AppHost.init();
    assert.deepEqual(logged(adapter, 'warn'), ['Cannot hash the DUID']);
});

test('an unknown model or no product info gives a generic device name', () => {
    assert.equal(loadAdapter(TIZEN_10, { model: null }).NativeShell.AppHost.deviceName(), 'Samsung Smart TV');
    assert.equal(loadAdapter(TIZEN_10, { productinfo: false }).NativeShell.AppHost.deviceName(), 'Samsung Smart TV');
});

test('a throwing product info is logged, and gives a generic name and a random id', async () => {
    const adapter = loadAdapter(TIZEN_10, { productinfo: 'throw' });
    const info = plain(await adapter.NativeShell.AppHost.init());
    assert.equal(info.deviceName, 'Samsung Smart TV');
    assert.match(info.deviceId, HEX_ID);
    assert.notEqual(info.deviceId, HASHED_ID);
    assert.ok(logged(adapter, 'warn').includes('productinfo is not available'));
});
