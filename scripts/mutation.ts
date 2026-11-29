/**
 * Mutation testing of the adapter tests: npm run test:mutation.
 *
 * Each mutant of test/fixtures/mutants.ts is a targeted change of the built adapter (www/tizen.js,
 * npm run adapter first). The runner writes each mutated copy to a temporary directory and runs the
 * adapter tests on it (node --test test/adapter, TIZEN_ADAPTER=<copy>): a mutant must make them
 * fail. It fails itself, listing them, when mutants survive, or when a needle is no longer found.
 *
 * Not part of npm test: it runs the adapter tests once per mutant (about a minute in all). Run it
 * after a change of src/ or of the adapter tests, and add a mutant with every behaviour that a
 * plausible slip would break silently.
 *
 * Usage: node scripts/mutation.ts [filter] (only the mutants whose part or reason has filter)
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MUTANTS, type Mutant } from '../test/fixtures/mutants.ts';
import { runMain, UserError } from './errors.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
// A mutant that makes the tests hang (an endless loop) is detected too, and one that makes them eat
// memory (an endless insertion) fails on a small heap instead of exhausting the CI runner
const RUN_TIMEOUT = 60_000;
const HEAP_MB = 512;
// One test of a mutant that waits forever fails alone
const TEST_TIMEOUT = 20_000;

/** The adapter with one mutant applied: its needle must be in its part exactly once */
export function applyMutant(adapter: string, mutant: Mutant): string {
    const marker = `// ---- src/${mutant.part}.ts\n`;
    const start = adapter.indexOf(marker);
    if (start < 0) throw new UserError(`Mutant "${mutant.why}": no part src/${mutant.part}.ts in the adapter`);
    const next = adapter.indexOf('// ---- src/', start + marker.length);
    const end = next < 0 ? adapter.length : next;
    const part = adapter.slice(start, end);
    const found = part.split(mutant.find).length - 1;
    if (found !== 1) {
        throw new UserError(`Mutant "${mutant.why}": its code is found ${found} times in src/${mutant.part}.ts of the adapter, not once: update test/fixtures/mutants.ts`);
    }
    return adapter.slice(0, start) + part.replace(mutant.find, () => mutant.replace) + adapter.slice(end);
}

/** Kills a process and its children (node --test runs each test file in its own process) */
function killTree(pid: number): void {
    if (process.platform === 'win32') {
        spawn('taskkill', ['/pid', String(pid), '/t', '/f'], { stdio: 'ignore' });
    } else {
        try {
            process.kill(-pid, 'SIGKILL'); // the group of the detached child
        } catch {
            // already gone
        }
    }
}

/** Runs the adapter tests on a build: true when they pass */
function testsPass(adapterFile: string, testFiles: string[]): Promise<boolean> {
    // Without NODE_TEST_CONTEXT, a node --test started from a test runs its files
    const { NODE_TEST_CONTEXT: _, ...env } = process.env;
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ['--test', '--test-reporter=dot', `--test-timeout=${TEST_TIMEOUT}`, ...testFiles], {
            cwd: ROOT,
            env: { ...env, TIZEN_ADAPTER: adapterFile, NODE_OPTIONS: `${env.NODE_OPTIONS ?? ''} --max-old-space-size=${HEAP_MB}`.trim() },
            stdio: 'ignore',
            // Its own process group, so that a hanging run is killed with the test files it started:
            // a test file left in an endless loop would otherwise starve the CI runner
            detached: process.platform !== 'win32'
        });
        const timer = setTimeout(() => {
            if (child.pid !== undefined) killTree(child.pid);
        }, RUN_TIMEOUT);
        child.on('error', (error) => {
            clearTimeout(timer);
            reject(error);
        });
        child.on('exit', (code) => {
            clearTimeout(timer);
            resolve(code === 0);
        });
    });
}

/** Runs the tasks, at most limit at a time, results in order */
async function pool<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
    const results: T[] = [];
    let next = 0;
    const worker = async (): Promise<void> => {
        while (next < tasks.length) {
            const index = next++;
            results[index] = await tasks[index]!();
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
    return results;
}

async function main(): Promise<void> {
    const filter = process.argv[2] ?? '';
    const mutants = MUTANTS.filter((mutant) => mutant.part.includes(filter) || mutant.why.includes(filter));
    if (!mutants.length) throw new UserError(`No mutant matches "${filter}"`);

    const adapter = await readFile(path.join(ROOT, 'www', 'tizen.js'), 'utf8').catch(() => {
        throw new UserError('www/tizen.js is missing: run npm run adapter first');
    });
    const mutated = mutants.map((mutant) => applyMutant(adapter, mutant));
    const testDir = path.join(ROOT, 'test', 'adapter');
    const testFiles = (await readdir(testDir)).filter((name) => name.endsWith('.test.ts')).sort().map((name) => path.join(testDir, name));

    const dir = await mkdtemp(path.join(os.tmpdir(), 'tizen-mutants-'));
    try {
        const original = path.join(dir, 'tizen.js');
        await writeFile(original, adapter);
        if (!(await testsPass(original, testFiles))) throw new UserError('The adapter tests fail without mutant: fix them first (npm test)');

        // node --test runs the files in parallel already: a few mutants at a time
        const limit = Math.max(1, Math.floor(os.availableParallelism() / 4));
        const survived = await pool(mutants.map((mutant, index) => async () => {
            const file = path.join(dir, `mutant-${index + 1}.js`);
            await writeFile(file, mutated[index]!);
            const passed = await testsPass(file, testFiles);
            console.info(`${passed ? 'SURVIVED' : 'killed  '} ${index + 1}. src/${mutant.part}.ts: ${mutant.why}`);
            return passed;
        }), limit);

        const survivors = mutants.filter((_, index) => survived[index]);
        if (survivors.length) {
            throw new UserError(`${survivors.length} of ${mutants.length} mutants survived, add the tests that see them:\n` +
                survivors.map((mutant) => `- src/${mutant.part}.ts: ${mutant.why} (${JSON.stringify(mutant.find)} -> ${JSON.stringify(mutant.replace)})`).join('\n'));
        }
        console.info(`All ${mutants.length} mutants killed`);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
    await runMain(main, 'test:mutation: ');
}
