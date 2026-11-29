import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Adapter, background, type DeviceProfile, type DomElement, FakeEvent, flush, loadAdapter, logged, type Page, plain, playback, POSITION, RESTART, receivedKeys, sampleProfile, SERVER_STREAM, TIZEN_10, TIZEN_7, TIZEN_8 } from '../helpers/adapter.ts';
import { profileFor, TIZEN_9_PROFILE } from '../helpers/profile.ts';

// The Settings page of jellyfin-web 12.4 (React, user/settings) as it renders on a TV
const entry = (name: string, icon: string, text: string): string =>
    `<a class="emby-button ${name} listItem-border show-focus" href="#/${name}" style="display:block;margin:0;padding:0">`
    + `<div class="listItem"><span class="material-icons listItemIcon listItemIcon-transparent ${icon}" aria-hidden="true"></span>`
    + `<div class="listItemBody"><div class="listItemBodyText">${text}</div></div></div></a>`;
const page = (id: string, sections = true): string => `<div id="${id}" data-role="page" class="page libraryPage userPreferencesPage noSecondaryNavPage mainAnimatedPage">`
    + '<div class="padded-left padded-right padded-bottom-page padded-top"><div class="readOnlyContent">'
    + (sections
        ? '<div class="verticalSection verticalSection-extrabottompadding"><h2 class="sectionTitle headerUsername">User</h2>'
            + entry('lnkUserProfile', 'person', 'Profile') + entry('lnkDisplayPreferences', 'tv', 'Display') + '</div>'
            + '<div class="userSection verticalSection verticalSection-extrabottompadding">' + entry('btnLogout', 'exit_to_app', 'Sign out') + '</div>'
        : '')
    + '</div></div></div>';
const MENU = page('myPreferencesMenuPage');

const KEY_UP = 38;
const KEY_DOWN = 40;
const KEY_LEFT = 37;
const KEY_RIGHT = 39;
const KEY_ENTER = 13;
const KEY_ESCAPE = 27;
const KEY_BACK = 10009;
const KEY_BLUE = 406;

/** jellyfin-web shows a page: its Page component dispatches viewshow on the page element */
function show(adapter: Adapter, id = 'myPreferencesMenuPage'): DomElement {
    const element = adapter.document.querySelector('#' + id)!;
    element.dispatchEvent(new FakeEvent('viewshow', { bubbles: true }));
    return element;
}

function entries(adapter: Adapter): DomElement[] {
    return Array.from(adapter.document.querySelectorAll('.lnkTizenSettings'));
}

/** The settings in localStorage (other parts write their own keys at load) */
const stored = (adapter: Adapter): string[] => [...adapter.store.keys()].filter((key) => key === 'tizenDebug' || key.startsWith('tizen.'));
/** The options of the dialog, in their order: checkboxes and selectors */
const ORDER = ['restartAfterBackground', 'restartDelay', 'blockScreenSaver', 'disableHevc', 'keyRed', 'keyGreen', 'keyYellow', 'keyBlue', 'backHidesApp',
    'maxVideoResolution', 'externalLinks', 'debug'];
const CLOSE = 'raised button-cancel block emby-button tizenSettingsClose';
const text = (element: DomElement | null): string => (element as unknown as { textContent: string }).textContent;
/** The value a selector shows */
const choice = (adapter: Adapter, name: string): string => text(adapter.document.querySelector(`.tizenSettingsChoice[data-setting="${name}"] .tizenSettingsChoiceValue`));
/** The rows of the About section: [label, value] */
const about = (adapter: Adapter): string[][] => Array.from(adapter.document.querySelectorAll('.tizenSettingsAboutRow'))
    .map((row) => [text(row.querySelector('.tizenSettingsAboutLabel')), text(row.querySelector('.tizenSettingsAboutValue'))]);
/** Down until an option is focused */
function focusOn(adapter: Adapter, name: string): void {
    for (let i = 0; i < ORDER.length + 1 && focusedName(adapter) !== name; i++) adapter.press(KEY_DOWN);
    assert.equal(focusedName(adapter), name);
}
const dialog = (adapter: Adapter): DomElement | null => adapter.document.querySelector('.tizenSettingsDialog');
const inputs = (adapter: Adapter): (DomElement & { checked: boolean })[] =>
    Array.from(adapter.document.querySelectorAll('.tizenSettingsDialog input')) as (DomElement & { checked: boolean })[];
const focusedName = (adapter: Adapter): string => {
    const element = adapter.document.activeElement!;
    return element.getAttribute('data-setting') ?? element.getAttribute('class') ?? element.localName;
};

/** The menu page shown, its Tizen entry clicked */
function openDialog(options: Page = {}): Adapter {
    const adapter = loadAdapter(TIZEN_10, { html: MENU, hash: '#/mypreferencesmenu', ...options });
    show(adapter);
    assert.equal(adapter.click(entries(adapter)[0]!), false, 'the # link is not followed');
    assert.ok(dialog(adapter), 'dialog open');
    return adapter;
}

