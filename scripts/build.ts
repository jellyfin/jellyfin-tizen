/**
 * Builds the www/ directory from a jellyfin-web dist:
 *  - copies the jellyfin-web assets, without the files the TV never loads,
 *  - injects the Tizen specific tags into index.html.
 *
 * The adapter (src/) is compiled first (scripts/adapter.ts) and written as www/tizen.js.
 *
 * The app is built in www.tmp/ first, adapter included, and replaces www/ only when the build
 * succeeds: a failed build leaves the previous www/ untouched.
 *
 * Environment (npm run build reads a .env file when there is one, see .env.example):
 *   JELLYFIN_WEB_DIR                  jellyfin-web dist, relative to the repository root (default: ../jellyfin-web/dist)
 *   JELLYFIN_WEB_SKIP_VERSION_CHECK   1 to build a dist whose version differs from .jellyfin-web-version
 *
 * Runs directly with Node.js (native TypeScript type stripping).
 */
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseHTML } from 'linkedom';
import { buildAdapter } from './adapter.ts';
import { runMain, UserError } from './errors.ts';

export { UserError };

// The repository root: the build does not depend on the current directory
const ROOT = path.resolve(import.meta.dirname, '..');

// The server URL is only known at runtime: images, streams and API calls stay open (default-src).
// Scripts come from the app (file:), the server and its plugins (http: https:) or blob: workers,
// never from data: URLs. blob: is also needed by the comics reader and the log download.
export const CSP = "default-src * 'self' 'unsafe-inline' 'unsafe-eval' data: blob: file: ws: wss:; "
    + "script-src 'self' 'unsafe-inline' 'unsafe-eval' file: blob: http: https:; "
    + "object-src 'none'; base-uri 'self'; form-action 'self' http: https:;";

// Files of the jellyfin-web dist that the TV (Chromium 94+) never loads, relative to the dist
const UNUSED_ASSETS = [
    // Subtitle renderer for browsers without WebAssembly
    /^libraries\/subtitles-octopus-worker-legacy\./,
    // Icon font fallbacks: the CSS lists woff2 first
    /^MaterialIcons-Regular\.[^/]*\.(eot|ttf|woff)$/,
    // Service workers are not used in the app (appMode)
    /^serviceworker\.js$/
];

/** Whether a dist file (path relative to the dist, any separator) is left out of the app */
export function isUnusedAsset(relativePath: string): boolean {
    const file = relativePath.split(path.sep).join('/');
    return file === 'index.html' || UNUSED_ASSETS.some((pattern) => pattern.test(file));
}

// jellyfin-web 12.4 runs the libbitsub (PGS subtitles) worker glue through babel, which adds bare
// core-js imports that a worker cannot resolve: the worker fails and a slower renderer is used.
// Chromium 94+ has these features natively.
const BARE_CORE_JS_IMPORT = /import\s*"core-js\/[^"]+";/g;
const WORKER_GLUE = /^libbitsub\..+\.js$/;

/** Removes the bare core-js imports of a script, returns the new code and their count */
export function stripBareCoreJsImports(code: string): { code: string; count: number } {
    let count = 0;
    const stripped = code.replace(BARE_CORE_JS_IMPORT, () => {
        count++;
        return '';
    });
    return { code: stripped, count };
}

async function fixWorkerGlue(outDir: string): Promise<void> {
    const glues = (await readdir(outDir)).filter((file) => WORKER_GLUE.test(file));
    // Fail rather than ship the slow PGS renderer silently
    if (!glues.length) {
        throw new UserError('No libbitsub worker glue (libbitsub.*.js) in the jellyfin-web dist: check WORKER_GLUE in scripts/build.ts');
    }

    for (const name of glues) {
        const file = path.join(outDir, name);
        const { code, count } = stripBareCoreJsImports(await readFile(file, 'utf8'));
        if (count) {
            await writeFile(file, code);
            console.info(`${name}: removed ${count} bare core-js imports`);
        } else {
            console.info(`${name}: no bare core-js import`);
        }
    }
}

