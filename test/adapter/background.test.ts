import assert from 'node:assert/strict';
import { test } from 'node:test';
import { background, DIRECT_STREAM, FakeEvent, flush, ITEM, loadAdapter, logged, NEW_STREAM, playback, POSITION, RESTART, SERVER, SERVER_STREAM, TIZEN_10 } from '../helpers/adapter.ts';
import type { Playback } from '../helpers/adapter.ts';

// --- Short background: Tizen pauses and resumes the media itself ---------------------------------

test('the playback resumes after a short background, at its position', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    await background(adapter, media, 10_000);
    assert.equal(media.paused, false);
    assert.equal(media.currentTime, POSITION);
    assert.deepEqual(media.seeks, []);
    assert.deepEqual(requests, []);
});

test('a pause less than 1.5 s before the hide is the one of Tizen (resumed), not from 1.5 s (the user\'s, kept)', async () => {
    const tizen = playback();
    await background(tizen.adapter, tizen.media, 10_000, { pausedBeforeHideMs: 1499 });
    assert.equal(tizen.media.paused, false);

    const user = playback();
    await background(user.adapter, user.media, 10_000, { pausedBeforeHideMs: 1500 });
    assert.equal(user.media.paused, true);
    assert.equal(user.media.plays, 1); // only the one of the playback
});

test('a media playing at the hide is paused by the adapter and resumed', () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    media!.play();

    adapter.setHidden(true);
    assert.equal(media!.paused, true);
    adapter.setHidden(false);
    assert.equal(media!.paused, false);
    assert.equal(media!.plays, 2);
});

test('a media paused long before the hide, or never played, is left alone', () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    adapter.setHidden(true);
    adapter.setHidden(false);
    assert.equal(media!.paused, true);
    assert.equal(media!.plays, 0);
    assert.deepEqual(media!.seeks, []);
});

test('the position is restored when the media moved more than 5 s away, not at 5 s', async () => {
    const moved = playback();
    await background(moved.adapter, moved.media, 10_000, { reloadedAt: POSITION - 5.5 });
    assert.deepEqual(moved.media.seeks, [POSITION]);

    const close = playback();
    await background(close.adapter, close.media, 10_000, { reloadedAt: POSITION - 5 });
    assert.deepEqual(close.media.seeks, []);
    assert.equal(close.media.currentTime, POSITION - 5);
});

test('the resume marks are removed from the media after the return', async () => {
    const { adapter, media } = playback();
    await background(adapter, media, 10_000);
    assert.equal(media.getAttribute('data-tizen-resume'), null);
    assert.equal(media.getAttribute('data-tizen-position'), null);
});

test('a refused play() after the return is logged, the media stays paused', async () => {
    const { adapter, media } = playback();
    media.failPlay = true;
    await background(adapter, media, 10_000);
    assert.equal(media.paused, true);
    assert.deepEqual(logged(adapter, 'warn'), ['Cannot resume the playback']);
});

// --- Long background: the server stopped its stream ----------------------------------------------

test('a direct play resumes at its position after a long background', async () => {
    const { adapter, media, requests } = playback({ src: DIRECT_STREAM });
    await background(adapter, media, 600_000);
    assert.equal(media.paused, false);
    assert.deepEqual(media.seeks, [POSITION]);
    assert.deepEqual(requests, []);
});

test('a server stream is played again from its position, with its streams, from 60 s of background, not before', async () => {
    const before = playback({ src: SERVER_STREAM });
    await background(before.adapter, before.media, 59_999);
    assert.deepEqual(before.requests, []);
    assert.equal(before.media.paused, false);

    const after = playback({ src: SERVER_STREAM });
    await background(after.adapter, after.media, 60_000);
    assert.deepEqual(after.requests, [RESTART]);
    assert.deepEqual(after.queries, [{ deviceId: 'dev' }]);
    assert.equal(after.media.paused, true); // until the new playback starts
});

test('the streams of the last report are used: reportPlaybackStart too', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, report: 'reportPlaybackStart' });
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, [RESTART]);
});

test('without a report of this item, the streams come from the URL, subtitles off', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, reportedItem: 'another-item' });
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, ['Sessions/session1/Playing?playCommand=PlayNow&itemIds=' + ITEM + '&startPositionTicks=15380000000&mediaSourceId=abc&audioStreamIndex=1&subtitleStreamIndex=-1']);
});