// --- The entry ------------------------------------------------------------------------------------

test('the Tizen entry is added once to the preferences of the Settings page, as the native ones', () => {
    const adapter = loadAdapter(TIZEN_10, { html: MENU });
    assert.equal(entries(adapter).length, 0); // a count: a failing diff of DOM nodes takes gigabytes // not before the page is shown
    const menu = show(adapter);
    show(adapter); // shown again
    const added = entries(adapter);
    assert.equal(added.length, 1);
    const [link] = added;
    // Last of the first section
    assert.equal(link!.closest('.verticalSection'), menu.querySelector('.verticalSection'));
    assert.equal((menu.querySelector('.verticalSection') as unknown as { lastElementChild: unknown }).lastElementChild, link);
    for (const name of ['emby-button', 'listItem-border', 'show-focus']) assert.ok(link!.classList.contains(name), name);
    assert.equal(link!.localName, 'a');
    assert.equal(link!.getAttribute('href'), '#');
    assert.ok(link!.querySelector('.listItem > .material-icons.listItemIcon.listItemIcon-transparent'));
    assert.equal(link!.querySelector('.listItemBody .listItemBodyText')!.innerHTML, 'Tizen');
});

test('a new Settings page (shown again by React) gets its own entry', () => {
    const adapter = loadAdapter(TIZEN_10, { html: MENU });
    show(adapter).remove();
    adapter.document.body.insertAdjacentHTML('beforeend', MENU);
    show(adapter);
    assert.equal(entries(adapter).length, 1);
    assert.ok(entries(adapter)[0]!.isConnected);
});

test('no entry on the other pages, nor on a Settings page without its list (logged with the debug logs)', () => {
    const other = loadAdapter(TIZEN_10, { html: page('homePage') });
    show(other, 'homePage');
    other.document.body.dispatchEvent(new FakeEvent('viewshow', { bubbles: true }));
    assert.equal(entries(other).length, 0); // a count: a failing diff of DOM nodes takes gigabytes

    const empty = loadAdapter(TIZEN_10, { html: page('myPreferencesMenuPage', false), storage: { tizenDebug: 'true' } });
    show(empty);
    assert.equal(entries(empty).length, 0); // a count: a failing diff of DOM nodes takes gigabytes
    assert.ok(logged(empty, 'log').includes('Tizen settings: no preferences list in the Settings page'));

    // A section without the native entries
    const changed = loadAdapter(TIZEN_10, { html: '<div id="myPreferencesMenuPage"><div class="verticalSection"><a class="other"></a></div></div>' });
    show(changed);
    assert.equal(entries(changed).length, 0); // a count: a failing diff of DOM nodes takes gigabytes
});

// --- The dialog -----------------------------------------------------------------------------------

test('the entry opens the dialog in sections, focused on the first option, with the defaults', () => {
    const adapter = openDialog();
    assert.ok(adapter.document.querySelector('body > .dialogBackdrop.dialogBackdropOpened'));
    assert.ok(adapter.document.querySelector('body > .dialogContainer > .dialog.opened.focuscontainer'));
    assert.deepEqual(Array.from(adapter.document.querySelectorAll('.tizenSettingsDialog .sectionTitle')).map(text),
        ['Playback', 'Remote control', 'Display', 'Advanced', 'About']);
    const items = Array.from(adapter.document.querySelectorAll('.tizenSettingsDialog input, .tizenSettingsDialog button'));
    assert.deepEqual(items.map((item) => item.getAttribute('data-setting') ?? item.getAttribute('class')), [...ORDER, CLOSE]);
    assert.deepEqual(inputs(adapter).map((input) => [input.getAttribute('data-setting'), input.checked]),
        [['restartAfterBackground', true], ['blockScreenSaver', true], ['disableHevc', false], ['backHidesApp', true], ['debug', false]]);
    for (const input of inputs(adapter)) {
        assert.ok(input.classList.contains('emby-checkbox'));
        assert.ok(input.closest('.emby-checkbox-label')!.querySelector('.checkboxLabel + .checkboxOutline .checkboxIcon-checked'));
    }
    assert.deepEqual(['restartDelay', 'keyRed', 'keyGreen', 'keyYellow', 'keyBlue', 'maxVideoResolution', 'externalLinks'].map((name) => choice(adapter, name)),
        ['‹ 1 min ›', '‹ Subtitles ›', '‹ Audio track ›', '‹ Playback settings (speed, quality) ›', '‹ Search ›', '‹ Panel (4K on a UHD TV) ›', '‹ Open in the TV browser ›']);
    assert.equal(focusedName(adapter), 'restartAfterBackground');
    assert.deepEqual(adapter.calls.scrolled, [adapter.document.activeElement]);
    // A second click while it is open: one dialog
    adapter.click(entries(adapter)[0]!);
    assert.equal(adapter.document.querySelectorAll('.tizenSettingsDialog').length, 1);
    assert.deepEqual(stored(adapter), []); // nothing written by opening it
});

