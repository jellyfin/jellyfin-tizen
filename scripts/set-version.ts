/**
 * Sets the app version in package.json, package-lock.json and config.xml.
 *
 * Usage: node scripts/set-version.ts <major.minor.patch>   (npm run version:set -- <version>)
 *
 * The version follows Jellyfin: major.minor is the Jellyfin Web version
 * (v12.4 -> 12.4) and patch counts the builds of this app for that version.
 * The three files are read and checked before any is written.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { runMain, UserError } from './errors.ts';

// The repository root: the files are found wherever the script runs from
const ROOT = path.resolve(import.meta.dirname, '..');

/** Tizen accepts x.y.z with x, y <= 255 and z <= 65535 */
export function isValidVersion(version: string): boolean {
    const [major = NaN, minor = NaN, patch = NaN] = version.split('.').map(Number);
    return /^\d+\.\d+\.\d+$/.test(version) && major <= 255 && minor <= 255 && patch <= 65535;
}

/** Returns config.xml with the widget version replaced, or null without a widget version */
export function setConfigVersion(config: string, version: string): string | null {
    const pattern = /(<widget\s[^>]*?\bversion=")[^"]*(")/;
    return pattern.test(config) ? config.replace(pattern, `$1${version}$2`) : null;
}

// Parses a JSON file of the repository: a UserError when it is not valid
function parseJson(text: string, name: string): Record<string, any> {
    try {
        const json: unknown = JSON.parse(text);
        if (json && typeof json === 'object' && !Array.isArray(json)) return json as Record<string, any>;
    } catch (error) {
        throw new UserError(`${name} is not valid JSON: ${(error as Error).message}`);
    }
    throw new UserError(`${name} is not a JSON object`);
}

/** Sets the version in the three files of root: all are read and checked first, then written */
export async function setVersion(version: string, root = ROOT): Promise<void> {
    if (!isValidVersion(version)) {
        throw new UserError(`Invalid version "${version}": expected x.y.z (x, y <= 255, z <= 65535)`);
    }
    const file = (name: string): string => path.join(root, name);
    const [configText, pkgText, lockText] = await Promise.all(
        ['config.xml', 'package.json', 'package-lock.json'].map((name) => readFile(file(name), 'utf8'))
    );

    const config = setConfigVersion(configText ?? '', version);
    if (config === null) throw new UserError('No <widget version="..."> found in config.xml');
    const pkg = parseJson(pkgText ?? '', 'package.json');
    const lock = parseJson(lockText ?? '', 'package-lock.json');

    pkg.version = version;
    lock.version = version;
    if (lock.packages?.['']) lock.packages[''].version = version;

    await writeFile(file('package.json'), JSON.stringify(pkg, null, 2) + '\n');
    await writeFile(file('package-lock.json'), JSON.stringify(lock, null, 2) + '\n');
    await writeFile(file('config.xml'), config);
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
    await runMain(async () => {
        const version = process.argv[2] ?? '';
        await setVersion(version);
        console.info(`Version set to ${version}`);
    });
}