test('a report with a dashed item id is the same item', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, reportedItem: '2472F7A8-B823-33BB-09CD-BB4867B36F86' });
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, [RESTART]);
});

test('without a report, the streams of the server session are used when it plays this item', async () => {
    const PlayState = { MediaSourceId: 'src2', AudioStreamIndex: 2, SubtitleStreamIndex: 3 };
    const sessionStreams = 'Sessions/session1/Playing?playCommand=PlayNow&itemIds=' + ITEM + '&startPositionTicks=15380000000&mediaSourceId=src2&audioStreamIndex=2&subtitleStreamIndex=3';
    const urlStreams = 'Sessions/session1/Playing?playCommand=PlayNow&itemIds=' + ITEM + '&startPositionTicks=15380000000&mediaSourceId=abc&audioStreamIndex=1&subtitleStreamIndex=-1';

    for (const [session, expected] of [
        [{ Id: 'session1', NowPlayingItem: { Id: '2472f7a8-b823-33bb-09cd-bb4867b36f86' }, PlayState }, sessionStreams],
        [{ Id: 'session1', PlayState }, sessionStreams], // the session does not say which item
        [{ Id: 'session1', NowPlayingItem: { Id: 'another-item' }, PlayState }, urlStreams],
        [{ Id: 'session1', NowPlayingItem: { Id: ITEM }, PlayState: null }, urlStreams]
    ] as const) {
        const { adapter, media, requests } = playback({ src: SERVER_STREAM, reportedItem: 'another-item', sessions: [[session]] });
        await background(adapter, media, 600_000);
        assert.deepEqual(requests, [expected], JSON.stringify(session));
    }
});

test('the last report wins over the server session', async () => {
    const session = { Id: 'session1', NowPlayingItem: { Id: ITEM }, PlayState: { MediaSourceId: 'src2', AudioStreamIndex: 2, SubtitleStreamIndex: 3 } };
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, sessions: [[session]] });
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, [RESTART]);
});

test('a live TV stream is tuned again, without position nor media source', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM + '&LiveStreamId=live1' });
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, ['Sessions/session1/Playing?playCommand=PlayNow&itemIds=' + ITEM + '&audioStreamIndex=1&subtitleStreamIndex=5']);
});

test('a stream with an infinite duration is live TV too', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, duration: Infinity });
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, ['Sessions/session1/Playing?playCommand=PlayNow&itemIds=' + ITEM + '&audioStreamIndex=1&subtitleStreamIndex=5']);
});

test('a stream at position 0 is only resumed', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    media.setTime(0);
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, []);
    assert.equal(media.paused, false);
});

test('a stream of another server is not restarted through the current one', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM.replace(SERVER, 'http://other/jellyfin') });
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, []);
    assert.equal(media.paused, false);
    assert.deepEqual(logged(adapter, 'warn'), ['Cannot restart the playback']);
});

test('the restart waits for the server session to come back', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, sessions: [[], []] });
    await background(adapter, media, 600_000);
    await adapter.advance(4_999); // attempts at 0 and 2.5 s
    assert.deepEqual(requests, []);
    await adapter.advance(1);
    assert.deepEqual(requests, [RESTART]);
});

test('the restart waits for the network', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    adapter.navigator.onLine = false;
    await background(adapter, media, 600_000);
    await adapter.advance(5_000);
    assert.deepEqual(requests, []);

    adapter.navigator.onLine = true;
    await adapter.advance(2_499);
    assert.deepEqual(requests, []);
    await adapter.advance(1);
    assert.deepEqual(requests, [RESTART]);
});

test('an undelivered command is sent again, 8 times at most, then the playback resumes', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, deliver: false });
    await background(adapter, media, 600_000);
    await adapter.advance(7 * 8_000);
    assert.equal(requests.length, 8);
    assert.equal(media.paused, true);

    await adapter.advance(7_999);
    assert.equal(media.paused, true);
    await adapter.advance(1);
    assert.equal(requests.length, 8);
    assert.equal(media.paused, false);
    assert.equal(logged(adapter, 'warn').filter((message) => message === 'The restart command was not delivered').length, 8);
});

