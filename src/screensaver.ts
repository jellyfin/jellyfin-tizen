// Screen saver

// TV screen saver state as last confirmed by the TV (true = may start)
let screenSaverEnabled = true;
let screenSaverPending = false;
let screenSaverTimer = 0;
let screenSaverRetry = 0;
let screenSaverRetryDelay = 5000;
// A call the TV never answers is given up after this, and retried
const SCREEN_SAVER_CALL_TIMEOUT = 10000;

// A failed call is retried, otherwise the screen saver could start during playback: less and
// less often while it keeps failing
function retryScreenSaver(): void {
    if (screenSaverRetry) return;
    screenSaverRetry = setTimeout(() => {
        screenSaverRetry = 0;
        refreshScreenSaver();
    }, screenSaverRetryDelay);
    screenSaverRetryDelay = Math.min(screenSaverRetryDelay * 2, 60000);
}

function isPlaying(): boolean {
    return Array.from(document.querySelectorAll<HTMLMediaElement>('video, audio'))
        .some((media) => media.isConnected && !media.paused && !media.ended);
}

function setScreenSaver(enabled: boolean): void {
    const appcommon = typeof webapis !== 'undefined' ? webapis?.appcommon : undefined;
    if (!appcommon || screenSaverPending) return;

    const state = enabled
        ? appcommon.AppCommonScreenSaverState.SCREEN_SAVER_ON
        : appcommon.AppCommonScreenSaverState.SCREEN_SAVER_OFF;

    screenSaverPending = true;

    // Only the first of the answers and the guard counts: a late answer is ignored
    let settled = false;
    const settle = (): boolean => {
        if (settled) return false;
        settled = true;
        clearTimeout(guard);
        screenSaverPending = false;
        return true;
    };
    const fail = (message: string, error?: unknown): void => {
        if (!settle()) return;
        console.warn(message, error);
        retryScreenSaver();
    };
    const guard = setTimeout(() => fail('setScreenSaver did not answer'), SCREEN_SAVER_CALL_TIMEOUT);

    try {
        appcommon.setScreenSaver(state, () => {
            if (!settle()) return;
            screenSaverEnabled = enabled;
            screenSaverRetryDelay = 5000;
            refreshScreenSaver();
        }, (error) => fail('setScreenSaver failed', error));
    } catch (error) {
        fail('setScreenSaver failed', error);
    }
}

// Media events are lost when the player removes its element (Stop): while the screen saver
// is off, check again periodically
function refreshScreenSaver(): void {
    // Not blocked (Tizen settings): the screen saver of the TV is left alone, only one the adapter
    // turned off is turned on again
    const blocking = readSetting('blockScreenSaver');
    const enabled = !blocking || !isPlaying();

    if (!blocking && screenSaverEnabled) {
        clearTimeout(screenSaverRetry);
        screenSaverRetry = 0;
        screenSaverRetryDelay = 5000;
    }

    if (enabled !== screenSaverEnabled) {
        setScreenSaver(enabled);
    }

    if (!screenSaverEnabled && !screenSaverTimer) {
        screenSaverTimer = setInterval(refreshScreenSaver, 5000);
    } else if (screenSaverEnabled && screenSaverTimer) {
        clearInterval(screenSaverTimer);
        screenSaverTimer = 0;
    }
}

function installScreensaver(): void {
    for (const event of ['playing', 'pause', 'ended', 'emptied', 'error']) {
        document.addEventListener(event, (e) => {
            if (e.target instanceof HTMLMediaElement) refreshScreenSaver();
        }, true);
    }
}
