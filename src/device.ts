// Device identity

const DEVICE_ID_KEY = '_deviceId2'; // same key as jellyfin-web

// The TV model (QE75QN90F...), undefined when the product info cannot tell
function getModel(): string | undefined {
    return getProductInfo((productinfo) => productinfo.getRealModel?.() || productinfo.getModel?.()) || undefined;
}

function getDeviceName(): string {
    const model = getModel();
    return model ? `Samsung ${model}` : 'Samsung Smart TV';
}

function randomId(): string {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Not reversible: the hardware DUID never leaves the TV, but a reinstall stays the same device
async function hashDuid(duid: string): Promise<string> {
    const data = new TextEncoder().encode(`jellyfin-tizen|${duid}`);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Kept once generated, so that existing server sessions stay the same device
async function getDeviceId(): Promise<string> {
    const duid = getProductInfo((productinfo) => productinfo.getDuid?.());
    let deviceId = readStorage(DEVICE_ID_KEY);

    // Ids created by 4d43276 were the base64 DUID: replace them by the hash
    if (deviceId && duid && deviceId === btoa(`tizen|${duid}`).replace(/=/g, '1')) {
        deviceId = null;
    }

    if (!deviceId) {
        try {
            deviceId = duid && crypto.subtle ? await hashDuid(duid) : randomId();
        } catch (error) {
            console.warn('Cannot hash the DUID', error);
            deviceId = randomId();
        }
        writeStorage(DEVICE_ID_KEY, deviceId);
    }

    return deviceId;
}

// Version of config.xml; a placeholder if Tizen cannot tell, rather than no NativeShell at all
function getAppVersion(): string {
    try {
        return tizen.application.getCurrentApplication().appInfo.version;
    } catch (error) {
        console.warn('Cannot read the app version', error);
        return '0.0.0';
    }
}

// Filled by installAppInfo() at startup
const AppInfo: AppInfo = {
    deviceId: '',
    deviceName: 'Samsung Smart TV',
    appName: 'Jellyfin for Tizen',
    appVersion: '0.0.0'
};

function installAppInfo(): void {
    AppInfo.deviceId = readStorage(DEVICE_ID_KEY) ?? '';
    AppInfo.deviceName = getDeviceName();
    AppInfo.appVersion = getAppVersion();
}

// List of supported features (values of jellyfin-web AppFeature)
const SupportedFeatures: AppFeature[] = [
    'exit',
    'exitmenu',
    'externallinks',
    'htmlaudioautoplay',
    'htmlvideoautoplay',
    'physicalvolumecontrol',
    'displaylanguage',
    'screensaver',
    'multiserver',
    'subtitleappearancesettings',
    'subtitleburnsettings'
];
