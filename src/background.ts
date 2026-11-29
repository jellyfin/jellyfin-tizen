// Background: pause and resume, restart of the server streams

// Tizen pauses the media itself just before the app is hidden, and plays it again just before
// it is visible: a pause this close to the hide was not the user's
const PLATFORM_PAUSE_WINDOW = 1500;
// The server stops a remux/transcode after a minute without news from the player, and later
// ends the session: the default delay of the restart (restartDelay of the Tizen settings)
function getRestartDelay(): number {
    return Number(readChoice('restartDelay'));
}
// Further than this from the position saved at the hide, the playback did not resume where it was
const RESTART_TOLERANCE = 5;
// HLS stream remuxed or transcoded by the server
const SERVER_STREAM = /\/videos\/[^/]+\/master\.m3u8/i;

// Streams of the current playback, as jellyfin-web last reported them to the server (the
// subtitle index is not in the stream URL when the TV renders the subtitles)
let lastReport: PlaybackReport = {};
const trackedClients = new WeakSet<JellyfinApiClient>();
const normalizeId = (id: string): string => id.replace(/-/g, '').toLowerCase();

// The only place that overrides jellyfin-apiclient: if jellyfin-web stops reporting through
// these methods (e.g. through the SDK), only the stream URL and the session are left
function interceptPlaybackReports(api: JellyfinApiClient): void {
    for (const method of ['reportPlaybackStart', 'reportPlaybackProgress'] as const) {
        const report = api[method];
        if (typeof report !== 'function') continue;

        api[method] = function (this: JellyfinApiClient, info: PlaybackReport, ...rest: unknown[]): Promise<unknown> {
            if (info?.ItemId) {
                reportSeen = true;
                lastReport = {
                    ItemId: normalizeId(info.ItemId),
                    MediaSourceId: info.MediaSourceId,
                    AudioStreamIndex: info.AudioStreamIndex,
                    SubtitleStreamIndex: info.SubtitleStreamIndex
                };
            }
            return report.call(this, info, ...rest);
        };
    }
}

function trackPlaybackReports(): void {
    const api = window.ApiClient;
    if (!api || trackedClients.has(api)) return;
    trackedClients.add(api);
    interceptPlaybackReports(api);
}

// Warned once per playback: it has run this long and no report went through ApiClient
const REPORT_WARN_DELAY = 30000;
let reportSeen = false;
let reportWarned = false;
let reportCheck = 0;
// Source of each media at its last 'playing': another one is a new playback
const playingSrc = new WeakMap<HTMLMediaElement, string>();

function checkPlaybackReports(): void {
    if (reportWarned || reportCheck || reportSeen) return;
    reportCheck = setTimeout(() => {
        reportCheck = 0;
        // Paused or stopped meanwhile: the next 'playing' checks again
        if (reportWarned || reportSeen || !isPlaying()) return;
        reportWarned = true;
        console.warn('No playback report captured after 30 s of playback: jellyfin-web may report through the SDK now, a restart after standby uses the server session instead');
    }, REPORT_WARN_DELAY);
}

// End of a playback: the next one is checked (and may be warned) again
function resetPlaybackReports(): void {
    clearTimeout(reportCheck);
    reportCheck = 0;
    reportSeen = false;
    reportWarned = false;
}

function onPlaybackEnd(e: Event): void {
    if (!(e.target instanceof HTMLMediaElement)) return;
    eventPlaying.delete(e.target);
    resetPlaybackReports();
}

