/**
 * Stages the files packaged in the WGT into a fresh directory, as `tizen build-web` did
 * (broken in Tizen Studio 6.x): `tizen package -t wgt -- <outDir>` then signs and zips it.
 *
 * Usage: node scripts/stage.ts <outDir>   (npm run stage -- <outDir>)
 *
 * A relative outDir is from the directory the command was typed in: npm runs scripts from the
 * repository root but gives that directory as INIT_CWD.
 *
 * The staging directory is deleted first, so it is checked: inside the repository only .buildResult
 * is allowed; elsewhere, an existing non-empty directory must hold the marker file (STAGE_MARKER)
 * that an earlier stage() wrote.
 *
 * Used by scripts/deploy.ts and the CI build (.github/workflows/build.yml).
 */
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { runMain, UserError } from './errors.ts';

/** The files of the WGT, relative to the repository root */
export const STAGED_FILES = ['config.xml', 'icon.png', 'index.html', 'www'];

/** The file written in a staging directory: only a directory holding it is replaced */
export const STAGE_MARKER = '.staged';

/** The default staging directory, in the repository (Tizen Studio's) */
export const DEFAULT_STAGE_DIR = '.buildResult';

// The repository root: the files are found wherever the script runs from
const ROOT = path.resolve(import.meta.dirname, '..');

/** The absolute staging directory: relative to INIT_CWD (set by npm) or the current directory */
export function resolveStageDir(outDir: string, env: Record<string, string | undefined> = process.env, cwd = process.cwd()): string {
    return path.resolve(env.INIT_CWD || cwd, outDir);
}

// Whether dir is parent or inside it (another drive gives an absolute relative path: outside)
function inside(dir: string, parent: string): boolean {
    const relative = path.relative(parent, dir);
    return !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** Throws a UserError when the absolute target cannot be deleted and staged into */
async function checkTarget(target: string, root: string): Promise<void> {
    if (inside(root, target)) {
        throw new UserError(`Cannot stage into ${target}: it is or holds the repository`);
    }
    if (inside(target, root)) {
        if (path.relative(root, target) !== DEFAULT_STAGE_DIR) { // path.relative ignores case on Windows
            throw new UserError(`Cannot stage into ${target}: inside the repository, only ${DEFAULT_STAGE_DIR} is a staging directory`);
        }
        return;
    }

    const stats = await stat(target).catch(() => null);
    if (!stats) return;
    if (!stats.isDirectory()) throw new UserError(`Cannot stage into ${target}: it is a file`);
    const entries = await readdir(target);
    if (entries.length && !entries.includes(STAGE_MARKER)) {
        throw new UserError(`Cannot stage into ${target}: not empty and not a staging directory (no ${STAGE_MARKER} file)`);
    }
}

/** Copies the WGT files into outDir (absolute, or relative to the current directory), replacing it */
export async function stage(outDir: string, root = ROOT): Promise<string> {
    const target = path.resolve(outDir);
    await checkTarget(target, root);
    if (!existsSync(path.join(root, 'www', 'index.html')) || !existsSync(path.join(root, 'www', 'tizen.js'))) {
        throw new UserError('www/ is not built: run npm run build (JELLYFIN_WEB_DIR=../jellyfin-web/dist by default)');
    }

    await rm(target, { recursive: true, force: true });
    await mkdir(target, { recursive: true });
    await writeFile(path.join(target, STAGE_MARKER), 'Staged by jellyfin-tizen scripts/stage.ts: deleted by the next staging\n');
    for (const file of STAGED_FILES) {
        await cp(path.join(root, file), path.join(target, file), { recursive: true });
    }
    return target;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
    const outDir = process.argv[2];
    if (!outDir) {
        console.error('Usage: node scripts/stage.ts <outDir>');
        process.exit(1);
    }
    await runMain(async () => {
        console.info(`Staged ${STAGED_FILES.join(', ')} in ${await stage(resolveStageDir(outDir))}`);
    });
}
