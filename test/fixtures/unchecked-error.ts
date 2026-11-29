/**
 * Run by test/adapter/harness.test.ts in its own node --test: a test that leaves an exception of
 * the adapter unchecked must fail. Not a *.test.ts file: npm test does not run it on its own.
 */
import { test } from 'node:test';
import { FakeEvent, loadAdapter, TIZEN_10 } from '../helpers/adapter.ts';

test('an exception of a listener, left unchecked', () => {
    const adapter = loadAdapter(TIZEN_10);
    adapter.document.addEventListener('ping', () => {
        throw new Error('unchecked listener error');
    });
    adapter.document.dispatchEvent(new FakeEvent('ping'));
});
