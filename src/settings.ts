// Tizen settings: the options of the adapter, in localStorage, and their dialog, opened from a
// "Tizen" entry the adapter adds to the Settings menu of jellyfin-web (#/mypreferencesmenu)

type SettingsLanguage = 'en' | 'fr';
type Label = Record<SettingsLanguage, string>;

// On/off options: 'true' or 'false' in localStorage
type ToggleName = 'debug' | 'restartAfterBackground' | 'blockScreenSaver' | 'disableHevc' | 'backHidesApp';

// Options with a list of values (stored as they are)
interface ChoiceValues {
    restartDelay: '30000' | '60000' | '120000' | '300000';
    keyRed: ColourKeyAction;
    keyGreen: ColourKeyAction;
    keyYellow: ColourKeyAction;
    keyBlue: ColourKeyAction;
    maxVideoResolution: 'panel' | '1080p';
    externalLinks: 'browser' | 'ignore';
}
type ChoiceName = keyof ChoiceValues;
type SettingName = ToggleName | ChoiceName;

interface Toggle {
    // Anything else than 'true' or 'false' (not set, unreadable) is the default
    key: string;
    defaultValue: boolean;
    label: Label;
    description: Label;
}

interface Choice<T extends string> {
    // A value not in the list (not set, unreadable, from an older version) is the default
    key: string;
    defaultValue: T;
    values: readonly (readonly [value: T, label: Label])[];
    label: Label;
    description?: Label;
}

const TOGGLES: Record<ToggleName, Toggle> = {
    // The key of src/core.ts, set by hand before this dialog: kept as it is
    debug: {
        key: 'tizenDebug',
        defaultValue: false,
        label: { en: 'Debug logs', fr: 'Journaux de débogage' },
        description: {
            en: 'Verbose logs of the Tizen adapter, for the web inspector.',
            fr: "Journaux détaillés de l'adaptateur Tizen, pour l'inspecteur web."
        }
    },
    restartAfterBackground: {
        key: 'tizen.restartAfterBackground',
        defaultValue: true,
        label: { en: 'Restart the playback after a long background', fr: 'Relancer la lecture après une longue mise en arrière-plan' },
        description: {
            en: 'After the delay below in the background, a stream converted by the server is played again from its position. Off: the playback only resumes.',
            fr: 'Après le délai ci-dessous en arrière-plan, un flux converti par le serveur est relu depuis sa position. Désactivé : la lecture reprend seulement.'
        }
    },
    blockScreenSaver: {
        key: 'tizen.blockScreenSaver',
        defaultValue: true,
        label: { en: 'Block the screen saver during the playback', fr: "Bloquer l'économiseur d'écran pendant la lecture" },
        description: {
            en: 'Off: the screen saver is left as the TV sets it, it may start during a playback.',
            fr: "Désactivé : l'économiseur d'écran reste celui de la TV, il peut démarrer pendant une lecture."
        }
    },
    disableHevc: {
        key: 'tizen.disableHevc',
        defaultValue: false,
        label: { en: 'Disable HEVC (H.265)', fr: 'Désactiver HEVC (H.265)' },
        description: {
            en: 'The server converts the HEVC videos to H.264, for files whose HEVC playback fails (more work for the server). From the next playback.',
            fr: 'Le serveur convertit les vidéos HEVC en H.264, pour les fichiers dont la lecture HEVC échoue (plus de travail pour le serveur). À partir de la prochaine lecture.'
        }
    },
    backHidesApp: {
        key: 'tizen.backHidesApp',
        defaultValue: true,
        label: { en: 'Back on the home screen keeps the app in the background', fr: "Retour sur l'accueil garde l'application en arrière-plan" },
        description: {
            en: 'Quitting with Back (within a second) only hides the app, for an instant return. Off: the app quits. Exit in the menu always quits.',
            fr: "Quitter avec Retour (en moins d'une seconde) masque seulement l'application, pour un retour instantané. Désactivé : l'application se ferme. Quitter dans le menu la ferme toujours."
        }
    }
};