test('the dialog shows the stored values, an unknown value is the default', () => {
    const adapter = openDialog({ storage: { tizenDebug: 'true', 'tizen.restartAfterBackground': 'false', 'tizen.backHidesApp': 'yes', 'tizen.disableHevc': 'true',
        'tizen.restartDelay': '300000', 'tizen.keyRed': 'nextChapter', 'tizen.keyGreen': 'Audio', 'tizen.keyBlue': 'none', 'tizen.externalLinks': 'ignore',
        'tizen.maxVideoResolution': '720p' } });
    assert.deepEqual(inputs(adapter).map((input) => input.checked), [false, true, true, true, true]);
    assert.deepEqual(['restartDelay', 'keyRed', 'keyGreen', 'keyBlue', 'maxVideoResolution', 'externalLinks'].map((name) => choice(adapter, name)),
        ['‹ 5 min ›', '‹ Next chapter ›', '‹ Audio track ›', '‹ None ›', '‹ Panel (4K on a UHD TV) ›', '‹ Ignore ›']);
});

test('Up and Down move the focus through every option to Close, each scrolled into view; no key goes to jellyfin-web', () => {
    const adapter = openDialog();
    const path: string[] = [];
    for (let i = 0; i < ORDER.length + 1; i++) {
        const event = adapter.press(KEY_DOWN);
        assert.ok(event.defaultPrevented);
        path.push(focusedName(adapter));
    }
    // None after Close: the focus stays there
    assert.deepEqual(path, [...ORDER.slice(1), CLOSE, CLOSE]);
    adapter.press(KEY_UP);
    assert.equal(focusedName(adapter), 'debug');
    for (let i = 0; i < ORDER.length; i++) adapter.press(KEY_UP);
    assert.equal(focusedName(adapter), 'restartAfterBackground');
    // The opening, each move down (none after Close), each move up (the first option again at the top)
    assert.equal(adapter.calls.scrolled.length, 1 + ORDER.length + 1 + ORDER.length);
    assert.equal(adapter.calls.scrolled.at(-1), adapter.document.activeElement);
    // Blue (search) is not turned into Find by src/keys.ts either
    adapter.press(KEY_BLUE);
    assert.deepEqual(adapter.calls.keydowns, []);
    assert.ok(dialog(adapter));
});

test('Left and Right on a checkbox or on Close change nothing', () => {
    const adapter = openDialog();
    for (const name of ['restartAfterBackground', CLOSE]) {
        focusOn(adapter, name);
        assert.ok(adapter.press(KEY_LEFT).defaultPrevented);
        assert.ok(adapter.press(KEY_RIGHT).defaultPrevented);
        assert.equal(focusedName(adapter), name);
    }
    assert.equal(inputs(adapter)[0]!.checked, true);
    assert.deepEqual(stored(adapter), []);
    assert.ok(dialog(adapter));
});

test('the focus outside the dialog: Up and Down go to its first option, Enter does nothing', () => {
    const adapter = openDialog();
    adapter.document.body.focus();
    adapter.press(KEY_ENTER);
    adapter.press(KEY_LEFT);
    assert.ok(dialog(adapter));
    assert.deepEqual(stored(adapter), []);
    adapter.press(KEY_DOWN);
    assert.equal(focusedName(adapter), 'restartAfterBackground');

    adapter.press(KEY_DOWN);
    adapter.document.body.focus();
    adapter.press(KEY_UP);
    assert.equal(focusedName(adapter), 'restartAfterBackground');
});

test('Enter toggles the focused checkbox and stores it', () => {
    const adapter = openDialog();
    adapter.press(KEY_ENTER);
    assert.equal(inputs(adapter)[0]!.checked, false);
    assert.equal(adapter.store.get('tizen.restartAfterBackground'), 'false');
    focusOn(adapter, 'backHidesApp');
    adapter.press(KEY_ENTER);
    assert.equal(adapter.store.get('tizen.backHidesApp'), 'false');
    adapter.press(KEY_ENTER);
    assert.equal(adapter.store.get('tizen.backHidesApp'), 'true');
    assert.equal(inputs(adapter)[3]!.checked, true);
    assert.deepEqual(stored(adapter), ['tizen.restartAfterBackground', 'tizen.backHidesApp']);
    assert.deepEqual(receivedKeys(adapter), []);
});