/** Adds the Tizen tags to the jellyfin-web index.html */
export function transformIndex(html: string): string {
    const { document } = parseHTML(html);

    // An index.html of a built app (www/, WGT) would get the Tizen scripts twice
    if (document.querySelector('meta[http-equiv="Content-Security-Policy"]') || document.querySelector('script[src="tizen.js"]')) {
        throw new UserError('index.html already has the Tizen tags: JELLYFIN_WEB_DIR must be a jellyfin-web dist, not a built app');
    }

    // inject CSP meta tag
    const meta = document.createElement('meta');
    meta.setAttribute('http-equiv', 'Content-Security-Policy');
    meta.setAttribute('content', CSP);
    // as early as possible, so that it applies to every script of the page
    const charset = document.head.querySelector('meta[charset]');
    if (charset) {
        charset.after(meta);
    } else {
        document.head.prepend(meta);
    }

    // Service workers are not registered in the app (appMode): drop the script injected by webpack
    document.querySelector('script[src^="serviceworker"]')?.remove();

    // The main bundle injected by webpack: the Tizen scripts go right before it
    const apploader = document.querySelector('script[src^=main]');
    if (!apploader?.parentNode) {
        throw new UserError('No main bundle script in the jellyfin-web index.html: did jellyfin-web change its build?');
    }
    apploader.setAttribute('defer', '');

    const injectTarget = apploader.parentNode;

    // inject webapis.js
    const webapis = document.createElement('script');
    webapis.setAttribute('src', '$WEBAPIS/webapis/webapis.js');
    injectTarget.insertBefore(webapis, apploader);

    // inject appMode script
    const appMode = document.createElement('script');
    appMode.textContent = "window.appMode='cordova';";
    injectTarget.insertBefore(appMode, apploader);

    // inject tizen.js (the adapter built from src/)
    const tizen = document.createElement('script');
    tizen.setAttribute('src', 'tizen.js');
    tizen.setAttribute('defer', '');
    injectTarget.insertBefore(tizen, apploader);

    return document.toString();
}