// The actions of a colour key (src/keys.ts)
const COLOUR_KEY_ACTIONS: readonly (readonly [ColourKeyAction, Label])[] = [
    ['subtitles', { en: 'Subtitles', fr: 'Sous-titres' }],
    ['audio', { en: 'Audio track', fr: 'Piste audio' }],
    ['settings', { en: 'Playback settings (speed, quality)', fr: 'Paramètres de lecture (vitesse, qualité)' }],
    ['previousChapter', { en: 'Previous chapter', fr: 'Chapitre précédent' }],
    ['nextChapter', { en: 'Next chapter', fr: 'Chapitre suivant' }],
    ['osd', { en: 'Show the player controls', fr: 'Afficher les commandes du lecteur' }],
    ['search', { en: 'Search', fr: 'Recherche' }],
    ['none', { en: 'None', fr: 'Aucune' }]
];

const colourKey = (defaultValue: ColourKeyAction, key: string, label: Label): Choice<ColourKeyAction> =>
    ({ key: 'tizen.' + key, defaultValue, values: COLOUR_KEY_ACTIONS, label });

const CHOICES: { [N in ChoiceName]: Choice<ChoiceValues[N]> } = {
    // A minute by default: when the server stops a converted stream (src/background.ts)
    restartDelay: {
        key: 'tizen.restartDelay',
        defaultValue: '60000',
        values: [
            ['30000', { en: '30 s', fr: '30 s' }],
            ['60000', { en: '1 min', fr: '1 min' }],
            ['120000', { en: '2 min', fr: '2 min' }],
            ['300000', { en: '5 min', fr: '5 min' }]
        ],
        label: { en: 'Delay before the restart', fr: 'Délai avant la relance' },
        description: {
            en: 'The server stops a converted stream after about a minute in the background: with a longer delay, such a stream may resume at a wrong position.',
            fr: 'Le serveur arrête un flux converti après environ une minute en arrière-plan : avec un délai plus long, ce flux peut reprendre à une mauvaise position.'
        }
    },
    keyRed: colourKey('subtitles', 'keyRed', { en: 'Red key', fr: 'Touche rouge' }),
    keyGreen: colourKey('audio', 'keyGreen', { en: 'Green key', fr: 'Touche verte' }),
    keyYellow: colourKey('settings', 'keyYellow', { en: 'Yellow key', fr: 'Touche jaune' }),
    keyBlue: colourKey('search', 'keyBlue', { en: 'Blue key', fr: 'Touche bleue' }),
    maxVideoResolution: {
        key: 'tizen.maxVideoResolution',
        defaultValue: 'panel',
        values: [
            ['panel', { en: 'Panel (4K on a UHD TV)', fr: 'Écran (4K sur une TV UHD)' }],
            ['1080p', { en: '1080p', fr: '1080p' }]
        ],
        label: { en: 'Video resolution', fr: 'Résolution des vidéos' },
        description: {
            en: 'The resolution given to the server: 1080p plays the 4K videos converted to 1080p (less bandwidth). The TV chooses the resolution of the interface. From the next playback.',
            fr: 'La résolution donnée au serveur : 1080p lit les vidéos 4K converties en 1080p (moins de débit). La TV choisit la résolution de l\'interface. À partir de la prochaine lecture.'
        }
    },
    externalLinks: {
        key: 'tizen.externalLinks',
        defaultValue: 'browser',
        values: [
            ['browser', { en: 'Open in the TV browser', fr: 'Ouvrir dans le navigateur de la TV' }],
            ['ignore', { en: 'Ignore', fr: 'Ignorer' }]
        ],
        label: { en: 'External links', fr: 'Liens externes' },
        description: {
            en: 'Links to other sites (IMDb, TMDB...) in the details of an item. Ignore: nothing opens.',
            fr: "Liens vers d'autres sites (IMDb, TMDB...) dans les détails d'un élément. Ignorer : rien ne s'ouvre."
        }
    }
};

