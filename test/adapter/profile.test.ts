import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type DeviceProfile, loadAdapter, logged, type Page, sampleProfile, TIZEN_10, TIZEN_7, TIZEN_8, TIZEN_9 } from '../helpers/adapter.ts';
import { profileFor, TIZEN_8_PROFILE, TIZEN_9_PROFILE } from '../helpers/profile.ts';

test('Tizen 9+ drops Windows Media and Opus in HLS', async () => {
    assert.deepEqual((await profileFor(TIZEN_10)).profile, TIZEN_9_PROFILE);
});

test('Windows Media is dropped from Tizen 9.0 exactly, kept on Tizen 8 and 7', async () => {
    assert.deepEqual((await profileFor(TIZEN_9)).profile, TIZEN_9_PROFILE);
    assert.deepEqual((await profileFor(TIZEN_8)).profile, TIZEN_8_PROFILE);
    assert.deepEqual((await profileFor(TIZEN_7)).profile, TIZEN_8_PROFILE);
});

test('the lists are cleaned whatever their case and spaces', async () => {
    const { profile } = await profileFor(TIZEN_10, {}, () => ({
        DirectPlayProfiles: [{ Container: 'MP4, WMV', Type: 'Video', VideoCodec: ' H264 , VC1', AudioCodec: 'AAC,WMAPRO' }]
    }));
    assert.deepEqual(profile.DirectPlayProfiles, [{ Container: 'mp4', Type: 'Video', VideoCodec: 'h264', AudioCodec: 'aac' }]);
});

test('a builder without lists gets none', async () => {
    assert.deepEqual((await profileFor(TIZEN_10, {}, () => ({}))).profile, { DirectPlayProfiles: [] });
    assert.deepEqual((await profileFor(TIZEN_8, {}, () => ({}))).profile, {});
});

test('Opus is removed from HLS on every TV: an HLS direct play left without audio goes, an HLS transcoding gets AAC', async () => {
    const { profile } = await profileFor(TIZEN_8, {}, () => ({
        DirectPlayProfiles: [{ Container: 'hls', Type: 'Video', AudioCodec: 'opus' }, { Container: 'hls', Type: 'Video' }],
        TranscodingProfiles: [
            { Container: 'ts', Type: 'Video', Protocol: 'hls', AudioCodec: 'opus' },
            { Container: 'ts', Type: 'Audio', Protocol: 'hls', AudioCodec: 'opus' },
            { Container: 'webm', Type: 'Video', Protocol: 'http', AudioCodec: 'opus' }
        ]
    }));
    assert.deepEqual(profile, {
        DirectPlayProfiles: [],
        TranscodingProfiles: [
            { Container: 'ts', Type: 'Video', Protocol: 'hls', AudioCodec: 'aac' },
            { Container: 'ts', Type: 'Audio', Protocol: 'hls', AudioCodec: 'opus' }, // audio only: not the Samsung player
            { Container: 'webm', Type: 'Video', Protocol: 'http', AudioCodec: 'opus' }
        ]
    });
});

test('builder options: SSA rendering, and the widest video the panel plays', async () => {
    assert.deepEqual((await profileFor(TIZEN_10)).options, { enableSsaRender: true, maxVideoWidth: 4096 });
    assert.deepEqual((await profileFor(TIZEN_10, { uhd: false })).options, { enableSsaRender: true, maxVideoWidth: 1920 });
    assert.deepEqual((await profileFor(TIZEN_10, { is8K: true })).options, { enableSsaRender: true }); // no limit
});

test('the widest video comes from the display info, or from the panel before it', async () => {
    // A UI in 2560 on a Full HD panel: the display info wins
    assert.equal((await profileFor(TIZEN_10, { uhd: false, display: { resolutionWidth: 2560, resolutionHeight: 1440 } })).options?.maxVideoWidth, 2560);
    // Before init, or without display info: the panel
    assert.equal((await profileFor(TIZEN_10, {}, sampleProfile, { init: false })).options?.maxVideoWidth, 4096);
    assert.equal((await profileFor(TIZEN_10, { uhd: false, display: 'error' })).options?.maxVideoWidth, 1920);
    assert.equal((await profileFor(TIZEN_10, { is8K: true, display: 'error' })).options?.maxVideoWidth, undefined);
});

const hevc = (profile: string, level: string) => (): DeviceProfile => ({ ...sampleProfile(), CodecProfiles: [{ Type: 'Video', Codec: 'hevc', Conditions: [
    { Condition: 'EqualsAny', Property: 'VideoProfile', Value: profile },
    { Condition: 'LessThanEqual', Property: 'VideoLevel', Value: level }
] }] });
const hevcConditions = async (page: Page, build: () => DeviceProfile): Promise<string[]> =>
    (await profileFor(TIZEN_10, page, build)).profile.CodecProfiles![0]!.Conditions!.map((condition) => condition.Value);

test('HEVC Main10 is forced on a UHD panel whose canPlayType misses it, the level raised to 153 at least', async () => {
    assert.deepEqual(await hevcConditions({}, hevc('main', '150')), ['main|main 10', '153']);
    assert.deepEqual(await hevcConditions({}, hevc('main', '152')), ['main|main 10', '153']);
    assert.deepEqual(await hevcConditions({}, hevc('main', '153')), ['main|main 10', '153']);
    assert.deepEqual(await hevcConditions({}, hevc('main|main 10', '156')), ['main|main 10', '156']); // never lowered
    assert.deepEqual(await hevcConditions({ canPlay: 'no' }, hevc('main', '150')), ['main|main 10', '153']);
});

