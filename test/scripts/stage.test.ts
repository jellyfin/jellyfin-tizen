import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { UserError } from '../../scripts/errors.ts';
import { resolveStageDir, stage, STAGE_MARKER, STAGED_FILES } from '../../scripts/stage.ts';

/** A repository with the app files, other directories and a built www/ */
function makeRoot({ built = true } = {}): string {
    const root = mkdtempSync(path.join(tmpdir(), 'jellyfin-tizen-stage-'));
    for (const name of ['config.xml', 'icon.png', 'index.html', 'package.json']) writeFileSync(path.join(root, name), name);
    for (const dir of ['src', '.git', 'test', 'scripts']) {
        mkdirSync(path.join(root, dir));
        writeFileSync(path.join(root, dir, 'kept'), dir);
    }
    mkdirSync(path.join(root, 'www', 'assets'), { recursive: true });
    writeFileSync(path.join(root, 'www', 'index.html'), 'app');
    writeFileSync(path.join(root, 'www', 'assets', 'a.js'), 'a');
    if (built) writeFileSync(path.join(root, 'www', 'tizen.js'), 'adapter');
    return root;
}

const outside = (): string => mkdtempSync(path.join(tmpdir(), 'jellyfin-tizen-staged-'));

test('the WGT files, and only them, are copied into a fresh directory with the marker', async () => {
    const root = makeRoot();
    try {
        const out = path.join(root, '.buildResult');
        assert.equal(await stage(out, root), out);
        assert.deepEqual(readdirSync(out).sort(), [...STAGED_FILES, STAGE_MARKER].sort());
        assert.equal(readFileSync(path.join(out, 'www', 'assets', 'a.js'), 'utf8'), 'a');

        // Staged again: the files of the previous staging are gone
        writeFileSync(path.join(out, 'stale.txt'), 'x');
        rmSync(path.join(root, 'www', 'assets'), { recursive: true });
        await stage(out, root);
        assert.equal(existsSync(path.join(out, 'stale.txt')), false);
        assert.equal(existsSync(path.join(out, 'www', 'assets')), false);
        assert.deepEqual(readdirSync(path.join(out, 'www')).sort(), ['index.html', 'tizen.js']);

        // .buildResult is replaced even without the marker (deploy removes it before packaging)
        rmSync(path.join(out, STAGE_MARKER));
        await stage(out, root);
        assert.ok(existsSync(path.join(out, STAGE_MARKER)));
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('a www/ without the adapter is not staged', async () => {
    const root = makeRoot({ built: false });
    try {
        await assert.rejects(stage(path.join(root, '.buildResult'), root), (error) => error instanceof UserError && /not built/.test(error.message));
        assert.equal(existsSync(path.join(root, '.buildResult')), false);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('inside the repository only .buildResult is a staging directory', async () => {
    const root = makeRoot();
    try {
        const refused = [root, path.dirname(root), path.join(root, 'www'), path.join(root, 'www', 'sub'), path.join(root, 'index.html'),
            path.join(root, 'src'), path.join(root, '.git'), path.join(root, 'test'), path.join(root, 'scripts'),
            path.join(root, 'www2'), path.join(root, '.buildResult', 'sub')];
        for (const out of refused) {
            await assert.rejects(stage(out, root), (error) => error instanceof UserError && /Cannot stage into/.test(error.message), out);
        }
        for (const dir of ['src', '.git', 'test', 'scripts']) {
            assert.deepEqual(readdirSync(path.join(root, dir)), ['kept'], dir);
        }
        assert.equal(readFileSync(path.join(root, 'www', 'tizen.js'), 'utf8'), 'adapter');
        assert.equal(existsSync(path.join(root, 'www2')), false);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('outside the repository, a non-empty directory is only replaced when it holds the marker', async () => {
    const root = makeRoot();
    const dir = outside();
    try {
        // Missing or empty: staged
        const fresh = path.join(dir, 'app');
        await stage(fresh, root);
        assert.ok(existsSync(path.join(fresh, STAGE_MARKER)));
        const empty = path.join(dir, 'empty');
        mkdirSync(empty);
        await stage(empty, root);
        assert.ok(existsSync(path.join(empty, 'www', 'tizen.js')));

        // With the marker: staged again
        writeFileSync(path.join(fresh, 'stale.txt'), 'x');
        await stage(fresh, root);
        assert.equal(existsSync(path.join(fresh, 'stale.txt')), false);

        // Without it: refused and untouched
        const other = path.join(dir, 'documents');
        mkdirSync(other);
        writeFileSync(path.join(other, 'letter.txt'), 'keep');
        await assert.rejects(stage(other, root), (error) => error instanceof UserError && new RegExp(STAGE_MARKER).test(error.message));
        assert.deepEqual(readdirSync(other), ['letter.txt']);

        // A file is not a directory
        const file = path.join(dir, 'file.txt');
        writeFileSync(file, 'keep');
        await assert.rejects(stage(file, root), /it is a file/);
        assert.equal(readFileSync(file, 'utf8'), 'keep');
    } finally {
        rmSync(root, { recursive: true, force: true });
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a relative staging directory is from INIT_CWD (npm), else the current directory', () => {
    const base = path.resolve('/work/dir');
    assert.equal(resolveStageDir('out', { INIT_CWD: base }, '/elsewhere'), path.join(base, 'out'));
    assert.equal(resolveStageDir('../app', { INIT_CWD: base }, '/elsewhere'), path.resolve(base, '../app'));
    assert.equal(resolveStageDir('out', {}, base), path.join(base, 'out'));
    assert.equal(resolveStageDir('out', { INIT_CWD: '' }, base), path.join(base, 'out'));
    const absolute = path.resolve('/abs/out');
    assert.equal(resolveStageDir(absolute, { INIT_CWD: base }, base), absolute);
});

// --- node scripts/stage.ts: errors are one line

const SCRIPT = fileURLToPath(new URL('../../scripts/stage.ts', import.meta.url));

test('the command line refuses a directory of the repository in one line, exit code 1', () => {
    const repo = path.resolve(path.dirname(SCRIPT), '..');
    const result = spawnSync(process.execPath, [SCRIPT, 'src'], { cwd: repo, encoding: 'utf8', env: { ...process.env, INIT_CWD: repo } });
    assert.equal(result.status, 1);
    assert.equal(result.stderr.trim().split('\n').length, 1, result.stderr);
    assert.match(result.stderr, /^Cannot stage into .*src/);
    assert.ok(existsSync(path.join(repo, 'src', 'main.ts')));
});