test('the playback resumes when the server never comes back', async () => {
    const { adapter, media, requests, queries } = playback({ src: SERVER_STREAM, sessions: Array.from({ length: 20 }, () => []) });
    await background(adapter, media, 600_000);
    await adapter.advance(19_999); // 8 attempts, 2.5 s apart, and the last wait
    assert.equal(media.paused, true);

    await adapter.advance(1);
    assert.deepEqual(requests, []);
    assert.equal(queries.length, 8);
    assert.equal(media.paused, false);
});

test('the playback resumes when jellyfin-web has no API client any more', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    adapter.ApiClient = undefined;
    await background(adapter, media, 600_000);
    await adapter.advance(20_000);
    assert.deepEqual(requests, []);
    assert.equal(media.paused, false);
});

test('the playback reports are hooked once per API client, and passed through', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    const reports: unknown[] = [];
    adapter.ApiClient = { reportPlaybackStart: (info) => { reports.push(info); return 'sent'; } };
    const original = adapter.ApiClient.reportPlaybackStart;
    media!.fire('playing');
    const hooked = adapter.ApiClient.reportPlaybackStart;
    assert.notEqual(hooked, original);
    media!.fire('playing');
    assert.equal(adapter.ApiClient.reportPlaybackStart, hooked); // not hooked twice
    assert.equal(adapter.ApiClient.reportPlaybackStart!({ ItemId: 'a' }), 'sent');
    adapter.ApiClient.reportPlaybackStart!({});
    assert.deepEqual(reports, [{ ItemId: 'a' }, {}]);

    // An API client without the reports (or not created yet) is left as it is
    const bare = {};
    adapter.ApiClient = bare;
    media!.fire('playing');
    assert.deepEqual(Object.keys(bare), []);
    adapter.ApiClient = undefined;
    media!.fire('playing');
    await flush();
    assert.deepEqual(adapter.calls.errors, []);
});

// --- Playback reports not seen (jellyfin-web reporting another way) -------------------------------

const REPORT_WARNING = /^No playback report captured after 30 s of playback/;
const reportWarnings = (adapter: ReturnType<typeof loadAdapter>): string[] => logged(adapter, 'warn').filter((message) => REPORT_WARNING.test(message));

test('a playback without any report through ApiClient is warned once, after 30 s', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    media!.play();
    await adapter.advance(29_999);
    assert.deepEqual(reportWarnings(adapter), []);
    await adapter.advance(1);
    assert.equal(reportWarnings(adapter).length, 1);

    media!.pause();
    media!.play();
    await adapter.advance(60_000);
    assert.equal(reportWarnings(adapter).length, 1);
});

test('no report warning with reports, or when the playback stopped within 30 s', async () => {
    const reported = playback();
    await reported.adapter.advance(60_000);
    assert.deepEqual(reportWarnings(reported.adapter), []);

    const stopped = loadAdapter(TIZEN_10, { medias: 1 });
    stopped.medias[0]!.play();
    await stopped.advance(10_000);
    stopped.medias[0]!.pause();
    await stopped.advance(60_000);
    assert.deepEqual(reportWarnings(stopped), []);
});


// --- Restart given up, or not delivered -------------------------------------------------------------

test('a NaN duration (not known yet) is not live: the restart keeps the position and media source', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, duration: NaN });
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, [RESTART]);
});

test('the app hidden again during the retries: no more commands, no resume', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, deliver: false });
    await background(adapter, media, 600_000);
    assert.equal(requests.length, 1);
    adapter.setHidden(true);
    await adapter.advance(120_000);
    assert.equal(requests.length, 1);
    assert.equal(media.paused, true);
    assert.equal(media.plays, 1);
    assert.deepEqual(logged(adapter, 'log').filter((message) => message.startsWith('Restart given up')).length, 1);
});

test('the player removed during the retries (Back): no more commands, no resume', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, deliver: false });
    await background(adapter, media, 600_000);
    media.remove();
    await adapter.advance(120_000);
    assert.equal(requests.length, 1);
    assert.equal(media.plays, 1);
});