test('a selector: Right and Enter go to the next value, Left to the previous one, both round', () => {
    const adapter = openDialog();
    focusOn(adapter, 'restartDelay');
    const values: [string, string | undefined][] = [];
    const step = (key: number): void => {
        assert.ok(adapter.press(key).defaultPrevented);
        values.push([choice(adapter, 'restartDelay'), adapter.store.get('tizen.restartDelay')]);
    };
    for (const key of [KEY_RIGHT, KEY_RIGHT, KEY_RIGHT, KEY_LEFT, KEY_ENTER, KEY_ENTER, KEY_LEFT, KEY_LEFT]) step(key);
    assert.deepEqual(values, [
        ['‹ 2 min ›', '120000'], ['‹ 5 min ›', '300000'], ['‹ 30 s ›', '30000'], // after the last, the first
        ['‹ 5 min ›', '300000'], // before the first, the last
        ['‹ 30 s ›', '30000'], ['‹ 1 min ›', '60000'],
        ['‹ 30 s ›', '30000'], ['‹ 5 min ›', '300000']
    ]);
    assert.equal(focusedName(adapter), 'restartDelay');
    assert.ok(dialog(adapter));
    assert.deepEqual(stored(adapter), ['tizen.restartDelay']);
    assert.deepEqual(receivedKeys(adapter), []);
});

test('a colour key selector goes through every action', () => {
    const adapter = openDialog();
    focusOn(adapter, 'keyBlue');
    const seen = [choice(adapter, 'keyBlue')];
    for (let i = 0; i < 8; i++) {
        adapter.press(KEY_RIGHT);
        seen.push(choice(adapter, 'keyBlue') + ' ' + adapter.store.get('tizen.keyBlue'));
    }
    assert.deepEqual(seen, ['‹ Search ›', '‹ None › none', '‹ Subtitles › subtitles', '‹ Audio track › audio', '‹ Playback settings (speed, quality) › settings',
        '‹ Previous chapter › previousChapter', '‹ Next chapter › nextChapter', '‹ Show the player controls › osd', '‹ Search › search']);
});

test('a pointer click on a checkbox or a selector stores it too', () => {
    const adapter = openDialog();
    const input = inputs(adapter)[4]!;
    input.checked = true;
    input.dispatchEvent(new FakeEvent('change', { bubbles: true }));
    assert.equal(adapter.store.get('tizenDebug'), 'true');

    adapter.click(adapter.document.querySelector('.tizenSettingsChoice[data-setting="externalLinks"]')!);
    assert.equal(adapter.store.get('tizen.externalLinks'), 'ignore');
    assert.equal(choice(adapter, 'externalLinks'), '‹ Ignore ›');
    assert.ok(dialog(adapter));
});

test('Back closes the dialog without leaving the page: jellyfin-web and the exit of src/keys.ts do not see it', async () => {
    const adapter = openDialog({ storage: { 'tizen.backHidesApp': 'true' } });
    adapter.location.hash = '#/mypreferencesmenu';
    const event = adapter.press(KEY_BACK);
    assert.ok(event.defaultPrevented);
    assert.equal(dialog(adapter), null);
    assert.equal(adapter.document.querySelector('.tizenSettingsBackdrop'), null);
    assert.deepEqual(receivedKeys(adapter), []);
    assert.equal(adapter.location.hash, '#/mypreferencesmenu');
    // The focus is back on the entry
    assert.equal(adapter.document.activeElement, entries(adapter)[0]);
    // Not a Back of src/keys.ts: an exit now quits
    await adapter.advance(500);
    adapter.NativeShell.AppHost.exit();
    assert.deepEqual([adapter.calls.exit, adapter.calls.hide], [1, 0]);

    // Closed: the keys go to jellyfin-web again
    adapter.press(KEY_BACK);
    assert.deepEqual(receivedKeys(adapter), [KEY_BACK]);
});

test('Escape and Enter on Close close the dialog too, it opens again', () => {
    const adapter = openDialog();
    adapter.press(KEY_ESCAPE);
    assert.equal(dialog(adapter) === null, true);

    adapter.click(entries(adapter)[0]!);
    focusOn(adapter, CLOSE);
    adapter.press(KEY_ENTER);
    assert.equal(dialog(adapter) === null, true);
    assert.deepEqual(stored(adapter), []);

    adapter.click(entries(adapter)[0]!);
    adapter.click(adapter.document.querySelector('.tizenSettingsClose')!);
    assert.equal(dialog(adapter) === null, true);
});

