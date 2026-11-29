import assert from 'node:assert/strict';
import { test } from 'node:test';
import { failed, subcommand } from '../../scripts/deploy.ts';

test('a failure names the real subcommand, not an option', () => {
    assert.equal(subcommand(['package', '-t', 'wgt', '-s', 'Jellyfin', '-o', '/out', '--', '/staged']), 'package');
    assert.equal(subcommand(['connect', '192.168.1.50:26101']), 'connect');
    assert.equal(subcommand(['install', '-n', 'Jellyfin.wgt', '-s', 'tv', '--', '/dir']), 'install');
    assert.equal(subcommand(['-s', '192.168.1.50:26101', 'shell', '0 debug AprZAARz4r.Jellyfin']), 'shell');
    assert.equal(subcommand(['-s', 'tv', 'forward', 'tcp:1', 'tcp:1']), 'forward');
    assert.equal(subcommand([]), '');
});

test('a tool run fails on its exit code or an error in its output', () => {
    assert.equal(failed(0, 'Package File Location: /out/Jellyfin.wgt'), false);
    assert.equal(failed(1, ''), true);
    assert.equal(failed(null, ''), true);
    assert.equal(failed(0, 'Install failed'), true);
    assert.equal(failed(0, '[ERROR] no profile'), true);
});