test('HEVC is left as is when the TV reports Main10, or on a Full HD panel', async () => {
    assert.deepEqual(await hevcConditions({ canPlay: 'probably' }, hevc('main', '150')), ['main', '150']);
    assert.deepEqual(await hevcConditions({ canPlay: 'maybe' }, hevc('main', '150')), ['main', '150']);
    assert.deepEqual(await hevcConditions({ uhd: false }, hevc('main', '150')), ['main', '150']);
});

test('only the HEVC video conditions are changed', async () => {
    const codecProfiles = [
        { Type: 'Video', Codec: 'h264', Conditions: [{ Condition: 'EqualsAny', Property: 'VideoProfile', Value: 'high' }, { Condition: 'LessThanEqual', Property: 'VideoLevel', Value: '52' }] },
        { Type: 'VideoAudio', Codec: 'hevc', Conditions: [{ Condition: 'LessThanEqual', Property: 'VideoLevel', Value: '120' }] },
        { Type: 'Video', Codec: 'hevc', Conditions: [{ Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '8' }] },
        { Type: 'Video', Codec: 'hevc' }
    ];
    const { profile } = await profileFor(TIZEN_10, {}, () => ({ ...sampleProfile(), CodecProfiles: structuredClone(codecProfiles) }));
    assert.deepEqual(profile.CodecProfiles, codecProfiles);
});

test('PGS rendering and fMP4-HLS are defaults that the user settings keep', async () => {
    const { adapter } = await profileFor(TIZEN_10, { storage: {
        jellyfin_credentials: JSON.stringify({ Servers: [{ UserId: 'u1' }, { UserId: 'u2' }, {}] }),
        'u2-preferFmp4HlsContainer': 'false'
    } });
    assert.deepEqual(Object.fromEntries(adapter.store), {
        jellyfin_credentials: JSON.stringify({ Servers: [{ UserId: 'u1' }, { UserId: 'u2' }, {}] }),
        subtitlerenderpgs: 'true',
        'u1-preferFmp4HlsContainer': 'true',
        'u2-preferFmp4HlsContainer': 'false',
        _deviceId2: adapter.NativeShell.AppHost.deviceId()
    });

    assert.equal(loadAdapter(TIZEN_10, { storage: { subtitlerenderpgs: 'false' } }).store.get('subtitlerenderpgs'), 'false');
    assert.equal(loadAdapter(TIZEN_10).store.get('subtitlerenderpgs'), 'true'); // at load, before any profile
});

test('a user signed in later gets the fMP4-HLS default at the next profile', async () => {
    const { adapter } = await profileFor(TIZEN_10);
    assert.equal(adapter.store.get('u3-preferFmp4HlsContainer'), undefined);
    adapter.store.set('jellyfin_credentials', JSON.stringify({ Servers: [{ UserId: 'u3' }] }));
    adapter.NativeShell.AppHost.getDeviceProfile(sampleProfile);
    assert.equal(adapter.store.get('u3-preferFmp4HlsContainer'), 'true');
});

test('unreadable credentials do not break the profile', async () => {
    const { profile, adapter } = await profileFor(TIZEN_10, { storage: { jellyfin_credentials: '{not json' } });
    assert.deepEqual(profile, TIZEN_9_PROFILE);
    assert.deepEqual(logged(adapter, 'warn'), ['Cannot read the credentials']);
});

test('a failing retouch is logged and skipped, the profile of jellyfin-web is still returned', async () => {
    // A broken codec profile: only the HEVC fix fails, the other retouches apply
    const broken = await profileFor(TIZEN_10, {}, () => ({ ...sampleProfile(), CodecProfiles: [null] } as unknown as DeviceProfile));
    assert.deepEqual(broken.profile, { ...TIZEN_9_PROFILE, CodecProfiles: [null] });
    assert.deepEqual(logged(broken.adapter, 'warn'), ['Profile retouch fixHevcProfile failed, skipped']);

    // Broken direct play profiles: both list retouches fail, the lists are returned as they are
    const transcoding = [{ Container: 'ts', Type: 'Video', Protocol: 'hls', AudioCodec: 'aac,opus' }];
    const lists = await profileFor(TIZEN_10, {}, () => ({ DirectPlayProfiles: [null], TranscodingProfiles: structuredClone(transcoding) } as unknown as DeviceProfile));
    assert.deepEqual(lists.profile, { DirectPlayProfiles: [null], TranscodingProfiles: transcoding });
    assert.deepEqual(logged(lists.adapter, 'warn'), ['Profile retouch removeWindowsMedia failed, skipped', 'Profile retouch removeOpusFromHls failed, skipped']);
    assert.deepEqual(lists.adapter.calls.errors, []);
});

test('an HEVC condition without a Value (null or missing) is left unchanged', async () => {
    const conditions = [
        { Condition: 'EqualsAny', Property: 'VideoProfile', Value: null },
        { Condition: 'LessThanEqual', Property: 'VideoLevel' }
    ];
    const { profile } = await profileFor(TIZEN_10, {}, () => ({ ...sampleProfile(), CodecProfiles: [{ Type: 'Video', Codec: 'hevc', Conditions: structuredClone(conditions) }] } as unknown as DeviceProfile));
    assert.deepEqual(profile.CodecProfiles, [{ Type: 'Video', Codec: 'hevc', Conditions: conditions }]);
});
