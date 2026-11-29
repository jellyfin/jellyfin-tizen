// Remote control

// A Back key this recent made jellyfin-web exit from its home screen (see AppHost.exit and the
// keydown handler below)
const BACK_EXIT_WINDOW = 1000;
let lastBackAt = 0;

// Keys delivered to the app instead of the TV
const Keys = [
    'MediaPlay',
    'MediaPause',
    'MediaPlayPause',
    'MediaStop',
    'MediaTrackPrevious',
    'MediaTrackNext',
    'MediaRewind',
    'MediaFastForward',
    'ChannelUp',
    'ChannelDown',
    'ColorF0Red',
    'ColorF1Green',
    'ColorF2Yellow',
    'ColorF3Blue',
    'Info',
    'Caption',
    'MTS',
    '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'
];

// Runs once: installKeys only calls it again at 'load' when it threw here, before any key
function registerKeys(): void {
    const input = tizen.tvinputdevice;
    if (!input) throw new Error('No tizen.tvinputdevice');

    const registerEach = (): void => {
        for (const key of Keys) {
            try {
                input.registerKey(key);
            } catch (error) {
                console.warn(`Cannot register key ${key}`, error);
            }
        }
    };

    if (input.registerKeyBatch) {
        try {
            input.registerKeyBatch(Keys, undefined, registerEach);
            return;
        } catch (error) {
            console.warn('registerKeyBatch failed', error);
        }
    }

    registerEach();
}

const KEY_PAUSE = 19;
const KEY_CHANNEL_UP = 427;
const KEY_CHANNEL_DOWN = 428;
const KEY_IME_DONE = 65376;
const KEY_IME_CANCEL = 65385;
const KEY_BACK = 10009;
const KEY_RED = 403;
const KEY_GREEN = 404;
const KEY_YELLOW = 405;
const KEY_BLUE = 406;
const KEY_INFO = 457;
const KEY_CAPTION = 10221;
const KEY_MTS = 10195;

// Actions of the remote keys jellyfin-web has no use for: the colour keys have the one of the Tizen
// settings (src/settings.ts), CC and MTS always the subtitles and the audio track
type OsdAction = 'subtitles' | 'audio' | 'settings' | 'previousChapter' | 'nextChapter';
type ColourKeyAction = OsdAction | 'osd' | 'search' | 'none';

// Video player buttons of the actions (hidden by jellyfin-web when there is nothing to choose)
const OsdButtons: Record<OsdAction, string> = {
    subtitles: '.btnSubtitles',
    audio: '.btnAudio',
    settings: '.btnVideoOsdSettings',
    previousChapter: '.btnPreviousChapter',
    nextChapter: '.btnNextChapter'
};

// The other actions: the KeyboardEvent.code jellyfin-web knows for them
const ActionCodes: Record<'osd' | 'search', string> = {
    osd: 'ArrowUp', // shows the video OSD
    search: 'Find'
};

const ColourKeys: Record<number, 'keyRed' | 'keyGreen' | 'keyYellow' | 'keyBlue'> = {
    [KEY_RED]: 'keyRed',
    [KEY_GREEN]: 'keyGreen',
    [KEY_YELLOW]: 'keyYellow',
    [KEY_BLUE]: 'keyBlue'
};

// Read at each key: a change of the settings applies at once
function getKeyAction(keyCode: number): ColourKeyAction | undefined {
    if (keyCode === KEY_CAPTION) return 'subtitles';
    if (keyCode === KEY_MTS) return 'audio';
    const setting = ColourKeys[keyCode];
    return setting ? readChoice(setting) : undefined;
}

const isOsdAction = (action: ColourKeyAction): action is OsdAction => Object.prototype.hasOwnProperty.call(OsdButtons, action);

// Tizen key codes that jellyfin-web does not know: re-dispatched with the KeyboardEvent.code
// jellyfin-web falls back to (keyboardNavigation getKeyName)
const KeyCodes: Record<number, string> = {
    [KEY_PAUSE]: 'Pause',
    [KEY_CHANNEL_UP]: 'MediaTrackNext',
    [KEY_CHANNEL_DOWN]: 'MediaTrackPrevious',
    [KEY_INFO]: ActionCodes.osd,
    // Seek to N*10% in the video OSD
    ...Object.fromEntries(Array.from({ length: 10 }, (_, digit) => [48 + digit, `Digit${digit}`]))
};


function isTextInput(element: Element | null): element is HTMLInputElement | HTMLTextAreaElement {
    return element instanceof HTMLTextAreaElement
        || (element instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'range', 'submit'].includes(element.type));
}

function isVideoPage(): boolean {
    return location.hash.replace(/^#/, '').split('?')[0] === '/video';
}

function isDialogOpen(): boolean {
    return !!document.querySelector('.dialogContainer .dialog.opened');
}

function onKeyDown(e: KeyboardEvent): void {
    if (!e.isTrusted) return;

    const target = document.activeElement;

    // Samsung virtual keyboard Done/Cancel: leave the field and give the focus back to the page
    if ((e.keyCode === KEY_IME_DONE || e.keyCode === KEY_IME_CANCEL) && isTextInput(target)) {
        e.preventDefault();
        target.blur();
        document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowDown', key: 'ArrowDown', bubbles: true, cancelable: true }));
        return;
    }

    if (e.keyCode === KEY_BACK) lastBackAt = Date.now();

    const action = getKeyAction(e.keyCode);
    // None: the key goes to jellyfin-web as it is
    if (action === 'none') return;

    if (action && isOsdAction(action)) {
        if (!isVideoPage() || isDialogOpen() || isTextInput(target)) return;
        const element = document.querySelector<HTMLElement>(OsdButtons[action]);
        if (element && !element.classList.contains('hide')) {
            e.preventDefault();
            e.stopImmediatePropagation();
            element.click();
        }
        return;
    }

    const code = action ? ActionCodes[action] : KeyCodes[e.keyCode];
    if (!code || e.code === code) return;

    // Digits, Channel +/-, Info and the OSD action only drive the video player: elsewhere (dialogs,
    // other pages) they keep their default behavior; Pause and the search work on every page, and
    // text fields keep every key but Pause
    if (e.keyCode !== KEY_PAUSE && isTextInput(target)) return;
    if (e.keyCode !== KEY_PAUSE && action !== 'search' && (!isVideoPage() || isDialogOpen())) return;

    e.preventDefault();
    e.stopImmediatePropagation();

    (target || document.body).dispatchEvent(new KeyboardEvent('keydown', {
        code,
        key: code,
        repeat: e.repeat,
        bubbles: true,
        cancelable: true
    }));
}

function installKeys(): void {
    window.addEventListener('keydown', onKeyDown, true);

    // Registered at once: keys pressed before 'load' must not go to the TV
    try {
        registerKeys();
    } catch (error) {
        console.warn('Cannot register the keys yet, retrying at load', error);
        window.addEventListener('load', () => {
            try {
                registerKeys();
            } catch (retryError) {
                console.error('Cannot register the keys', retryError);
            }
        });
    }
}