test('labels in French with a French jellyfin-web or TV, in English otherwise', () => {
    const title = (adapter: Adapter): string => adapter.document.querySelector('.formDialogHeaderTitle')!.innerHTML;
    const lang = (adapter: Adapter, value: string): void => (adapter.document as unknown as { documentElement: DomElement }).documentElement.setAttribute('lang', value);

    const english = openDialog();
    assert.equal(title(english), 'Tizen settings');
    assert.equal(english.document.querySelector('.tizenSettingsClose')!.innerHTML, 'Close');
    assert.equal(english.document.querySelector('.checkboxLabel')!.innerHTML, 'Restart the playback after a long background');

    const french = loadAdapter(TIZEN_10, { html: MENU });
    lang(french, 'fr');
    show(french);
    french.click(entries(french)[0]!);
    assert.equal(title(french), 'Paramètres Tizen');
    assert.equal(french.document.querySelector('.tizenSettingsClose')!.innerHTML, 'Fermer');
    assert.equal(french.document.querySelector('.checkboxLabel')!.innerHTML, 'Relancer la lecture après une longue mise en arrière-plan');
    assert.deepEqual(Array.from(french.document.querySelectorAll('.tizenSettingsDialog .sectionTitle')).map(text),
        ['Lecture', 'Télécommande', 'Affichage', 'Avancé', 'À propos']);
    assert.equal(choice(french, 'keyRed'), '‹ Sous-titres ›');
    french.press(KEY_DOWN);
    french.press(KEY_RIGHT);
    assert.equal(choice(french, 'restartDelay'), '‹ 2 min ›');
    assert.deepEqual(about(french)[5], ['HDR', 'Oui']);

    // No lang attribute: the language of the TV
    const tv = loadAdapter(TIZEN_10, { html: MENU });
    (tv.navigator as { language?: string }).language = 'FR-ca';
    show(tv);
    tv.click(entries(tv)[0]!);
    assert.equal(title(tv), 'Paramètres Tizen');

    const german = loadAdapter(TIZEN_10, { html: MENU });
    lang(german, 'de');
    (german.navigator as { language?: string }).language = 'fr';
    show(german);
    german.click(entries(german)[0]!);
    assert.equal(title(german), 'Tizen settings');
});

// --- About ----------------------------------------------------------------------------------------

test('About: app, Tizen and Chromium versions, model, panel, HDR and a short device id', async () => {
    const adapter = loadAdapter(TIZEN_10, { html: MENU, storage: { _deviceId2: '0123456789abcdef0123456789abcdef' } });
    await adapter.NativeShell.AppHost.init();
    show(adapter);
    adapter.click(entries(adapter)[0]!);
    assert.deepEqual(about(adapter), [
        ['App version', '12.4.3'],
        ['Tizen', '10.0'],
        ['Chromium', '130.0.6723.58'],
        ['TV model', 'QE75QN90F'],
        ['Panel', '4K UHD, 3840 × 2160'],
        ['HDR', 'Yes'],
        ['Device id', '01234567…']
    ]);
    // Read only: nothing to focus
    assert.equal(adapter.document.querySelectorAll('.tizenSettingsAbout input, .tizenSettingsAbout button').length, 0);
});

test('About: Full HD and 8K panels, no HDR, the panel alone before the display info', async () => {
    const panel = async (page: Page, init = true): Promise<string[]> => {
        const adapter = loadAdapter(TIZEN_7, { html: MENU, ...page });
        if (init) await adapter.NativeShell.AppHost.init();
        show(adapter);
        adapter.click(entries(adapter)[0]!);
        return about(adapter).slice(1, 6).map(([, value]) => value!);
    };
    assert.deepEqual(await panel({ uhd: false, hdr: false }), ['7.0', '94.0.4606.31', 'QE75QN90F', 'Full HD, 1920 × 1080', 'No']);
    assert.deepEqual((await panel({ is8K: true }))[3], '8K, 7680 × 4320');
    assert.deepEqual((await panel({}, false))[3], '4K UHD');
});

test('About: a missing or failing API shows a dash, the dialog still opens', async () => {
    const missing = loadAdapter(TIZEN_10, { html: MENU, productinfo: false, hdr: 'missing', appInfo: 'throw', display: 'error' });
    await missing.NativeShell.AppHost.init();
    missing.navigator.userAgent = 'Mozilla/5.0 (SMART-TV; LINUX)';
    show(missing);
    missing.click(entries(missing)[0]!);
    // init gives a random device id without the DUID
    assert.deepEqual(about(missing).map(([, value]) => value).slice(0, 6), ['—', '—', '—', '—', '—', '—']);
    assert.match(about(missing)[6]![1]!, /^[0-9a-f]{8}…$/);
    assert.ok(dialog(missing));
    missing.takeErrors();

    const failing = loadAdapter(TIZEN_10, { html: MENU, productinfo: 'throw', hdr: 'throw', storage: { tizenDebug: 'true' } });
    show(failing);
    failing.click(entries(failing)[0]!);
    assert.deepEqual(about(failing).map(([, value]) => value).slice(3), ['—', '—', '—', '—']);
    assert.ok(logged(failing, 'log').includes('Tizen settings: no about value'));
    assert.deepEqual(failing.calls.errors, []);

    // No webapis at all
    const none = loadAdapter(TIZEN_10, { html: MENU });
    none.evaluate('webapis = undefined');
    show(none);
    none.click(entries(none)[0]!);
    assert.deepEqual(about(none)[5], ['HDR', '—']);
});