// Dialog order, by section
const SETTINGS_SECTIONS: readonly { title: Label; note?: Label; names: readonly SettingName[] }[] = [
    { title: { en: 'Playback', fr: 'Lecture' }, names: ['restartAfterBackground', 'restartDelay', 'blockScreenSaver', 'disableHevc'] },
    {
        title: { en: 'Remote control', fr: 'Télécommande' },
        note: {
            en: 'Colour keys: in the video player, Search on every page. CC and MTS stay subtitles and audio track.',
            fr: 'Touches de couleur : dans le lecteur vidéo, Recherche sur toutes les pages. CC et MTS restent sous-titres et piste audio.'
        },
        names: ['keyRed', 'keyGreen', 'keyYellow', 'keyBlue', 'backHidesApp']
    },
    { title: { en: 'Display', fr: 'Affichage' }, names: ['maxVideoResolution'] },
    { title: { en: 'Advanced', fr: 'Avancé' }, names: ['externalLinks', 'debug'] }
];

const isToggle = (name: SettingName): name is ToggleName => Object.prototype.hasOwnProperty.call(TOGGLES, name);

// The values written this session: a localStorage that cannot write keeps them until the restart
const settingValues = new Map<string, string>();

function readValue(key: string): string | null {
    return readStorage(key) ?? settingValues.get(key) ?? null;
}

function writeValue(key: string, value: string): void {
    settingValues.set(key, value);
    writeStorage(key, value);
}

// Read where they are used: a change applies at once, unless its description says otherwise
function readSetting(name: ToggleName): boolean {
    const setting = TOGGLES[name];
    const value = readValue(setting.key);
    if (value === 'true') return true;
    if (value === 'false') return false;
    return setting.defaultValue;
}

function readChoice<N extends ChoiceName>(name: N): ChoiceValues[N] {
    const choice: Choice<string> = CHOICES[name];
    const value = readValue(choice.key);
    return (choice.values.some(([known]) => known === value) ? value : choice.defaultValue) as ChoiceValues[N];
}

function writeSetting(name: ToggleName, value: boolean): void {
    writeValue(TOGGLES[name].key, String(value));
    if (name === 'debug') DEBUG = value;
    debugLog('Tizen setting', name, value);
    // A playback that goes on (audio) blocks the screen saver, or not, at once
    if (name === 'blockScreenSaver') refreshScreenSaver();
}

function writeChoice(name: ChoiceName, value: string): void {
    writeValue(CHOICES[name].key, value);
    debugLog('Tizen setting', name, value);
}

// The language of jellyfin-web (its lang attribute), else of the TV
function settingsLanguage(): SettingsLanguage {
    const lang = document.documentElement.getAttribute('lang') || navigator.language || '';
    return /^fr/i.test(lang) ? 'fr' : 'en';
}

const SETTINGS_TEXT: Record<SettingsLanguage, { title: string; close: string }> = {
    en: { title: 'Tizen settings', close: 'Close' },
    fr: { title: 'Paramètres Tizen', close: 'Fermer' }
};

// --- About ----------------------------------------------------------------------------------------

const NOT_AVAILABLE = '—';

const ABOUT_TEXT: Record<SettingsLanguage, { title: string; yes: string; no: string }> = {
    en: { title: 'About', yes: 'Yes', no: 'No' },
    fr: { title: 'À propos', yes: 'Oui', no: 'Non' }
};

// Not getPanelScale: Full HD there is also "unknown"
function getPanelName(): string | undefined {
    return getProductInfo((productinfo) => (productinfo.is8KPanelSupported?.() ? '8K'
        : productinfo.isUdPanelSupported?.() ? '4K UHD'
            : productinfo.isUdPanelSupported ? 'Full HD' : undefined));
}

// A value of the TV, or NOT_AVAILABLE when its API is missing or fails
function aboutValue(read: () => string | undefined): string {
    try {
        return read() || NOT_AVAILABLE;
    } catch (error) {
        debugLog('Tizen settings: no about value', error);
        return NOT_AVAILABLE;
    }
}

function getHdrSupport(): boolean | undefined {
    const avinfo = typeof webapis !== 'undefined' ? webapis?.avinfo : undefined;
    return avinfo?.isHdrTvSupport?.();
}

