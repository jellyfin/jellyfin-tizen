// External links

function openUrl(url: string): void {
    // Ignored in the Tizen settings: a link still never navigates the app window (onLinkClick)
    if (readChoice('externalLinks') === 'ignore') {
        debugLog('openUrl: ignored by the Tizen settings', getUrlHost(url));
        return;
    }

    let parsed: URL;

    try {
        parsed = new URL(url, location.href);
    } catch {
        console.warn('openUrl: invalid URL');
        return;
    }

    // Only web pages: file:, tizen:, data: or app schemes may come from server metadata
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        console.warn('openUrl: scheme refused', parsed.protocol);
        return;
    }

    try {
        const appControl = new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/view', parsed.href);
        tizen.application.launchAppControl(appControl, null, undefined, (error) => {
            console.error('openUrl failed', error);
        });
    } catch (error) {
        console.error('openUrl failed', error);
    }
}

// Host of a URL for the logs, '' when it is not valid (URL.canParse is Chromium 120+)
function getUrlHost(url: string): string {
    try {
        return new URL(url).host;
    } catch {
        return '';
    }
}

// Links that jellyfin-web does not handle itself (e.g. in an overview) must open in the
// browser instead of navigating the app window away
function onLinkClick(e: MouseEvent): void {
    if (e.defaultPrevented) return;

    const anchor = (e.target as Element | null)?.closest?.('a[href]');
    if (!(anchor instanceof HTMLAnchorElement)) return;

    let url: URL;
    try {
        url = new URL(anchor.href, location.href);
    } catch {
        return;
    }
    if (url.origin !== location.origin && /^https?:$/.test(url.protocol)) {
        e.preventDefault();
        openUrl(url.href);
    }
}

function installLinks(): void {
    window.addEventListener('click', onLinkClick);
}
