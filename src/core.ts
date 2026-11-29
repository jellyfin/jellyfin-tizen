// Shared by the other parts: debug logs, Tizen version, product info

// Parts only declare: the startup runs in src/main.ts, one install function per part

// localStorage can throw (storage disabled or full): a failed read is "not set", a failed write is lost
function readStorage(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch (error) {
        console.warn(`Cannot read ${key}`, error);
        return null;
    }
}

function writeStorage(key: string, value: string): void {
    try {
        localStorage.setItem(key, value);
    } catch (error) {
        console.warn(`Cannot write ${key}`, error);
    }
}

// Verbose logs of the NativeShell calls: the Tizen settings (src/settings.ts), or
// localStorage.setItem('tizenDebug', 'true') and restart
let DEBUG = false;

function debugLog(...args: unknown[]): void {
    if (DEBUG) console.log(...args);
}

function installCore(): void {
    console.log('Tizen adapter');
    DEBUG = readSetting('debug');
}

// Tizen platform version, from the user agent ("... Tizen 10.0) ...")
const TIZEN_VERSION = parseFloat(/Tizen (\d+(?:\.\d+)?)/.exec(navigator.userAgent)?.[1] ?? '0');

type ProfileBuilder = (options: ProfileOptions) => DeviceProfile;

type ProductInfo = NonNullable<NonNullable<typeof webapis>['productinfo']>;

function getProductInfo<T>(read: (productinfo: ProductInfo) => T | undefined): T | undefined {
    try {
        const productinfo = typeof webapis !== 'undefined' ? webapis?.productinfo : undefined;
        return productinfo ? read(productinfo) : undefined;
    } catch (error) {
        console.warn('productinfo is not available', error);
        return undefined;
    }
}