function aboutRows(lang: SettingsLanguage): [label: Label, value: string][] {
    const text = ABOUT_TEXT[lang];
    const userAgent = (pattern: RegExp): string | undefined => pattern.exec(navigator.userAgent)?.[1];
    const resolution = systeminfo ? `${systeminfo.resolutionWidth} × ${systeminfo.resolutionHeight}` : '';
    return [
        // The placeholder of getAppVersion is not a version
        [{ en: 'App version', fr: "Version de l'application" }, aboutValue(() => (AppInfo.appVersion === '0.0.0' ? undefined : AppInfo.appVersion))],
        [{ en: 'Tizen', fr: 'Tizen' }, aboutValue(() => userAgent(/Tizen (\d+(?:\.\d+)?)/))],
        [{ en: 'Chromium', fr: 'Chromium' }, aboutValue(() => userAgent(/\b(\d+\.\d+\.\d+\.\d+)\b/))],
        [{ en: 'TV model', fr: 'Modèle de TV' }, aboutValue(getModel)],
        // The panel is only known with the product info, its resolution after AppHost.init
        [{ en: 'Panel', fr: 'Écran' }, aboutValue(() => [getPanelName(), resolution].filter(Boolean).join(', '))],
        [{ en: 'HDR', fr: 'HDR' }, aboutValue(() => {
            const hdr = getHdrSupport();
            return hdr === undefined ? undefined : hdr ? text.yes : text.no;
        })],
        [{ en: 'Device id', fr: "Identifiant de l'appareil" }, aboutValue(() => (AppInfo.deviceId ? AppInfo.deviceId.slice(0, 8) + '…' : undefined))]
    ];
}

const escapeHtml = (value: string): string => value.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

// --- The entry in the Settings menu ---------------------------------------------------------------

// The React page of jellyfin-web (user/settings): its first section lists the preferences of the
// user (Profile, Display, Home, Playback, Subtitles...), each a LinkButton (a.emby-button)
const PREFERENCES_PAGE_ID = 'myPreferencesMenuPage';
const SETTINGS_ENTRY_CLASS = 'lnkTizenSettings';

// jellyfin-web dispatches viewshow on the page element when it is shown (Page component)
function onViewShow(e: Event): void {
    const page = e.target;
    if (!(page instanceof HTMLElement) || page.id !== PREFERENCES_PAGE_ID) return;
    addSettingsEntry(page);
}

function addSettingsEntry(page: HTMLElement): void {
    // Shown again: the entry is there already
    if (page.querySelector('.' + SETTINGS_ENTRY_CLASS)) return;

    const section = page.querySelector('.verticalSection');
    if (!section?.querySelector('a.listItem-border')) {
        debugLog('Tizen settings: no preferences list in the Settings page');
        return;
    }

    // The markup of the native entries (LinkButton, show-focus on TV)
    const entry = document.createElement('a');
    entry.className = 'emby-button listItem-border show-focus ' + SETTINGS_ENTRY_CLASS;
    entry.setAttribute('href', '#');
    entry.setAttribute('style', 'display:block;margin:0;padding:0');
    entry.innerHTML = '<div class="listItem">'
        + '<span class="material-icons listItemIcon listItemIcon-transparent settings_remote" aria-hidden="true"></span>'
        + '<div class="listItemBody"><div class="listItemBodyText">Tizen</div></div>'
        + '</div>';
    entry.addEventListener('click', (click) => {
        // Not the # link: jellyfin-web would navigate
        click.preventDefault();
        click.stopPropagation();
        openSettingsDialog(entry);
    });
    section.append(entry);
}

// --- The dialog -----------------------------------------------------------------------------------

interface SettingsDialog {
    backdrop: HTMLElement;
    container: HTMLElement;
    opener: HTMLElement;
    lang: SettingsLanguage;
}

let settingsDialog: SettingsDialog | null = null;

const KEY_LEFT = 37;
const KEY_UP = 38;
const KEY_RIGHT = 39;
const KEY_DOWN = 40;
const KEY_ENTER = 13;
const KEY_ESCAPE = 27;

const CHOICE_CLASS = 'tizenSettingsChoice';

