import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { UserError } from '../../scripts/errors.ts';
import { isValidVersion, setConfigVersion, setVersion } from '../../scripts/set-version.ts';

test('versions follow the Tizen limits', () => {
    for (const version of ['0.0.0', '12.4.3', '255.255.65535']) assert.ok(isValidVersion(version), version);
    for (const version of ['', '12.4', '12.4.3.1', 'v12.4.3', '256.0.0', '1.256.0', '1.2.65536', '1.2.x', ' 1.2.3', '1.2.3 ', '-1.2.3', '1..3']) {
        assert.ok(!isValidVersion(version), version);
    }
});

test('only the widget version of config.xml changes', () => {
    const config = '<?xml version="1.0" encoding="UTF-8"?>\n<widget xmlns="http://www.w3.org/ns/widgets" id="x" version="12.4.2" viewmodes="fullscreen">\n<tizen:application required_version="7.0"/>';
    const updated = setConfigVersion(config, '12.4.3');

    assert.ok(updated?.includes('<?xml version="1.0"'));
    assert.ok(updated?.includes('id="x" version="12.4.3" viewmodes'));
    assert.ok(updated?.includes('required_version="7.0"'));
    assert.equal(setConfigVersion('<widget id="x">', '1.0.0'), null);
});

const FILES = {
    'config.xml': '<widget id="x" version="1.0.0">',
    'package.json': '{\n  "name": "x",\n  "version": "1.0.0"\n}\n',
    'package-lock.json': '{\n  "version": "1.0.0",\n  "packages": {\n    "": {\n      "version": "1.0.0"\n    }\n  }\n}\n'
};

function makeRoot(files: Record<string, string>): string {
    const root = mkdtempSync(path.join(tmpdir(), 'jellyfin-tizen-version-'));
    for (const [name, content] of Object.entries(files)) writeFileSync(path.join(root, name), content);
    return root;
}

const read = (root: string): Record<string, string> => Object.fromEntries(Object.keys(FILES).map((name) => [name, readFileSync(path.join(root, name), 'utf8')]));

test('the version is set in the three files', async () => {
    const root = makeRoot(FILES);
    try {
        await setVersion('12.4.5', root);
        const files = read(root);
        assert.equal(files['config.xml'], '<widget id="x" version="12.4.5">');
        assert.equal(JSON.parse(files['package.json'] ?? '').version, '12.4.5');
        const lock = JSON.parse(files['package-lock.json'] ?? '');
        assert.equal(lock.version, '12.4.5');
        assert.equal(lock.packages[''].version, '12.4.5');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('nothing is written when a file cannot be updated', async () => {
    for (const [broken, content, message] of [
        ['config.xml', '<widget id="x">', /config\.xml/],
        ['package.json', '{', /package\.json is not valid JSON/],
        ['package-lock.json', '[]', /package-lock\.json is not a JSON object/]
    ] as const) {
        const files = { ...FILES, [broken]: content };
        const root = makeRoot(files);
        try {
            await assert.rejects(setVersion('12.4.5', root), (error) => error instanceof UserError && message.test(error.message), broken);
            assert.deepEqual(read(root), files, broken);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    }
    const root = makeRoot(FILES);
    try {
        await assert.rejects(setVersion('12.4', root), (error) => error instanceof UserError && /Invalid version/.test(error.message));
        assert.deepEqual(read(root), FILES);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
