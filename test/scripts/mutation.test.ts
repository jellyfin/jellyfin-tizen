import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { applyMutant } from '../../scripts/mutation.ts';
import { MUTANTS } from '../fixtures/mutants.ts';

const ADAPTER = '// ---- src/a.ts\nconst x = 1;\nconst y = 1;\n\n// ---- src/b.ts\nconst z = 1;\n';

test('a mutant changes its code in its part only', () => {
    // The replacement is inserted as it is ($& is not the match)
    assert.equal(applyMutant(ADAPTER, { part: 'b', find: '= 1', replace: '$& 2', why: 'w' }), ADAPTER.split('const z = 1').join('const z $& 2'));
    assert.equal(applyMutant(ADAPTER, { part: 'a', find: 'x = 1', replace: 'x = 2', why: 'w' }), ADAPTER.replace('x = 1', 'x = 2'));
});

test('a mutant whose code is not in its part once is refused', () => {
    assert.throws(() => applyMutant(ADAPTER, { part: 'a', find: '= 1', replace: '', why: 'twice' }), /"twice": its code is found 2 times in src\/a\.ts/);
    assert.throws(() => applyMutant(ADAPTER, { part: 'a', find: 'z = 1', replace: '', why: 'elsewhere' }), /found 0 times/);
    assert.throws(() => applyMutant(ADAPTER, { part: 'c', find: 'x', replace: '', why: 'no part' }), /no part src\/c\.ts/);
});

test('every mutant of test/fixtures/mutants.ts applies to www/tizen.js, and changes it', () => {
    const adapter = readFileSync(new URL('../../www/tizen.js', import.meta.url), 'utf8');
    for (const mutant of MUTANTS) assert.notEqual(applyMutant(adapter, mutant), adapter, mutant.why);
    assert.equal(new Set(MUTANTS.map((mutant) => mutant.part + mutant.find + mutant.replace)).size, MUTANTS.length, 'no mutant twice');
});