test('another source played by the user during the retries: no command, no resume', async () => {
    const { adapter, media, requests, queries } = playback({ src: SERVER_STREAM, sessions: [[], [], [], []] });
    await background(adapter, media, 600_000);
    assert.equal(queries.length, 1);
    media.currentSrc = DIRECT_STREAM;
    await adapter.advance(120_000);
    assert.equal(queries.length, 1);
    assert.deepEqual(requests, []);
    assert.equal(media.plays, 1);
});

test('the app hidden while the session is fetched: the command is not sent', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    const api = adapter.ApiClient!;
    const getSessions = api.getSessions!;
    api.getSessions = (query) => {
        adapter.setHidden(true);
        return getSessions(query);
    };
    await background(adapter, media, 600_000);
    await adapter.advance(60_000);
    assert.deepEqual(requests, []);
    assert.equal(media.plays, 1);
});

test('a theme song loaded meanwhile, or the same source reloaded, is not the new playback', async () => {
    for (const onCommand of [
        ({ adapter }: Playback): void => {
            const theme = adapter.addMedia('audio');
            theme.currentSrc = SERVER + '/Audio/theme/stream.mp3';
            theme.fire('loadstart');
        },
        ({ media }: Playback): void => media.fire('loadstart'),
        ({ adapter }: Playback): void => void adapter.document.body.dispatchEvent(new FakeEvent('loadstart'))
    ]) {
        const { adapter, media, requests } = playback({ src: SERVER_STREAM, onCommand });
        await background(adapter, media, 600_000);
        await adapter.advance(7_999);
        assert.equal(requests.length, 1);
        await adapter.advance(1);
        assert.deepEqual(logged(adapter, 'warn'), ['The restart command was not delivered']);
    }
});

test('a new video element of the player is the new playback', async () => {
    const { adapter, media, requests } = playback({
        src: SERVER_STREAM,
        onCommand: ({ adapter: page }) => {
            const video = page.addMedia('video');
            video.currentSrc = NEW_STREAM;
            video.fire('loadstart');
        }
    });
    await background(adapter, media, 600_000);
    await adapter.advance(60_000);
    assert.deepEqual(requests, [RESTART]);
    assert.deepEqual(logged(adapter, 'warn'), []);
});


test('each playback without reports is warned once, a reported one is not', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    media!.currentSrc = DIRECT_STREAM;
    media!.play();
    await adapter.advance(30_000);
    assert.equal(reportWarnings(adapter).length, 1);

    // Stopped (emptied), then another playback without reports
    media!.pause();
    media!.fire('emptied');
    media!.play();
    await adapter.advance(30_000);
    assert.equal(reportWarnings(adapter).length, 2);

    // Ended, then a reported playback
    media!.finish();
    adapter.ApiClient = { reportPlaybackProgress: () => undefined };
    media!.play();
    adapter.ApiClient.reportPlaybackProgress!({ ItemId: ITEM });
    await adapter.advance(60_000);
    assert.equal(reportWarnings(adapter).length, 2);

    // A new source in the same element, without events in between, and no reports
    media!.currentSrc = SERVER_STREAM;
    media!.pause();
    media!.play();
    await adapter.advance(30_000);
    assert.equal(reportWarnings(adapter).length, 3);
});

test('a playback paused before 30 s is checked again from its next playing', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    media!.play();
    await adapter.advance(10_000);
    media!.pause();
    await adapter.advance(30_000); // the check at 30 s finds it paused
    assert.deepEqual(reportWarnings(adapter), []);

    media!.play();
    await adapter.advance(29_999);
    assert.deepEqual(reportWarnings(adapter), []);
    await adapter.advance(1);
    assert.equal(reportWarnings(adapter).length, 1);
});

test('an ended playback cancels its check: the next one is warned 30 s after its own start', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    media!.play();
    await adapter.advance(20_000);
    media!.finish();
    media!.play(); // played again at once
    await adapter.advance(29_999);
    assert.deepEqual(reportWarnings(adapter), []);
    await adapter.advance(1);
    assert.equal(reportWarnings(adapter).length, 1);
});

test('a playback ended before 30 s is not warned', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    media!.play();
    await adapter.advance(20_000);
    media!.finish();
    await adapter.advance(60_000);
    assert.deepEqual(reportWarnings(adapter), []);
    assert.equal(adapter.clock.pending, 0);
});

