/**
 * Bundles the Tizen adapter into www/tizen.js.
 *
 * The parts in src/ are global scripts (no import/export): tsc checks them as one scope and
 * compiles each to .adapter/. They are concatenated here, in PARTS order, into a single closure:
 * nothing leaks into the page, and it runs once, before jellyfin-web.
 *
 * Load-order rule: every part only declares (functions, consts and lets with simple initialisers,
 * and one install function); src/main.ts, last, gives window.NativeShell to jellyfin-web, then
 * runs each install in its own try/catch. Only files listed in PARTS are read from .adapter/.
 *
 * Usage: tsc -p tsconfig.json && node scripts/adapter.ts (npm run adapter), in the repository root.
 * scripts/build.ts and scripts/deploy.ts compile it themselves with buildAdapter().
 */
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { runMain, UserError } from './errors.ts';

/** Order of the parts: declarations only, main (the startup) last as it uses all the others */
export const PARTS = ['core', 'device', 'display', 'profile', 'links', 'shell', 'keys', 'screensaver', 'background', 'settings', 'main'];

// The repository root
const ROOT = path.resolve(import.meta.dirname, '..');

const USE_STRICT = /^\s*"use strict";\s*/;

/** Concatenates the compiled parts (name → code) into the adapter script */
export function bundle(parts: Map<string, string>): string {
    const names = [...parts.keys()];
    const missing = PARTS.filter((name) => !parts.has(name));
    const unknown = names.filter((name) => !PARTS.includes(name));
    if (missing.length || unknown.length) {
        throw new Error(`Adapter parts do not match PARTS in scripts/adapter.ts: missing [${missing.join(', ')}], unknown [${unknown.join(', ')}]`);
    }

    const body = PARTS.map((name) => `// ---- src/${name}.ts\n${(parts.get(name) ?? '').replace(USE_STRICT, '').trimEnd()}\n`).join('\n');

    return `// Jellyfin Tizen adapter, built from src/ by scripts/adapter.ts
(() => {
'use strict';

// Loaded once: a second copy would handle every key and visibility change twice
if (window.NativeShell) {
    console.warn('Tizen adapter already loaded');
    return;
}

${body}
})();
`;
}

/** Reads the compiled PARTS of a directory, then bundles them: a missing part is a UserError */
export async function bundleCompiled(compiledDir: string): Promise<string> {
    const parts = new Map<string, string>();
    const missing: string[] = [];

    // Only the listed parts: a stale output of a removed part is ignored
    for (const name of PARTS) {
        try {
            parts.set(name, await readFile(path.join(compiledDir, `${name}.js`), 'utf8'));
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            missing.push(name);
        }
    }

    if (missing.length) {
        throw new UserError(`Adapter parts missing in .adapter/ (${missing.join(', ')}): run tsc first (npm run adapter)`);
    }
    return bundle(parts);
}

/** Compiles src/ with the local TypeScript into a fresh .adapter/, then returns the bundled adapter */
export async function buildAdapter(root = ROOT): Promise<string> {
    const compiledDir = path.join(root, '.adapter');
    await rm(compiledDir, { recursive: true, force: true });

    // The tsc of node_modules, run by this Node.js: no npx, no shell
    const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
    const result = spawnSync(process.execPath, [tsc, '-p', path.join(root, 'tsconfig.json')], { cwd: root, stdio: 'inherit' });
    if (result.error) throw new UserError(`Cannot run tsc: ${result.error.message}. Run npm ci first.`);
    if (result.status !== 0) throw new UserError('tsc failed: fix the errors above (src/)');

    return bundleCompiled(compiledDir);
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
    await runMain(async () => {
        // In the current directory: npm runs it from the repository root
        const code = await bundleCompiled(path.resolve('.adapter'));
        // www/ is not in a fresh clone
        await mkdir(path.resolve('www'), { recursive: true });
        await writeFile(path.resolve('www', 'tizen.js'), code);
        console.info(`www/tizen.js: ${PARTS.length} parts`);
    });
}
