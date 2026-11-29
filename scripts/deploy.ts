/**
 * Packages the app and installs it on a TV in developer mode, then launches it.
 *
 * Usage:
 *   TV_IP=192.168.1.50 npm run deploy                     build the adapter, package www/ and install it
 *   TV_IP=192.168.1.50 npm run deploy -- path/to/app.wgt  install an existing WGT (e.g. a CI build)
 *   TV_IP=192.168.1.50 npm run deploy -- --debug [app.wgt]  launch it with the web inspector (Chrome DevTools)
 *
 * Without a WGT, the adapter (src/) is compiled into www/tizen.js first. npm run deploy reads a .env
 * file when there is one (not committed, see .env.example):
 *   TV_IP=192.168.1.50
 *   TIZEN_HOME=C:\tizen-studio
 *
 * Environment:
 *   TV_IP          TV address (Developer mode "Host PC IP" must be this computer)
 *   TIZEN_PROFILE  security profile used to sign (default: the active profile of Certificate Manager)
 *   TIZEN_HOME     Tizen Studio directory, when `tizen` and `sdb` are not in the PATH
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildAdapter } from './adapter.ts';
import { runMain, UserError } from './errors.ts';
import { DEFAULT_STAGE_DIR, STAGE_MARKER, stage } from './stage.ts';

// The repository root: paths do not depend on the current directory
const ROOT = path.resolve(import.meta.dirname, '..');
// The package written by tizen package (the widget name of config.xml)
const WGT_NAME = 'Jellyfin.wgt';

const windows = process.platform === 'win32';
const home = process.env.TIZEN_HOME;
const tizenCli = home ? path.join(home, 'tools', 'ide', 'bin', windows ? 'tizen.bat' : 'tizen') : 'tizen';
const sdb = home ? path.join(home, 'tools', windows ? 'sdb.exe' : 'sdb') : 'sdb';

// Options of tizen and sdb followed by a value
const OPTIONS_WITH_VALUE = new Set(['-s', '-t', '-o', '-n', '-p']);

/** The subcommand of a tizen or sdb command line: its first argument that is not an option (or its value) */
export function subcommand(args: readonly string[]): string {
    for (let i = 0; i < args.length; i++) {
        const arg = args[i] ?? '';
        if (OPTIONS_WITH_VALUE.has(arg)) i++;
        else if (!arg.startsWith('-')) return arg.split(' ')[0] ?? arg;
    }
    return '';
}

/** Whether a tool run failed: exit code, or an error in its output (the Tizen CLI may exit with 0 on errors) */
export function failed(status: number | null, output: string): boolean {
    return status !== 0 || /\b(error|failed)\b/i.test(output);
}