test('the wait for the new source removes its listener, whether it came or not', async () => {
    for (const deliver of [true, false]) {
        const { adapter, media } = playback({ src: SERVER_STREAM, deliver });
        const loadstartListeners = (): number => adapter.listenerCount(adapter.document, 'loadstart');
        assert.equal(loadstartListeners(), 0);
        await background(adapter, media, 600_000);
        if (!deliver) {
            assert.equal(loadstartListeners(), 1, 'waiting');
            await adapter.advance(8 * 8_000); // the 8 commands, not delivered
        }
        assert.equal(loadstartListeners(), 0, String(deliver));
    }
});

// --- Restart: failing server calls ----------------------------------------------------------------

test('a failing getSessions is retried 2.5 s later', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    const api = adapter.ApiClient!;
    const getSessions = api.getSessions!;
    let failures = 2;
    api.getSessions = (query) => (failures-- > 0 ? Promise.reject(new Error('network')) : getSessions(query));
    await background(adapter, media, 600_000);
    await adapter.advance(4_999);
    assert.deepEqual(requests, []);
    await adapter.advance(1);
    assert.deepEqual(requests, [RESTART]);
    assert.deepEqual(logged(adapter, 'warn'), ['Cannot restart the playback yet', 'Cannot restart the playback yet']);
    assert.equal(media.plays, 1); // the new playback plays, not the old one
});

test('a rejected command is sent again 2.5 s later', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    const api = adapter.ApiClient!;
    const ajax = api.ajax!;
    let failures = 1;
    api.ajax = (request) => {
        if (failures-- <= 0) return ajax(request);
        requests.push('rejected');
        return Promise.reject(new Error('502 Bad Gateway'));
    };
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, ['rejected']);
    await adapter.advance(2_499);
    assert.deepEqual(requests, ['rejected']);
    await adapter.advance(1);
    assert.deepEqual(requests, ['rejected', RESTART]);
    assert.deepEqual(logged(adapter, 'warn'), ['Cannot restart the playback yet']);
    assert.equal(media.plays, 1);
});

test('the player removed while the server session is not back yet: no command, no resume', async () => {
    const { adapter, media, requests, queries } = playback({ src: SERVER_STREAM, sessions: [[], [], [], []] });
    await background(adapter, media, 600_000);
    assert.equal(queries.length, 1);
    media.remove();
    await adapter.advance(60_000);
    assert.equal(queries.length, 1);
    assert.deepEqual(requests, []);
    assert.equal(media.plays, 1);
    assert.deepEqual(logged(adapter, 'log').filter((message) => message.startsWith('Restart given up')).length, 1);
});

// --- Media events as tasks (the browsers queue them) ------------------------------------------------

test('media events as tasks: the hide comes before the pause of the adapter, the playback still resumes', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, asyncEvents: true });
    const [media] = adapter.medias;
    const events: string[] = [];
    for (const type of ['visibilitychange', 'pause', 'playing']) adapter.document.addEventListener(type, () => events.push(type), true);

    void media!.play();
    assert.deepEqual(events, []); // queued
    await flush();
    adapter.setHidden(true);
    assert.equal(media!.paused, true); // at once, its event later
    await flush();
    adapter.setHidden(false);
    assert.equal(media!.paused, false);
    await flush();
    assert.deepEqual(events, ['playing', 'visibilitychange', 'pause', 'visibilitychange', 'playing']);
    assert.deepEqual(adapter.calls.screenSaver, [0, 1, 0]);
});

test('media events as tasks: a pause of Tizen whose event comes after the hide is still the one of Tizen', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, asyncEvents: true });
    const [media] = adapter.medias;
    void media!.play();
    await flush();
    media!.pause(); // Tizen, just before the hide: its event is queued
    adapter.setHidden(true);
    await adapter.advance(10_000);
    adapter.setHidden(false);
    await flush();
    assert.equal(media!.paused, false);
});

test('media events as tasks: a pause of the user, its event delivered before the hide, is not resumed', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, asyncEvents: true });
    const [media] = adapter.medias;
    void media!.play();
    await flush();
    media!.pause();
    await flush();
    await adapter.advance(2_000);
    adapter.setHidden(true);
    await adapter.advance(10_000);
    adapter.setHidden(false);
    await flush();
    assert.equal(media!.paused, true);
});
