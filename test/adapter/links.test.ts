import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flush, loadAdapter, logged, TIZEN_10 } from '../helpers/adapter.ts';

const VIEW = 'http://tizen.org/appcontrol/operation/view';

test('only http and https links are opened in the browser', () => {
    const adapter = loadAdapter(TIZEN_10);
    for (const url of ['file:///etc/passwd', 'tizen://settings', 'data:text/html,x', 'javascript:alert(1)', 'mailto:a@b.c', 'relative/page', '']) {
        adapter.NativeShell.openUrl(url);
    }
    adapter.NativeShell.openUrl('https://www.imdb.com/title/tt4154756/');
    adapter.NativeShell.openUrl('HTTP://Example.com/a');
    assert.deepEqual(adapter.calls.appControls, [
        { operation: VIEW, uri: 'https://www.imdb.com/title/tt4154756/' },
        { operation: VIEW, uri: 'http://example.com/a' }
    ]);
    assert.equal(logged(adapter, 'warn').filter((message) => message === 'openUrl: scheme refused').length, 7);
});

test('an invalid URL is refused', () => {
    const adapter = loadAdapter(TIZEN_10);
    adapter.NativeShell.openUrl('http://[');
    assert.deepEqual(adapter.calls.appControls, []);
    assert.deepEqual(logged(adapter, 'warn'), ['openUrl: invalid URL']);
});

test('a failing browser launch (exception or error callback) does not throw, it is logged', async () => {
    for (const launch of ['throw', 'error'] as const) {
        const adapter = loadAdapter(TIZEN_10, { launch });
        assert.doesNotThrow(() => adapter.NativeShell.openUrl('https://jellyfin.org/'));
        await flush();
        assert.deepEqual(logged(adapter, 'error'), ['openUrl failed'], launch);
        assert.deepEqual(adapter.calls.appControls, []);
    }
});

test('a click on an external web link opens the browser instead of the app window', () => {
    const adapter = loadAdapter(TIZEN_10, { html: [
        '<a id="external" href="https://www.themoviedb.org/movie/299536"><span>TMDB</span></a>',
        '<a id="app" href="#/details?id=1">Details</a>',
        '<a id="mail" href="mailto:a@b.c">Mail</a>',
        '<a id="handled" href="https://handled.example/">Handled by jellyfin-web</a>',
        '<a id="nohref">No link</a>',
        '<a id="invalid" href="http://[">Invalid link</a>'
    ].join('') });
    const element = (selector: string) => adapter.document.querySelector(selector)!;
    // jellyfin-web handles some links itself
    element('#handled').addEventListener('click', (event) => event.preventDefault());

    assert.equal(adapter.click(element('#external span')), false); // on the text of the link
    assert.equal(adapter.click(element('#app')), true); // the app itself
    assert.equal(adapter.click(element('#mail')), true);
    assert.equal(adapter.click(element('#handled')), false);
    assert.equal(adapter.click(element('#nohref')), true);
    assert.equal(adapter.click(element('#invalid')), true); // left to the app window
    assert.equal(adapter.click(adapter.document.body), true);
    assert.equal(adapter.click(adapter.document), true);
    assert.deepEqual(adapter.calls.appControls, [{ operation: VIEW, uri: 'https://www.themoviedb.org/movie/299536' }]);
    assert.deepEqual(adapter.calls.errors, []);
});