function toggleOption(name: ToggleName, lang: SettingsLanguage): string {
    const setting = TOGGLES[name];
    return '<div class="checkboxContainer checkboxContainer-withDescription">'
        + '<label class="emby-checkbox-label">'
        + `<input type="checkbox" class="emby-checkbox" data-setting="${name}">`
        + `<span class="checkboxLabel">${setting.label[lang]}</span>`
        + '<span class="checkboxOutline">'
        + '<span class="material-icons checkboxIcon checkboxIcon-checked check" aria-hidden="true"></span>'
        + '<span class="material-icons checkboxIcon checkboxIcon-unchecked" aria-hidden="true"></span>'
        + '</span></label>'
        + `<div class="fieldDescription checkboxFieldDescription">${setting.description[lang]}</div>`
        + '</div>';
}

// A selector: Left and Right (or Enter, or a click) go through its values
function choiceOption(name: ChoiceName, lang: SettingsLanguage): string {
    const choice: Choice<string> = CHOICES[name];
    return '<div class="tizenSettingsChoiceContainer">'
        + `<button type="button" class="${CHOICE_CLASS}" data-setting="${name}">`
        + `<span class="tizenSettingsChoiceLabel">${choice.label[lang]}</span>`
        + '<span class="tizenSettingsChoiceValue"></span></button>'
        + (choice.description ? `<div class="fieldDescription">${choice.description[lang]}</div>` : '')
        + '</div>';
}

function showChoice(button: HTMLElement, lang: SettingsLanguage): void {
    const name = button.dataset.setting as ChoiceName;
    const choice: Choice<string> = CHOICES[name];
    const value = readChoice(name);
    const label = choice.values.find(([known]) => known === value)?.[1][lang] ?? value;
    const shown = button.querySelector('.tizenSettingsChoiceValue');
    if (shown) shown.textContent = '‹ ' + label + ' ›';
}

function cycleChoice(button: HTMLElement, step: number, lang: SettingsLanguage): void {
    const name = button.dataset.setting as ChoiceName;
    const values = (CHOICES[name] as Choice<string>).values.map(([value]) => value);
    const index = values.indexOf(readChoice(name));
    // Round: after the last value comes the first one
    writeChoice(name, values[(index + step + values.length) % values.length]!);
    showChoice(button, lang);
}

function aboutSection(lang: SettingsLanguage): string {
    return `<h2 class="sectionTitle tizenSettingsSection">${ABOUT_TEXT[lang].title}</h2>`
        + '<div class="tizenSettingsAbout">'
        + aboutRows(lang).map(([label, value]) => '<div class="tizenSettingsAboutRow">'
            + `<span class="tizenSettingsAboutLabel">${label[lang]}</span>`
            + `<span class="tizenSettingsAboutValue">${escapeHtml(value)}</span></div>`).join('')
        + '</div>';
}

const SETTINGS_STYLE = '<style>'
    + '.tizenSettingsDialog .emby-checkbox-label:focus-within,.tizenSettingsDialog .tizenSettingsClose:focus,.tizenSettingsDialog .tizenSettingsChoice:focus'
    + '{background-color:rgba(255,255,255,.15)}'
    + '.tizenSettingsChoice{display:flex;justify-content:space-between;width:100%;padding:.6em .5em;border:0;background:transparent;color:inherit;font:inherit;text-align:left}'
    + '.tizenSettingsChoiceValue{margin-left:1em;white-space:nowrap}'
    + '.tizenSettingsChoiceContainer{margin-bottom:1.2em}'
    + '.tizenSettingsSection{margin:1em 0 .5em}'
    + '.tizenSettingsAboutRow{display:flex;justify-content:space-between;padding:.25em .5em}'
    + '.tizenSettingsAboutValue{margin-left:1em;opacity:.8}'
    + '</style>';