// Runs a tool, its output shown as it comes (password prompts included) and returned
async function run(command: string, args: string[], cwd = ROOT): Promise<string> {
    const name = `${path.basename(command)} ${subcommand(args)}`.trim();
    console.info(`> ${path.basename(command)} ${args.join(' ')}`);

    // .bat files only run through the shell on Windows, which quotes nothing itself
    const shell = windows && !command.endsWith('.exe') && command !== 'sdb';
    const quote = (arg: string): string => (/[\s&|<>^"()]/.test(arg) ? `"${arg.replace(/"/g, '""')}"` : arg);
    const child = shell
        ? spawn([command, ...args].map(quote).join(' '), { cwd, shell: true, stdio: ['inherit', 'pipe', 'inherit'] })
        : spawn(command, args, { cwd, stdio: ['inherit', 'pipe', 'inherit'] });

    let output = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
        output += chunk;
        process.stdout.write(chunk);
    });

    const status = await new Promise<number | null>((resolve, reject) => {
        child.on('error', (error) => reject(new UserError(`Cannot run ${command}: ${error.message}. Is it installed? Set TIZEN_HOME to the Tizen Studio directory.`)));
        child.on('close', resolve);
    });

    if (failed(status, output)) {
        throw new UserError(`${name} failed${status ? ` (exit code ${status})` : ''}: see its output above`);
    }
    return output;
}

/** Builds the adapter, stages the app and packages it: returns the WGT path */
async function packageApp(): Promise<string> {
    // The adapter of src/ as it is now: www/ (npm run build) holds the jellyfin-web part
    await writeFile(path.join(ROOT, 'www', 'tizen.js'), await buildAdapter(ROOT)).catch((error: NodeJS.ErrnoException) => {
        throw error.code === 'ENOENT' ? new UserError('www/ is not built: run npm run build first') : error;
    });

    // tizen build-web is broken in Tizen Studio 6.x: stage the files as it did
    const staged = await stage(path.join(ROOT, DEFAULT_STAGE_DIR), ROOT);
    // Not part of the app
    await rm(path.join(staged, STAGE_MARKER), { force: true });

    // A WGT left by an earlier run would hide a failed packaging
    const wgt = path.join(ROOT, WGT_NAME);
    await rm(wgt, { force: true });
    const profile = process.env.TIZEN_PROFILE ? ['-s', process.env.TIZEN_PROFILE] : [];
    // Absolute output: Tizen Studio 6.x resolves a relative one from its own directory
    await run(tizenCli, ['package', '-t', 'wgt', ...profile, '-o', ROOT, '--', staged]);
    if (!existsSync(wgt)) throw new UserError(`tizen package produced no ${wgt}`);
    return wgt;
}

async function main(): Promise<void> {
    const ip = process.env.TV_IP;
    if (!ip) throw new UserError('Set TV_IP to the TV address, e.g. TV_IP=192.168.1.50 npm run deploy');

    const appId = /<tizen:application\s[^>]*\bid="([^"]+)"/.exec(await readFile(path.join(ROOT, 'config.xml'), 'utf8'))?.[1];
    if (!appId) throw new UserError('No <tizen:application id="..."> in config.xml');

    const args = process.argv.slice(2);
    const debug = args.includes('--debug');
    const wgtArg = args.find((arg) => !arg.startsWith('--'));
    // A given WGT is relative to the directory the command was typed in (npm runs from the root)
    const wgt = wgtArg ? path.resolve(process.env.INIT_CWD || process.cwd(), wgtArg) : await packageApp();
    if (!existsSync(wgt)) throw new UserError(`${wgt} not found`);

    const serial = ip.includes(':') ? ip : `${ip}:26101`;
    await run(sdb, ['connect', serial]);
    await run(tizenCli, ['install', '-n', path.basename(wgt), '-s', serial, '--', path.dirname(wgt)]);

    if (!debug) {
        await run(tizenCli, ['run', '-p', appId, '-s', serial]);
        console.info(`${appId} installed and launched on ${serial}`);
        return;
    }

    // One shell argument: "sdb shell 0 debug <app>" without quotes is closed by the TV
    const output = await run(sdb, ['-s', serial, 'shell', `0 debug ${appId}`]);
    const port = /port:\s*(\d+)/.exec(output)?.[1];
    if (!port) throw new UserError('No debug port in the sdb output');

    await run(sdb, ['-s', serial, 'forward', `tcp:${port}`, `tcp:${port}`]);

    // The inspector needs a moment to listen
    let pages: { devtoolsFrontendUrl?: string }[] = [];
    for (let attempt = 0; attempt < 10 && !pages.length; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        pages = await fetch(`http://127.0.0.1:${port}/json`).then((response) => response.json() as Promise<typeof pages>).catch(() => []);
    }

    const frontend = pages[0]?.devtoolsFrontendUrl;
    console.info(`${appId} launched in debug mode on ${serial}`);
    console.info(frontend ? `Inspector: http://127.0.0.1:${port}${frontend}` : `Inspector: http://127.0.0.1:${port}/json`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
    await runMain(main, 'Deploy failed: ');
}