test('About: the values of the TV are shown as text', () => {
    const adapter = loadAdapter(TIZEN_10, { html: MENU, model: '<img src=x onerror=alert(1)>&' });
    show(adapter);
    adapter.click(entries(adapter)[0]!);
    assert.deepEqual(about(adapter)[3], ['TV model', '<img src=x onerror=alert(1)>&']);
    assert.equal(adapter.document.querySelector('.tizenSettingsAbout img'), null);
});

// --- The options ----------------------------------------------------------------------------------

test('debug logs: on and off at once, no restart', () => {
    const adapter = openDialog();
    const appNameLogs = (): number => logged(adapter, 'log').filter((message) => message === 'AppHost.appName').length;
    adapter.NativeShell.AppHost.appName();
    assert.equal(appNameLogs(), 0);

    focusOn(adapter, 'debug');
    adapter.press(KEY_ENTER); // debug on
    assert.equal(adapter.store.get('tizenDebug'), 'true');
    adapter.NativeShell.AppHost.appName();
    assert.equal(appNameLogs(), 1);
    assert.ok(logged(adapter, 'log').includes('Tizen setting'));

    adapter.press(KEY_ENTER); // debug off
    assert.equal(adapter.store.get('tizenDebug'), 'false');
    adapter.NativeShell.AppHost.appName();
    assert.equal(appNameLogs(), 1);
});

test('the debug logs stored by the dialog are on at the next start', () => {
    const adapter = loadAdapter(TIZEN_10, { storage: { tizenDebug: 'true' } });
    adapter.NativeShell.AppHost.appName();
    assert.ok(logged(adapter, 'log').includes('AppHost.appName'));
});

test('restart off: a server stream after a long background only resumes, no PlayNow, no error', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    adapter.store.set('tizen.restartAfterBackground', 'false');
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, []);
    assert.equal(media.paused, false);
    assert.equal(media.currentTime, POSITION);
    assert.deepEqual(logged(adapter, 'warn'), []);
    assert.deepEqual(logged(adapter, 'error'), []);

    // On again: the next long background restarts
    adapter.store.set('tizen.restartAfterBackground', 'true');
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, [RESTART]);
});

test('restart delay: 30 s, 1 min (default), 2 min and 5 min, each on both sides', async () => {
    for (const [stored, delay] of [['30000', 30_000], [undefined, 60_000], ['60000', 60_000], ['120000', 120_000], ['300000', 300_000], ['45000', 60_000]] as const) {
        for (const away of [delay - 1, delay]) {
            const { adapter, media, requests } = playback({ src: SERVER_STREAM });
            if (stored) adapter.store.set('tizen.restartDelay', stored);
            await background(adapter, media, away);
            assert.deepEqual(requests, away < delay ? [] : [RESTART], `${stored} after ${away} ms`);
            // Before the delay: resumed where it was
            if (away < delay) assert.equal(media.paused, false);
        }
    }
});

test('restart delay: a change applies to the next background, without restart', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    await background(adapter, media, 30_000);
    assert.deepEqual(requests, []);
    adapter.store.set('tizen.restartDelay', '30000');
    await background(adapter, media, 30_000);
    assert.deepEqual(requests, [RESTART]);
});

test('Back on the home screen keeps the app in the background: off, the app quits, on both sides of 1 s', async () => {
    const off = loadAdapter(TIZEN_10, { storage: { 'tizen.backHidesApp': 'false' } });
    off.press(KEY_BACK);
    await off.advance(999);
    off.NativeShell.AppHost.exit();
    assert.deepEqual([off.calls.exit, off.calls.hide], [1, 0]);
    await off.advance(1);
    off.NativeShell.AppHost.exit();
    assert.deepEqual([off.calls.exit, off.calls.hide], [2, 0]);

    // Turned off in the dialog, then on again
    const adapter = openDialog();
    focusOn(adapter, 'backHidesApp');
    adapter.press(KEY_ENTER); // off
    adapter.press(KEY_BACK); // closes the dialog
    adapter.press(KEY_BACK); // Back of jellyfin-web
    await adapter.advance(999);
    adapter.NativeShell.AppHost.exit();
    assert.deepEqual([adapter.calls.exit, adapter.calls.hide], [1, 0]);

    adapter.store.set('tizen.backHidesApp', 'true');
    adapter.press(KEY_BACK);
    await adapter.advance(999);
    adapter.NativeShell.AppHost.exit();
    assert.deepEqual([adapter.calls.exit, adapter.calls.hide], [1, 1]);
    await adapter.advance(1);
    adapter.NativeShell.AppHost.exit();
    assert.deepEqual([adapter.calls.exit, adapter.calls.hide], [2, 1]);
});

test('screen saver not blocked: the adapter never sets it during a playback', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, storage: { 'tizen.blockScreenSaver': 'false' } });
    const media = adapter.medias[0]!;
    await media.play();
    await adapter.advance(60_000);
    media.pause();
    await adapter.advance(60_000);
    assert.equal(adapter.calls.screenSaverAttempts, 0);
    assert.equal(adapter.clock.pending, 0);
});