// The jellyfin-web version is in its main bundle: the app version string, e.g.
//   console.info("[".concat("jellyfin-web","]\nversion: ").concat("12.4.0", ...
//   window.NativeShell.AppHost.getDeviceProfile(profileBuilder,"12.4.0")
const WEB_VERSION_PATTERNS = [
    // no \b: the source has "]\nversion", where "n" (of the escaped \n) and "v" are both word characters
    /version: "\)\.concat\("(\d+\.\d+\.\d+[^"]*)"/,
    /getDeviceProfile\([^,()]+,\s*"(\d+\.\d+\.\d+[^"]*)"\)/
];

/** The jellyfin-web version built into a main bundle, or null when not found */
export function findWebVersion(code: string): string | null {
    for (const pattern of WEB_VERSION_PATTERNS) {
        const version = pattern.exec(code)?.[1];
        if (version) return version;
    }
    return null;
}

/** major.minor of a version or tag (v12.4, 12.4.0 -> 12.4), or null */
export function majorMinor(version: string): string | null {
    return /^v?(\d+\.\d+)(?:\.|$)/.exec(version.trim())?.[1] ?? null;
}

/** Throws when the dist version (main bundle code) is not the expected major.minor (.jellyfin-web-version) */
export function checkWebVersion(bundle: string, expected: string): string {
    const version = findWebVersion(bundle);
    if (!version) {
        throw new UserError('No jellyfin-web version in the main bundle: check WEB_VERSION_PATTERNS in scripts/build.ts'
            + ' (JELLYFIN_WEB_SKIP_VERSION_CHECK=1 to build anyway)');
    }
    if (majorMinor(version) !== majorMinor(expected)) {
        throw new UserError(`jellyfin-web dist is ${version}, .jellyfin-web-version is ${expected.trim()}: `
            + 'build the matching jellyfin-web or set JELLYFIN_WEB_SKIP_VERSION_CHECK=1');
    }
    return version;
}

/** The main bundle file name of an index.html (main.jellyfin.bundle.js) */
function mainBundle(html: string): string {
    const src = parseHTML(html).document.querySelector('script[src^=main]')?.getAttribute('src');
    if (!src) {
        throw new UserError('No main bundle script in the jellyfin-web index.html: did jellyfin-web change its build?');
    }
    return src.split(/[?#]/)[0] ?? src;
}

/** The jellyfin-web build settings (jellyfin-web.build.json), applied when building jellyfin-web */
export interface BuildSettings {
    browserslist: string;
    useSystemFonts: boolean;
}

/** Parses and checks jellyfin-web.build.json */
export function parseBuildSettings(text: string): BuildSettings {
    let settings: unknown;
    try {
        settings = JSON.parse(text);
    } catch (error) {
        throw new UserError(`jellyfin-web.build.json is not valid JSON: ${(error as Error).message}`);
    }
    const { browserslist, useSystemFonts } = (settings ?? {}) as Partial<Record<keyof BuildSettings, unknown>>;
    if (typeof browserslist !== 'string' || !browserslist.trim()) {
        throw new UserError('jellyfin-web.build.json: "browserslist" must be a non-empty string');
    }
    if (typeof useSystemFonts !== 'boolean') {
        throw new UserError('jellyfin-web.build.json: "useSystemFonts" must be true or false');
    }
    return { browserslist, useSystemFonts };
}

/** The file system operations of replaceDir(), replaced in the tests */
export interface SwapOps {
    rename(from: string, to: string): Promise<void>;
    rm(target: string, options: { recursive: true; force: true; maxRetries?: number; retryDelay?: number }): Promise<void>;
}

const LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES']);

// A file of outDir open in another program (Windows): an explorer window, an editor, a server
function lockedError(error: unknown, outDir: string): unknown {
    const code = (error as NodeJS.ErrnoException).code;
    if (!code || !LOCKED.has(code)) return error;
    const name = path.basename(outDir);
    return new UserError(`Cannot replace ${name}/: close what uses ${name}/ (${code}: ${(error as Error).message})`);
}

/**
 * Replaces outDir with newDir. outDir is renamed to outDir.old first (a rename fails as a whole
 * when a file is locked, where a delete stops halfway), then newDir takes its place and the old
 * one is deleted. When newDir cannot be moved, the old outDir is put back.
 */
export async function replaceDir(newDir: string, outDir: string, ops: SwapOps = { rename, rm }): Promise<void> {
    const oldDir = `${outDir}.old`;
    const removeAll = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 } as const;

    try {
        // Left by an earlier build whose cleanup failed
        await ops.rm(oldDir, removeAll);
    } catch (error) {
        throw lockedError(error, oldDir);
    }

    let moved = false;
    try {
        await ops.rename(outDir, oldDir);
        moved = true;
    } catch (error) {
        // No outDir yet (a fresh clone)
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw lockedError(error, outDir);
    }

    try {
        await ops.rename(newDir, outDir);
    } catch (error) {
        if (moved) {
            try {
                await ops.rename(oldDir, outDir);
            } catch {
                throw new UserError(`Cannot replace ${outDir}: the previous app is in ${oldDir}, rename it back (${(error as Error).message})`);
            }
        }
        throw lockedError(error, outDir);
    }

    if (moved) {
        try {
            await ops.rm(oldDir, removeAll);
        } catch (error) {
            // The new app is in place: the next build deletes it
            console.warn(`Could not delete ${oldDir}: ${(error as Error).message}`);
        }
    }
}

export interface BuildOptions {
    /** Expected jellyfin-web version or tag (.jellyfin-web-version); no check when missing */
    expectedVersion?: string;
    /** The adapter script, written as tizen.js before the output is replaced */
    adapter?: string;
    /** File system operations of the final swap (tests) */
    swapOps?: SwapOps;
}

/**
 * Builds the app of the dist webDir into outDir. The files are written to outDir.tmp first:
 * outDir is replaced only when everything succeeded, and left as it was otherwise.
 */
export async function build(webDir: string, outDir: string, options: BuildOptions = {}): Promise<void> {
    const indexFile = path.join(webDir, 'index.html');
    if (!existsSync(indexFile)) {
        throw new UserError(`No index.html found in ${webDir}. Build jellyfin-web first or set JELLYFIN_WEB_DIR.`);
    }
    const html = await readFile(indexFile, 'utf8');
    // Checked before writing anything
    const index = transformIndex(html);

    if (options.expectedVersion !== undefined) {
        const bundle = path.join(webDir, mainBundle(html));
        if (!existsSync(bundle)) throw new UserError(`${bundle} not found: the jellyfin-web dist is incomplete`);
        const version = checkWebVersion(await readFile(bundle, 'utf8'), options.expectedVersion);
        console.info(`jellyfin-web ${version}`);
    }

    const tmpDir = `${outDir}.tmp`;
    try {
        await rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch (error) {
        throw lockedError(error, tmpDir);
    }
    try {
        await mkdir(tmpDir, { recursive: true });
        await cp(webDir, tmpDir, {
            recursive: true,
            filter: (src) => src === webDir || !isUnusedAsset(path.relative(webDir, src))
        });
        await writeFile(path.join(tmpDir, 'index.html'), index);
        await fixWorkerGlue(tmpDir);
        if (options.adapter !== undefined) await writeFile(path.join(tmpDir, 'tizen.js'), options.adapter);

        await replaceDir(tmpDir, outDir, options.swapOps);
    } catch (error) {
        await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
        throw error;
    }
}

/** Total size and file count of a directory */
export async function directorySize(dir: string): Promise<{ bytes: number; files: number }> {
    const entries = await readdir(dir, { recursive: true, withFileTypes: true });
    const sizes = await Promise.all(entries.filter((entry) => entry.isFile())
        .map((entry) => stat(path.join(entry.parentPath, entry.name)).then((stats) => stats.size)));
    return { bytes: sizes.reduce((total, size) => total + size, 0), files: sizes.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
    await runMain(async () => {
        // Relative paths (the default, .env) are from the repository root
        const webDir = path.resolve(ROOT, process.env.JELLYFIN_WEB_DIR || '../jellyfin-web/dist');
        const outDir = path.join(ROOT, 'www');
        const skipVersionCheck = process.env.JELLYFIN_WEB_SKIP_VERSION_CHECK === '1';
        const start = performance.now();

        console.info('Using jellyfin-web from', webDir);
        // The settings jellyfin-web must be built with (applied when building it, see the CI)
        const settings = parseBuildSettings(await readFile(path.join(ROOT, 'jellyfin-web.build.json'), 'utf8'));
        console.info(`Expected jellyfin-web build: BROWSERSLIST="${settings.browserslist}" USE_SYSTEM_FONTS=${settings.useSystemFonts ? 1 : 0}`);
        if (skipVersionCheck) console.warn('JELLYFIN_WEB_SKIP_VERSION_CHECK=1: the jellyfin-web version is not checked');

        // First: a type error leaves www/ as it was
        const adapter = await buildAdapter(ROOT);

        await build(webDir, outDir, {
            expectedVersion: skipVersionCheck ? undefined : await readFile(path.join(ROOT, '.jellyfin-web-version'), 'utf8'),
            adapter
        });
        // Watch it across jellyfin-web updates: the app is installed on the TV storage
        const { bytes, files } = await directorySize(outDir);
        console.info(`www/ built in ${Math.round(performance.now() - start)} ms: ${files} files, ${(bytes / 1048576).toFixed(1)} MiB`);
    }, 'Build failed: ');
}