function onPlaying(e: Event): void {
    const media = e.target;
    if (media instanceof HTMLMediaElement) {
        const src = playingSrc.get(media);
        if (src !== undefined && src !== media.currentSrc) resetPlaybackReports();
        playingSrc.set(media, media.currentSrc);
        eventPlaying.add(media);
    }
    // window.ApiClient is created by jellyfin-web after this script
    trackPlaybackReports();
    checkPlaybackReports();
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// Resolves true when the player (this media, or another of its kind) loads another source
// within the delay: not a theme song, not a reload of the same source
function waitForNewSource(media: HTMLMediaElement, src: string, ms: number): Promise<boolean> {
    return new Promise((resolve) => {
        const done = (loaded: boolean): void => {
            clearTimeout(timer);
            document.removeEventListener('loadstart', onLoad, true);
            resolve(loaded);
        };
        const onLoad = (e: Event): void => {
            const target = e.target;
            if (!(target instanceof HTMLMediaElement)) return;
            if (target !== media && target.localName !== media.localName) return;
            if (target.currentSrc !== src) done(true);
        };
        const timer = setTimeout(() => done(false), ms);
        document.addEventListener('loadstart', onLoad, true);
    });
}

// Back from standby, the network and the jellyfin-web websocket (the server only creates the
// session again then) take a few seconds
const RESTART_ATTEMPTS = 8;
const RESTART_RETRY_DELAY = 2500;
const RESTART_CHECK_DELAY = 8000;

// Streams of the server session, when it still plays this item (or does not say which)
function getSessionState(session: JellyfinSession, itemId: string): PlaybackReport {
    const playing = session.NowPlayingItem?.Id;
    const state = session.PlayState;
    if (!state || (playing && normalizeId(playing) !== normalizeId(itemId))) return {};
    return {
        MediaSourceId: state.MediaSourceId ?? undefined,
        AudioStreamIndex: state.AudioStreamIndex,
        SubtitleStreamIndex: state.SubtitleStreamIndex
    };
}

// Plays the item again from a position, with the same media source and streams, through the
// remote control API of the server (what "Resume" does)
// Resolves false when given up: app hidden again, player gone or playing something else
async function restartServerStream(media: HTMLMediaElement, position: number): Promise<boolean> {
    const src = media.currentSrc;
    const url = new URL(src);
    const itemId = /\/videos\/([^/]+)\/master\.m3u8/i.exec(url.pathname)?.[1];
    if (!itemId) throw new Error('No item in the stream URL');

    // Another server (multi-server): its session is not the one of window.ApiClient
    const server = window.ApiClient?.serverAddress();
    if (server && !media.currentSrc.toLowerCase().startsWith(server.toLowerCase())) {
        throw new Error('The stream is not from the current server');
    }

    const reported = lastReport.ItemId === normalizeId(itemId) ? lastReport : undefined;
    // Live TV: a new tune of the channel, its media source is gone
    // (a NaN duration is only not known yet)
    const live = url.searchParams.has('LiveStreamId') || media.duration === Infinity;

    // Streams: the last report, else the play state of the server session, else the stream URL
    const buildQuery = (state: PlaybackReport): Record<string, string | number> => {
        const query: Record<string, string | number> = { playCommand: 'PlayNow', itemIds: normalizeId(itemId) };

        if (!live) {
            query.startPositionTicks = Math.round(position * 1e7);
            const mediaSourceId = state.MediaSourceId ?? url.searchParams.get('MediaSourceId');
            if (mediaSourceId) query.mediaSourceId = mediaSourceId;
        }

        const audio = state.AudioStreamIndex ?? url.searchParams.get('AudioStreamIndex');
        if (audio !== null && audio !== undefined) query.audioStreamIndex = audio;
        query.subtitleStreamIndex = state.SubtitleStreamIndex ?? url.searchParams.get('SubtitleStreamIndex') ?? -1;
        return query;
    };

    const abandoned = (): boolean => document.hidden || !media.isConnected || media.currentSrc !== src;

    for (let attempt = 1; attempt <= RESTART_ATTEMPTS; attempt++) {
        if (abandoned()) return false;
        try {
            const api = window.ApiClient;
            if (!api) throw new Error('No ApiClient');
            if (!navigator.onLine) throw new Error('Offline');

            const [session] = await api.getSessions({ deviceId: api.deviceId() });
            if (!session) throw new Error('No session for this device yet');

            const query = buildQuery(reported ?? getSessionState(session, itemId));
            console.log(`Restarting the playback at ${Math.round(position)} s (attempt ${attempt})`);
            if (abandoned()) return false;
            const loaded = waitForNewSource(media, src, RESTART_CHECK_DELAY);
            await api.ajax({ type: 'POST', url: api.getUrl(`Sessions/${session.Id}/Playing`, query) });
            // The server accepts the command even when it cannot deliver it to the app yet
            if (await loaded) return true;
            console.warn('The restart command was not delivered');
        } catch (error) {
            console.warn('Cannot restart the playback yet', error);
            await sleep(RESTART_RETRY_DELAY);
        }
    }

    throw new Error('Restart failed');
}

let hiddenAt = 0;
const lastPause = new WeakMap<HTMLMediaElement, number>();
// Medias whose last event was 'playing': one of them paused at the hide was paused so recently
// that its 'pause' event (queued as a task) is not delivered yet, by Tizen just before the hide
const eventPlaying = new WeakSet<HTMLMediaElement>();

function onPause(e: Event): void {
    if (!(e.target instanceof HTMLMediaElement)) return;
    lastPause.set(e.target, Date.now());
    eventPlaying.delete(e.target);
}

function resumeMedia(media: HTMLMediaElement): void {
    if (media.paused) {
        media.play().catch((error: unknown) => console.warn('Cannot resume the playback', error));
    }
}

// Pause the media while the app is in the background (Home, multitasking), resume it after
function onVisibilityChange(): void {
    const now = Date.now();
    const medias = Array.from(document.querySelectorAll<HTMLMediaElement>('video, audio'));

    if (document.hidden) {
        hiddenAt = now;

        for (const media of medias) {
            // Paused just before the hide: its 'pause' event came within the window, or is not
            // delivered yet (an ended media is not paused by Tizen)
            const pausedByTizen = media.paused && !media.ended &&
                (now - (lastPause.get(media) ?? 0) < PLATFORM_PAUSE_WINDOW || eventPlaying.has(media));

            if (!media.paused || pausedByTizen) {
                media.dataset.tizenResume = '1';
                media.dataset.tizenPosition = String(media.currentTime);
                if (!media.paused) media.pause();
            }
        }
        return;
    }

    const longBackground = now - hiddenAt >= getRestartDelay();

    for (const media of medias) {
        if (!media.dataset.tizenResume) continue;
        const position = Number(media.dataset.tizenPosition);
        delete media.dataset.tizenResume;
        delete media.dataset.tizenPosition;

        if (longBackground && position > 0 && SERVER_STREAM.test(media.currentSrc) && readSetting('restartAfterBackground')) {
            // The server stopped the stream: Tizen reloads it from its beginning while the clock
            // keeps the old position, so only a new playback at that position plays the right part
            media.pause();
            restartServerStream(media, position).then((restarted) => {
                if (!restarted) console.log('Restart given up: the playback changed meanwhile');
            }, (error: unknown) => {
                console.warn('Cannot restart the playback', error);
                resumeMedia(media);
            });
            continue;
        }

        if (position > 0 && Math.abs(media.currentTime - position) > RESTART_TOLERANCE) {
            media.currentTime = position;
        }
        resumeMedia(media);
    }
}

function installBackground(): void {
    document.addEventListener('pause', onPause, true);
    document.addEventListener('playing', onPlaying, true);
    document.addEventListener('ended', onPlaybackEnd, true);
    document.addEventListener('emptied', onPlaybackEnd, true);
    document.addEventListener('visibilitychange', onVisibilityChange);
}