test('screen saver block turned off during a playback: turned on again once, at once; on again: off again', async () => {
    const adapter = openDialog({ medias: 1 });
    const media = adapter.medias[0]!;
    await media.play();
    await adapter.advance(0);
    assert.deepEqual(adapter.calls.screenSaver, [0]);

    focusOn(adapter, 'blockScreenSaver');
    adapter.press(KEY_ENTER); // off
    await adapter.advance(60_000);
    assert.deepEqual(adapter.calls.screenSaver, [0, 1]);
    assert.equal(adapter.clock.pending, 0); // no check every 5 s

    adapter.press(KEY_ENTER); // on
    await adapter.advance(0);
    assert.deepEqual(adapter.calls.screenSaver, [0, 1, 0]);
});

test('screen saver block turned off: a scheduled retry is cancelled', async () => {
    const adapter = openDialog({ medias: 1, screenSaverFailures: 1 });
    await adapter.medias[0]!.play();
    await adapter.advance(0);
    assert.equal(adapter.calls.screenSaverAttempts, 1); // failed, retried in 5 s
    const pending = adapter.clock.pending; // the retry, and the report check of src/background.ts

    focusOn(adapter, 'blockScreenSaver');
    adapter.press(KEY_ENTER); // off
    assert.equal(adapter.clock.pending, pending - 1);
    await adapter.advance(120_000);
    assert.equal(adapter.calls.screenSaverAttempts, 1);
    assert.deepEqual(adapter.calls.screenSaver, []);
});

const hevcBuilder = (): DeviceProfile => ({
    DirectPlayProfiles: [
        { Container: 'mp4', Type: 'Video', VideoCodec: 'h264,hevc', AudioCodec: 'aac' },
        { Container: 'mkv', Type: 'Video', VideoCodec: 'HEVC, h265' },
        { Container: 'ts', Type: 'Video', VideoCodec: 'h265' },
        { Container: 'webm', Type: 'Video' },
        { Container: 'mp3', Type: 'Audio', AudioCodec: 'mp3' }
    ],
    TranscodingProfiles: [
        { Container: 'mp4', Type: 'Video', Protocol: 'hls', VideoCodec: 'hevc,h264', AudioCodec: 'aac' },
        { Container: 'ts', Type: 'Video', Protocol: 'hls', VideoCodec: 'hevc', AudioCodec: 'aac' },
        { Container: 'mp3', Type: 'Audio', Protocol: 'http', AudioCodec: 'mp3' }
    ],
    CodecProfiles: [
        { Type: 'Video', Codec: 'hevc', Conditions: [{ Condition: 'EqualsAny', Property: 'VideoProfile', Value: 'main' }] },
        { Type: 'Video', Codec: 'HEVC' },
        { Type: 'Video', Codec: 'h264' },
        { Type: 'Video' }
    ]
});

test('HEVC disabled: removed from direct play, transcoding and codec profiles, H.264 instead', async () => {
    const { profile } = await profileFor(TIZEN_10, { storage: { 'tizen.disableHevc': 'true' } }, hevcBuilder);
    assert.deepEqual(profile, {
        DirectPlayProfiles: [
            { Container: 'mp4', Type: 'Video', VideoCodec: 'h264', AudioCodec: 'aac' },
            { Container: 'webm', Type: 'Video' }, // any video: left as it is
            { Container: 'mp3', Type: 'Audio', AudioCodec: 'mp3' }
        ],
        TranscodingProfiles: [
            { Container: 'mp4', Type: 'Video', Protocol: 'hls', VideoCodec: 'h264', AudioCodec: 'aac' },
            { Container: 'ts', Type: 'Video', Protocol: 'hls', VideoCodec: 'h264', AudioCodec: 'aac' },
            { Container: 'mp3', Type: 'Audio', Protocol: 'http', AudioCodec: 'mp3' }
        ],
        CodecProfiles: [{ Type: 'Video', Codec: 'h264' }, { Type: 'Video' }]
    });
    // A builder without lists
    assert.deepEqual((await profileFor(TIZEN_10, { storage: { 'tizen.disableHevc': 'true' } }, () => ({}))).profile, { DirectPlayProfiles: [] });
});

test('HEVC kept by default; disabled, it applies to the next profile without restart', async () => {
    const { adapter, profile } = await profileFor(TIZEN_10);
    assert.deepEqual(profile, TIZEN_9_PROFILE);
    adapter.store.set('tizen.disableHevc', 'true');
    const next = plain(adapter.NativeShell.AppHost.getDeviceProfile(sampleProfile));
    assert.deepEqual(next.DirectPlayProfiles!.map((directPlay) => directPlay.VideoCodec), ['h264', 'h264', undefined, 'h264']);
    assert.deepEqual(next.TranscodingProfiles!.map((transcoding) => transcoding.VideoCodec), ['h264', undefined]);
});