// Plain DOM with the classes of the jellyfin-web dialogs and checkboxes (their styles only): the
// keys are handled by onSettingsKeyDown
function openSettingsDialog(opener: HTMLElement): void {
    if (settingsDialog) return;
    const lang = settingsLanguage();
    const text = SETTINGS_TEXT[lang];

    const sections = SETTINGS_SECTIONS.map((section) => `<h2 class="sectionTitle tizenSettingsSection">${section.title[lang]}</h2>`
        + (section.note ? `<div class="fieldDescription tizenSettingsNote">${section.note[lang]}</div>` : '')
        + section.names.map((name) => (isToggle(name) ? toggleOption(name, lang) : choiceOption(name, lang))).join('')).join('');

    const backdrop = document.createElement('div');
    backdrop.className = 'dialogBackdrop dialogBackdropOpened tizenSettingsBackdrop';
    const container = document.createElement('div');
    container.className = 'dialogContainer tizenSettings';
    container.innerHTML = SETTINGS_STYLE
        + '<div class="focuscontainer dialog formDialog opened tizenSettingsDialog" role="dialog" aria-modal="true"'
        + ' style="width:90%;max-width:50em;max-height:90%;overflow-y:auto">'
        + `<div class="formDialogHeader"><h3 class="formDialogHeaderTitle" style="margin:1em 1.5em 0">${text.title}</h3></div>`
        + '<div class="formDialogContent"><div class="dialogContentInner" style="padding:1em 1.5em">'
        + sections
        + aboutSection(lang)
        + `<button type="button" class="raised button-cancel block emby-button tizenSettingsClose">${text.close}</button>`
        + '</div></div></div>';

    for (const input of Array.from(container.querySelectorAll<HTMLInputElement>('input[data-setting]'))) {
        const name = input.dataset.setting as ToggleName;
        input.checked = readSetting(name);
        // A pointer click toggles the checkbox itself
        input.addEventListener('change', () => writeSetting(name, input.checked));
    }
    for (const button of Array.from(container.querySelectorAll<HTMLElement>('.' + CHOICE_CLASS))) {
        showChoice(button, lang);
        button.addEventListener('click', () => cycleChoice(button, 1, lang));
    }
    container.querySelector('.tizenSettingsClose')?.addEventListener('click', closeSettingsDialog);

    document.body.append(backdrop, container);
    settingsDialog = { backdrop, container, opener, lang };
    focusSettingsItem(container.querySelector<HTMLElement>('input, button'));
}

// The dialog scrolls (max-height): the focused option is brought into view
function focusSettingsItem(item: HTMLElement | null | undefined): void {
    if (!item) return;
    item.focus();
    item.scrollIntoView({ block: 'nearest' });
}

function closeSettingsDialog(): void {
    const dialog = settingsDialog;
    if (!dialog) return;
    settingsDialog = null;
    dialog.container.remove();
    dialog.backdrop.remove();
    dialog.opener.focus();
}

// Every key while the dialog is open: Up and Down move the focus, Left and Right change a selector,
// Enter toggles, changes or closes, Back and Escape close; none goes to jellyfin-web or to
// src/keys.ts (Back would leave the page)
function onSettingsKeyDown(e: KeyboardEvent): void {
    const dialog = settingsDialog;
    if (!dialog) return;
    e.preventDefault();
    e.stopImmediatePropagation();

    const items = Array.from(dialog.container.querySelectorAll<HTMLElement>('input, button'));
    const index = items.indexOf(document.activeElement as HTMLElement);
    const focused = items[index];
    const choice = focused?.classList.contains(CHOICE_CLASS) ? focused : undefined;

    const key = e.keyCode;
    if (key === KEY_UP) {
        // The first option from the top, or from outside the dialog
        focusSettingsItem(items[Math.max(index - 1, 0)]);
    } else if (key === KEY_DOWN) {
        // None after Close: the focus stays there
        focusSettingsItem(items[index + 1]);
    } else if (key === KEY_LEFT || key === KEY_RIGHT) {
        // On a checkbox or Close: nothing
        if (choice) cycleChoice(choice, key === KEY_RIGHT ? 1 : -1, dialog.lang);
    } else if (key === KEY_ENTER) {
        if (focused instanceof HTMLInputElement) {
            focused.checked = !focused.checked;
            writeSetting(focused.dataset.setting as ToggleName, focused.checked);
        } else if (choice) {
            cycleChoice(choice, 1, dialog.lang);
        } else if (focused) {
            closeSettingsDialog();
        }
    } else if (key === KEY_BACK || key === KEY_ESCAPE) {
        closeSettingsDialog();
    }
    // The other keys: nothing
}

function installSettings(): void {
    document.addEventListener('viewshow', onViewShow, true);
    // Installed before src/keys.ts: an open dialog takes the keys first
    window.addEventListener('keydown', onSettingsKeyDown, true);
}