test('a failing HEVC removal is logged and skipped', async () => {
    const { profile, adapter } = await profileFor(TIZEN_8, { storage: { 'tizen.disableHevc': 'true' } }, () => ({ CodecProfiles: [null] } as unknown as DeviceProfile));
    assert.deepEqual(profile, { DirectPlayProfiles: [], CodecProfiles: [null] });
    assert.deepEqual(logged(adapter, 'warn'), ['Profile retouch fixHevcProfile failed, skipped', 'Profile retouch removeHevc failed, skipped']);
});

test('video resolution 1080p: the screen and the widest video are Full HD at most, from the next profile', async () => {
    const limited = async (page: Page): Promise<unknown[]> => {
        const { adapter, options } = await profileFor(TIZEN_10, { ...page, storage: { 'tizen.maxVideoResolution': '1080p' } });
        return [plain(adapter.NativeShell.AppHost.screen()), options?.maxVideoWidth];
    };
    assert.deepEqual(await limited({}), [{ width: 1920, height: 1080 }, 1920]);
    assert.deepEqual(await limited({ is8K: true }), [{ width: 1920, height: 1080 }, 1920]);
    assert.deepEqual(await limited({ uhd: false }), [{ width: 1920, height: 1080 }, 1920]);
    // A smaller screen is not raised
    assert.deepEqual(await limited({ uhd: false, display: { resolutionWidth: 1280, resolutionHeight: 720 } }), [{ width: 1280, height: 720 }, 1280]);
    // Before the display info: the panel, at most Full HD
    const early = await profileFor(TIZEN_10, { storage: { 'tizen.maxVideoResolution': '1080p' } }, sampleProfile, { init: false });
    assert.equal(early.options?.maxVideoWidth, 1920);
    assert.equal(early.adapter.NativeShell.AppHost.screen(), null);

    // The panel by default, and back to it without restart
    const { adapter, options } = await profileFor(TIZEN_10);
    assert.deepEqual([plain(adapter.NativeShell.AppHost.screen()), options?.maxVideoWidth], [{ width: 3840, height: 2160 }, 4096]);
    adapter.store.set('tizen.maxVideoResolution', '1080p');
    assert.deepEqual(plain(adapter.NativeShell.AppHost.screen()), { width: 1920, height: 1080 });
    let width: number | undefined;
    adapter.NativeShell.AppHost.getDeviceProfile((builderOptions) => {
        width = builderOptions.maxVideoWidth;
        return sampleProfile();
    });
    assert.equal(width, 1920);
});

test('external links ignored: nothing opens, a link still does not navigate the app window', async () => {
    const adapter = loadAdapter(TIZEN_10, { html: '<a id="external" href="https://www.imdb.com/title/tt4154756/">IMDb</a>', storage: { tizenDebug: 'true', 'tizen.externalLinks': 'ignore' } });
    adapter.NativeShell.openUrl('https://www.themoviedb.org/movie/299536?api_key=secret');
    assert.equal(adapter.click(adapter.document.querySelector('#external')!), false);
    await flush();
    assert.deepEqual(adapter.calls.appControls, []);
    const ignored = adapter.calls.logs.filter(([, message]) => message === 'openUrl: ignored by the Tizen settings').map(([, , host]) => host);
    assert.deepEqual(ignored, ['www.themoviedb.org', 'www.imdb.com']);

    // Back to the browser, without restart
    adapter.store.set('tizen.externalLinks', 'browser');
    adapter.NativeShell.openUrl('https://jellyfin.org/');
    assert.deepEqual(adapter.calls.appControls, [{ operation: 'http://tizen.org/appcontrol/operation/view', uri: 'https://jellyfin.org/' }]);
});

test('a localStorage that throws: the defaults, a change applies until the restart', () => {
    const adapter = openDialog({ storageError: true });
    assert.deepEqual(inputs(adapter).map((input) => input.checked), [true, true, false, true, false]);
    focusOn(adapter, 'externalLinks');
    adapter.press(KEY_RIGHT);
    assert.equal(choice(adapter, 'externalLinks'), '‹ Ignore ›');
    adapter.NativeShell.openUrl('https://jellyfin.org/');
    assert.deepEqual(adapter.calls.appControls, []);
    adapter.press(KEY_RIGHT);
    assert.equal(choice(adapter, 'externalLinks'), '‹ Open in the TV browser ›');

    focusOn(adapter, 'debug');
    adapter.press(KEY_ENTER);
    adapter.NativeShell.AppHost.appName();
    assert.ok(logged(adapter, 'log').includes('AppHost.appName'));
    assert.ok(logged(adapter, 'warn').includes('Cannot write tizenDebug'));
    assert.deepEqual(adapter.calls.errors, []);
});
