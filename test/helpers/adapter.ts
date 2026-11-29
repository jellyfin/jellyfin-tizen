/**
 * Runs the built adapter (www/tizen.js) in a VM context, the way a Samsung TV runs it:
 * - a real DOM (linkedom), with the event dispatch of the browsers (capture, target and bubble
 *   phases, stopPropagation and stopImmediatePropagation, once), focus and visibility;
 * - fakes for what linkedom has not or what Tizen adds: tizen, webapis, media elements,
 *   localStorage, timers and the clock (deterministic: they only move with the test);
 * - the globals of the TV browser only: a Tizen 7 TV (Chromium 94) has no URL.canParse,
 *   structuredClone or Array.prototype.findLast, so neither has the adapter here
 *   (test/fixtures/chromium.ts). What the harness gives the adapter comes from its realm (arrays,
 *   buffers, NodeLists: see Adapter.inRealm), or hides the newer APIs too (URLSearchParams size,
 *   :has() selectors).
 * npm test builds www/tizen.js first (npm run adapter).
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach } from 'node:test';
import vm from 'node:vm';
import { Element, EventTarget, HTMLAnchorElement, HTMLButtonElement, HTMLElement, HTMLInputElement, HTMLTextAreaElement, Node, parseHTML } from 'linkedom';
import { LATER_APIS, sinceChromium } from '../fixtures/chromium.ts';

// --- TV browsers ----------------------------------------------------------------------------------

export const TIZEN_10 = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 10.0) AppleWebKit/537.36 (KHTML, like Gecko) 130.0.6723.58/10.0 TV Safari/537.36';
export const TIZEN_9 = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 9.0) AppleWebKit/537.36 (KHTML, like Gecko) 120.0.6099.5/9.0 TV Safari/537.36';
export const TIZEN_8 = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 8.0) AppleWebKit/537.36 (KHTML, like Gecko) 108.0.5359.1/8.0 TV Safari/537.36';
/** The oldest supported TV (config.xml required_version 7.0) */
export const TIZEN_7 = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) AppleWebKit/537.36 (KHTML, like Gecko) 94.0.4606.31/7.0 TV Safari/537.36';

/** The built adapter; TIZEN_ADAPTER=<file> runs the tests on another build of it */
export const ADAPTER = process.env.TIZEN_ADAPTER ? pathToFileURL(process.env.TIZEN_ADAPTER) : new URL('../../www/tizen.js', import.meta.url);

/** Why a built adapter would test an older adapter than its sources (missing, or older than one), or '' */
export function staleAdapter(adapter: URL, srcDir: URL): string {
    const built = statSync(adapter, { throwIfNoEntry: false });
    if (!built) return fileURLToPath(adapter) + ' is missing';
    const newer = readdirSync(srcDir).filter((name) => name.endsWith('.ts') && statSync(new URL(name, srcDir)).mtimeMs > built.mtimeMs);
    return newer.length ? fileURLToPath(adapter) + ' is older than ' + newer.join(', ') : '';
}

// Fail fast rather than test the previous adapter: npm test builds www/tizen.js first
if (!process.env.TIZEN_ADAPTER) {
    const stale = staleAdapter(ADAPTER, new URL('../../src/', import.meta.url));
    if (stale) throw new Error(stale + ': run npm run adapter (npm test builds it)');
}

/** Chromium major version of a Tizen user agent ("... 94.0.4606.31/7.0 TV ...") */
export function chromiumVersion(userAgent: string): number {
    const version = /\b(\d+)\.\d+\.\d+\.\d+\/\d/.exec(userAgent)?.[1];
    if (!version) throw new Error('No Chromium version in the user agent: ' + userAgent);
    return Number(version);
}

/**
 * Removes from the adapter realm the APIs of test/fixtures/chromium.ts the TV does not have yet:
 * deleted, or hidden (undefined) when inherited from the Node.js realm (URL, URLSearchParams)
 */
function removeLaterApis(context: vm.Context, chromium: number): void {
    const paths = LATER_APIS.filter(({ since }) => chromium < since).flatMap(({ remove }) => remove ?? []);
    const remove = vm.runInContext(`(paths) => {
        for (const path of paths) {
            const names = path.split('.');
            const name = names.pop();
            let owner = globalThis;
            for (const part of names) owner = owner && (part === 'TypedArray' ? Object.getPrototypeOf(Int8Array) : owner[part]);
            if (!owner) continue;
            delete owner[name];
            if (name in owner) Object.defineProperty(owner, name, { value: undefined, configurable: true });
        }
    }`, context) as (paths: string[]) => void;
    remove(paths);
}

// --- Events ---------------------------------------------------------------------------------------

const NONE = 0;
const CAPTURING_PHASE = 1;
const AT_TARGET = 2;
const BUBBLING_PHASE = 3;

export interface FakeEventInit {
    bubbles?: boolean;
    cancelable?: boolean;
}

/** Event of the adapter realm (linkedom's ignores cancelable and has no isTrusted) */
export class FakeEvent {
    static readonly NONE = NONE;
    static readonly CAPTURING_PHASE = CAPTURING_PHASE;
    static readonly AT_TARGET = AT_TARGET;
    static readonly BUBBLING_PHASE = BUBBLING_PHASE;

    readonly type: string;
    readonly bubbles: boolean;
    readonly cancelable: boolean;
    defaultPrevented = false;
    target: unknown = null;
    currentTarget: unknown = null;
    eventPhase = NONE;
    // Names of linkedom: its own events (click, blur) go through the same dispatch
    cancelBubble = false;
    _stopImmediatePropagationFlag = false;
    #trusted = false;

    constructor(type: string, init: FakeEventInit = {}) {
        this.type = type;
        this.bubbles = !!init.bubbles;
        this.cancelable = !!init.cancelable;
    }

    /** true for the events of the platform (a remote key), false for the ones a script creates */
    get isTrusted(): boolean {
        return this.#trusted;
    }

    preventDefault(): void {
        if (this.cancelable) this.defaultPrevented = true;
    }

    stopPropagation(): void {
        this.cancelBubble = true;
    }

    stopImmediatePropagation(): void {
        this.cancelBubble = true;
        this._stopImmediatePropagationFlag = true;
    }

    /** Marks an event as sent by the platform */
    static trusted<T extends FakeEvent>(event: T): T {
        event.#trusted = true;
        return event;
    }
}

export interface FakeKeyboardEventInit extends FakeEventInit {
    code?: string;
    key?: string;
    keyCode?: number;
    repeat?: boolean;
}

export class FakeKeyboardEvent extends FakeEvent {
    readonly code: string;
    readonly key: string;
    readonly keyCode: number;
    readonly repeat: boolean;

    constructor(type: string, init: FakeKeyboardEventInit = {}) {
        super(type, init);
        this.code = init.code ?? '';
        this.key = init.key ?? '';
        this.keyCode = init.keyCode ?? 0;
        this.repeat = !!init.repeat;
    }
}

type Listener = ((event: FakeEvent) => void) | { handleEvent(event: FakeEvent): void };
type ListenerOptions = boolean | { capture?: boolean; once?: boolean; passive?: boolean } | undefined;
interface Registration { listener: Listener; capture: boolean; once: boolean; removed: boolean }

/** What a dispatch needs of an event: FakeEvent, or one that linkedom creates itself */
interface DispatchedEvent {
    type: string;
    bubbles: boolean;
    defaultPrevented: boolean;
    target: unknown;
    currentTarget: unknown;
    eventPhase: number;
    cancelBubble: boolean;
    _stopImmediatePropagationFlag: boolean;
}

interface LinkedomTarget {
    _getParent?(): LinkedomTarget | null;
    ownerDocument?: object | null;
}

const registrations = new WeakMap<object, Map<string, Registration[]>>();
/** Exceptions of the listeners, by document and window: a browser reports them and goes on */
const errorSinks = new WeakMap<object, unknown[]>();

const isCapture = (options: ListenerOptions): boolean => typeof options === 'boolean' ? options : !!options?.capture;

function invoke(event: DispatchedEvent, node: LinkedomTarget, phase: number, capture: boolean | null, errors: unknown[]): void {
    const list = registrations.get(node)?.get(event.type);
    if (!list) return;
    event.currentTarget = node;
    event.eventPhase = phase;
    for (const registration of [...list]) {
        if (registration.removed || (capture !== null && registration.capture !== capture)) continue;
        if (registration.once) removeRegistration(node, event.type, registration);
        try {
            const { listener } = registration;
            if (typeof listener === 'function') listener.call(node, event as FakeEvent);
            else listener.handleEvent(event as FakeEvent);
        } catch (error) {
            errors.push(error);
        }
        if (event._stopImmediatePropagationFlag) return;
    }
}

function removeRegistration(node: object, type: string, registration: Registration): void {
    registration.removed = true;
    const list = registrations.get(node)?.get(type);
    if (list) list.splice(list.indexOf(registration), 1);
}

// The event dispatch of linkedom has no capture phase (a capture listener of the document misses
// the media events, which do not bubble): replaced by the one of the DOM specification
const eventTarget = EventTarget.prototype as unknown as Record<string, unknown>;
eventTarget.addEventListener = function (this: object, type: string, listener: Listener | null, options?: ListenerOptions): void {
    if (!listener) return;
    const byType = registrations.get(this) ?? new Map<string, Registration[]>();
    registrations.set(this, byType);
    const list = byType.get(type) ?? [];
    byType.set(type, list);
    const capture = isCapture(options);
    if (list.some((registration) => registration.listener === listener && registration.capture === capture)) return;
    list.push({ listener, capture, once: typeof options === 'object' && !!options.once, removed: false });
};
eventTarget.removeEventListener = function (this: object, type: string, listener: Listener | null, options?: ListenerOptions): void {
    const capture = isCapture(options);
    const registration = registrations.get(this)?.get(type)?.find((registered) => registered.listener === listener && registered.capture === capture);
    if (registration) removeRegistration(this, type, registration);
};
eventTarget.dispatchEvent = function (this: LinkedomTarget, event: DispatchedEvent): boolean {
    const path: LinkedomTarget[] = [];
    for (let node: LinkedomTarget | null | undefined = this; node; node = node._getParent?.()) path.push(node);
    const errors: unknown[] = [];
    event.target = this;

    for (let i = path.length - 1; i > 0 && !event.cancelBubble; i--) invoke(event, path[i]!, CAPTURING_PHASE, true, errors);
    if (!event.cancelBubble) invoke(event, this, AT_TARGET, true, errors);
    if (!event.cancelBubble) invoke(event, this, AT_TARGET, false, errors);
    if (event.bubbles) {
        for (let i = 1; i < path.length && !event.cancelBubble; i++) invoke(event, path[i]!, BUBBLING_PHASE, false, errors);
    }

    event.currentTarget = null;
    event.eventPhase = NONE;
    if (errors.length) {
        const sink = errorSinks.get(this.ownerDocument ?? this) ?? errorSinks.get(path[path.length - 1]!);
        if (!sink) throw errors[0];
        sink.push(...errors);
    }
    return !event.defaultPrevented;
};

// Focus: linkedom only fires the events, document.activeElement follows them here
const focused = new WeakMap<object, object>();
const htmlElement = HTMLElement.prototype as unknown as Record<string, unknown>;
htmlElement.focus = function (this: DomElement): void {
    focused.set(this.ownerDocument, this);
    this.dispatchEvent(new FakeEvent('focus'));
};
// The scrolls asked by the adapter, by document (linkedom has no layout)
const scrolls = new WeakMap<object, DomElement[]>();
htmlElement.scrollIntoView = function (this: DomElement): void {
    scrolls.get(this.ownerDocument)?.push(this);
};
htmlElement.blur = function (this: DomElement): void {
    if (focused.get(this.ownerDocument) !== this) return;
    focused.delete(this.ownerDocument);
    this.dispatchEvent(new FakeEvent('blur'));
};

// The documents of the adapters: what the TV browser of each has (see loadAdapter)
interface TvPage {
    chromium: number;
    /** A NodeList of the adapter realm (linkedom's is an Array of the Node.js realm, with toSorted, with...) */
    nodeList(nodes: readonly unknown[]): unknown;
    /** Turns the media elements a parser created into fakes */
    upgradeMedia(root: object): void;
}
const tvPages = new WeakMap<object, TvPage>();
// A document is its own owner; Document.querySelectorAll calls the one of ParentNode on a stand-in
// that has the ownerDocument
const tvPageOf = (node: { ownerDocument?: object | null }): TvPage | undefined => tvPages.get(node.ownerDocument ?? node);

function checkSelectors(page: TvPage | undefined, selectors: unknown): void {
    if (page && page.chromium < sinceChromium(':has() selectors') && /:has\(/i.test(String(selectors))) {
        throw new SyntaxError(`'${String(selectors)}' is not a valid selector (:has() is Chromium ${sinceChromium(':has() selectors')}+)`);
    }
}

/** The prototype of the chain of an object that defines a member */
function ownerOf(object: object, name: string): Record<string, unknown> {
    for (let proto: object | null = object; proto; proto = Object.getPrototypeOf(proto)) {
        if (Object.hasOwn(proto, name)) return proto as Record<string, unknown>;
    }
    throw new Error('linkedom has no ' + name);
}

type Method = (this: { ownerDocument?: object | null }, ...args: unknown[]) => unknown;
{
    const sample = parseHTML('<!DOCTYPE html><html><body><div></div></body></html>').document as unknown as { body: { firstChild: object } };
    const element = sample.body.firstChild;
    // ParentNode (elements, and documents through it), then Element
    const parentNode = ownerOf(element, 'querySelectorAll');
    const wrap = (owner: Record<string, unknown>, name: string, result: (page: TvPage, value: unknown) => unknown = (_, value) => value): void => {
        const original = owner[name] as Method;
        owner[name] = function (this: { ownerDocument?: object | null }, selectors: unknown, ...rest: unknown[]): unknown {
            const page = tvPageOf(this);
            checkSelectors(page, selectors);
            const value = original.call(this, selectors, ...rest);
            return page ? result(page, value) : value;
        };
    };
    wrap(parentNode, 'querySelector');
    wrap(parentNode, 'querySelectorAll', (page, nodes) => page.nodeList(nodes as unknown[]));
    wrap(ownerOf(element, 'closest'), 'closest');
    wrap(ownerOf(element, 'matches'), 'matches');

    // The HTML parser of linkedom creates its own media elements: they become fakes
    const elementProto = ownerOf(element, 'innerHTML');
    for (const name of ['innerHTML', 'outerHTML']) {
        const descriptor = Object.getOwnPropertyDescriptor(ownerOf(element, name), name)!;
        Object.defineProperty(ownerOf(element, name), name, {
            ...descriptor,
            set(this: { parentNode: object | null; ownerDocument: object }, html: string) {
                const parent = this.parentNode;
                descriptor.set!.call(this, html);
                tvPageOf(this)?.upgradeMedia(name === 'innerHTML' ? this : parent ?? this.ownerDocument);
            }
        });
    }
    const insertAdjacentHTML = elementProto.insertAdjacentHTML as Method;
    elementProto.insertAdjacentHTML = function (this: { parentNode: object | null; ownerDocument: object }, ...args: unknown[]): unknown {
        const value = insertAdjacentHTML.apply(this, args);
        tvPageOf(this)?.upgradeMedia(this.parentNode ?? this);
        return value;
    };
}

// input.type as the browsers give it: lowercase, and 'text' for a missing or unknown type
const INPUT_TYPES = new Set(['button', 'checkbox', 'color', 'date', 'datetime-local', 'email', 'file', 'hidden', 'image', 'month', 'number',
    'password', 'radio', 'range', 'reset', 'search', 'submit', 'tel', 'text', 'time', 'url', 'week']);
Object.defineProperty(HTMLInputElement.prototype, 'type', {
    configurable: true,
    get(this: DomElement): string {
        const type = (this.getAttribute('type') ?? '').toLowerCase();
        return INPUT_TYPES.has(type) ? type : 'text';
    },
    set(this: DomElement, type: string) {
        this.setAttribute('type', String(type));
    }
});

// --- DOM types (the tests have no DOM lib) ------------------------------------------------------

export interface DomTarget {
    addEventListener(type: string, listener: (event: FakeEvent) => void, options?: ListenerOptions): void;
    removeEventListener(type: string, listener: (event: FakeEvent) => void, options?: ListenerOptions): void;
    dispatchEvent(event: FakeEvent): boolean;
}

export interface DomElement extends DomTarget {
    readonly ownerDocument: DomDocument;
    readonly localName: string;
    readonly isConnected: boolean;
    readonly classList: { add(...names: string[]): void; remove(...names: string[]): void; contains(name: string): boolean };
    readonly dataset: Record<string, string | undefined>;
    innerHTML: string;
    insertAdjacentHTML(position: 'beforebegin' | 'afterbegin' | 'beforeend' | 'afterend', html: string): void;
    getAttribute(name: string): string | null;
    setAttribute(name: string, value: string): void;
    querySelector(selector: string): DomElement | null;
    closest(selector: string): DomElement | null;
    append(...nodes: DomElement[]): void;
    remove(): void;
    click(): void;
    focus(): void;
    textContent: string | null;
    blur(): void;
}

export interface DomDocument extends DomTarget {
    readonly body: DomElement;
    readonly activeElement: DomElement | null;
    readonly hidden: boolean;
    readonly visibilityState: 'visible' | 'hidden';
    querySelector(selector: string): DomElement | null;
    querySelectorAll(selector: string): Iterable<DomElement> & { length: number };
    createElement(name: string): DomElement;
}

// --- Media elements -------------------------------------------------------------------------------

const canPlayAnswers = new WeakMap<object, string>();
const asyncEventPages = new WeakSet<object>();

/**
 * An HTMLMediaElement as the Samsung player drives it. Only what the adapter uses is faked: any
 * other member of the media API throws, so that a new use of it gets a test.
 */
export class FakeMedia extends HTMLElement {
    paused = true;
    ended = false;
    duration = NaN;
    currentSrc = '';
    /** HAVE_NOTHING until a play(), HAVE_ENOUGH_DATA after */
    readyState = 0;
    error: { code: number; message: string } | null = null;
    /** Calls of play(), and positions the adapter sought to */
    plays = 0;
    seeks: number[] = [];
    /** play() rejects (autoplay refused, source gone) */
    failPlay = false;
    #time = 0;

    constructor(ownerDocument: unknown, localName = 'video') {
        super(ownerDocument, localName);
    }

    get currentTime(): number {
        return this.#time;
    }

    set currentTime(time: number) {
        this.seeks.push(time);
        this.#time = time;
    }

    /** Moves the position as the player does (not a seek of the adapter) */
    setTime(time: number): void {
        this.#time = time;
    }

    canPlayType(_type: string): string {
        return canPlayAnswers.get(this.ownerDocument as object) ?? '';
    }

    play(): Promise<void> {
        this.plays++;
        if (this.failPlay) return Promise.reject(new Error('NotAllowedError'));
        if (this.paused) {
            this.paused = false;
            this.ended = false;
            this.readyState = 4;
            this.fire('play');
            this.fire('playing');
        }
        return Promise.resolve();
    }

    pause(): void {
        if (this.paused) return;
        this.paused = true;
        this.fire('pause');
    }

    /** The end of the media: paused, then ended */
    finish(): void {
        this.ended = true;
        this.pause();
        this.fire('ended');
    }

    /**
     * The source removed (the player stops, or loads another one): the load algorithm of the
     * browsers, paused without a 'pause' event, then 'emptied'
     */
    empty(): void {
        this.currentSrc = '';
        this.paused = true;
        this.ended = false;
        this.error = null;
        this.readyState = 0;
        this.#time = 0;
        this.fire('emptied');
    }

    /** A fatal error of the player (MEDIA_ERR_DECODE by default): as in the browsers, paused is not changed */
    fail(code = 3): void {
        this.error = { code, message: 'MEDIA_ERR ' + code };
        this.fire('error');
    }

    /**
     * A media event: they do not bubble, the adapter catches them in the capture phase. With
     * Page.asyncEvents, they are queued as tasks, as the browsers do (flush() runs them).
     */
    fire(type: string): void {
        const event = new FakeEvent(type);
        if (asyncEventPages.has(this.ownerDocument as object)) setImmediate(() => this.dispatchEvent(event));
        else this.dispatchEvent(event);
    }
}

export class FakeVideo extends FakeMedia {}
export class FakeAudio extends FakeMedia {
    constructor(ownerDocument: unknown) {
        super(ownerDocument, 'audio');
    }
}

/** Members of HTMLMediaElement the fake does not have */
const UNFAKED_MEDIA = ['load', 'fastSeek', 'buffered', 'seekable', 'played', 'seeking', 'networkState',
    'src', 'srcObject', 'preload', 'autoplay', 'loop', 'controls', 'crossOrigin', 'volume', 'muted', 'defaultMuted',
    'playbackRate', 'defaultPlaybackRate', 'textTracks', 'audioTracks', 'videoTracks', 'addTextTrack', 'mediaKeys',
    'setMediaKeys', 'captureStream', 'sinkId', 'setSinkId', 'getStartDate', 'videoWidth', 'videoHeight', 'poster'];
for (const name of UNFAKED_MEDIA) {
    const unfaked = (): never => {
        throw new Error('HTMLMediaElement.' + name + ' is not faked: add it to FakeMedia (test/helpers/adapter.ts) with a test');
    };
    Object.defineProperty(FakeMedia.prototype, name, { get: unfaked, set: unfaked, configurable: true });
}

// --- Timers and clock -----------------------------------------------------------------------------

/** Start of the clock: a fixed date, the same at every run */
export const EPOCH = Date.UTC(2026, 0, 15, 20, 0, 0);

interface Timer { id: number; at: number; delay: number; repeat: boolean; callback: () => void }

/** Lets the pending promises and the asynchronous callbacks of the fake APIs run */
export async function flush(): Promise<void> {
    for (let i = 0; i < 3; i++) await new Promise((resolve) => setImmediate(resolve));
}

/** setTimeout, setInterval and Date.now of the adapter: they only move with advance() */
export class FakeClock {
    now = EPOCH;
    #nextId = 1;
    readonly #timers = new Map<number, Timer>();
    readonly #errors: unknown[];

    constructor(errors: unknown[]) {
        this.#errors = errors;
    }

    /** Timers and intervals still scheduled */
    get pending(): number {
        return this.#timers.size;
    }

    readonly setTimeout = (callback: unknown, delay = 0, ...args: unknown[]): number => this.#add(callback, delay, args, false);
    readonly setInterval = (callback: unknown, delay = 0, ...args: unknown[]): number => this.#add(callback, delay, args, true);
    readonly clearTimeout = (id?: number): void => void this.#timers.delete(Number(id));
    readonly clearInterval = (id?: number): void => void this.#timers.delete(Number(id));

    #add(callback: unknown, delay: number, args: unknown[], repeat: boolean): number {
        if (typeof callback !== 'function') throw new TypeError('The adapter must not give code strings to timers');
        const id = this.#nextId++;
        const ms = Math.max(0, Number(delay) || 0);
        // An interval of 0 would run forever within one advance
        const step = repeat ? Math.max(1, ms) : ms;
        this.#timers.set(id, { id, at: this.now + step, delay: step, repeat, callback: () => callback(...args) });
        return id;
    }

    /**
     * Moves the clock by ms: the timers due run in their order, each at its time, and the
     * promises they start run before the next one
     */
    async advance(ms: number): Promise<void> {
        const end = this.now + ms;
        await flush();
        for (let timer = this.#due(end); timer; timer = this.#due(end)) {
            this.now = timer.at;
            if (timer.repeat) timer.at += timer.delay;
            else this.#timers.delete(timer.id);
            try {
                timer.callback();
            } catch (error) {
                this.#errors.push(error);
            }
            await flush();
        }
        this.now = end;
    }

    #due(end: number): Timer | undefined {
        let first: Timer | undefined;
        for (const timer of this.#timers.values()) {
            if (timer.at <= end && (!first || timer.at < first.at)) first = timer;
        }
        return first;
    }
}

// --- NativeShell contract (what jellyfin-web calls) -----------------------------------------------

export interface AppInfo { deviceId: string; deviceName: string; appName: string; appVersion: string }
export interface DirectPlayProfile { Container?: string; Type: string; VideoCodec?: string; AudioCodec?: string }
export interface TranscodingProfile { Container?: string; Type: string; Protocol?: string; VideoCodec?: string; AudioCodec?: string }
export interface ProfileCondition { Condition: string; Property: string; Value: string }
export interface CodecProfile { Type: string; Codec?: string; Conditions?: ProfileCondition[] }
export interface DeviceProfile { DirectPlayProfiles?: DirectPlayProfile[]; TranscodingProfiles?: TranscodingProfile[]; CodecProfiles?: CodecProfile[] }
export interface ProfileOptions { enableSsaRender?: boolean; maxVideoWidth?: number }

export interface NativeShellApi {
    AppHost: {
        init(): Promise<AppInfo>;
        appName(): string;
        appVersion(): string;
        deviceId(): string;
        deviceName(): string;
        exit(): void;
        getDefaultLayout(): string;
        getDeviceProfile(builder: (options: ProfileOptions) => DeviceProfile, appVersion?: string): DeviceProfile;
        screen(): { width: number; height: number } | null;
        supports(command?: string): boolean;
    };
    enableFullscreen(): void;
    disableFullscreen(): void;
    getPlugins(): unknown[];
    openUrl(url: string, target?: string): void;
    updateMediaSession(mediaInfo: unknown): void;
    hideMediaSession(): void;
}

/** The window.ApiClient of jellyfin-web, as far as the adapter uses it */
export interface FakeApiClient {
    deviceId?(): string;
    serverAddress?(): string;
    getSessions?(query: Record<string, string>): Promise<FakeSession[]>;
    getUrl?(name: string, params?: Record<string, string | number>): string;
    ajax?(request: { type: string; url: string }): Promise<unknown>;
    reportPlaybackStart?(info: PlaybackReport): unknown;
    reportPlaybackProgress?(info: PlaybackReport): unknown;
}

/** A session of the server, as getSessions gives it */
export interface FakeSession {
    Id: string;
    NowPlayingItem?: { Id?: string } | null;
    PlayState?: { MediaSourceId?: string | null; AudioStreamIndex?: number | null; SubtitleStreamIndex?: number | null } | null;
}

export interface PlaybackReport { ItemId?: string; MediaSourceId?: string; AudioStreamIndex?: number | null; SubtitleStreamIndex?: number | null }

// --- The page and the TV --------------------------------------------------------------------------

export interface DisplayInfo { resolutionWidth: number; resolutionHeight: number }

/** Answer of a fake Tizen API: 'error' calls the error callback (later, as Tizen), 'throw' throws */
export type Outcome = 'ok' | 'error' | 'throw';

export interface Page {
    html?: string; // content of the body
    medias?: number; // video elements in the page (Adapter.medias)
    storage?: Record<string, string>; // localStorage
    storageError?: boolean; // every localStorage call throws (storage disabled or full)
    hash?: string; // location.hash
    uhd?: boolean; // UHD panel (default true)
    is8K?: boolean; // 8K panel
    canPlay?: string; // canPlayType answer (default '')
    model?: string | null; // TV model (null: unknown)
    duid?: string | null; // TV DUID (null: unknown)
    productinfo?: boolean | 'throw'; // webapis.productinfo available (default true), or each call throws
    subtle?: boolean | 'reject'; // crypto.subtle available (default true), or its digest fails
    display?: DisplayInfo | 'error' | 'throw' | 'never'; // tizen.systeminfo DISPLAY answer
    tvinputdevice?: boolean | 'late'; // tizen.tvinputdevice available (default true), or from the window load only
    appInfo?: 'throw'; // getCurrentApplication throws
    failingListener?: string; // window.addEventListener throws for this event type (a failing install)
    keyBatch?: Outcome; // registerKeyBatch (default: not available)
    failingKey?: string; // registerKey throws for this key
    appcommon?: boolean; // webapis.appcommon available (default true)
    hdr?: boolean | 'throw' | 'missing'; // webapis.avinfo.isHdrTvSupport answer (default true), throws, or no avinfo
    screenSaverFailures?: number; // first setScreenSaver calls that fail
    screenSaverFailure?: 'error' | 'throw'; // how they fail (default 'error')
    hide?: boolean; // application hide() available (default true)
    launch?: Outcome; // launchAppControl
    asyncEvents?: boolean; // media events are queued as tasks (the browsers), not dispatched within the call
}

export type LogLevel = 'log' | 'info' | 'debug' | 'warn' | 'error';

export interface KeyRecord { code: string; keyCode: number; trusted: boolean; repeat: boolean; target: string }

export interface Calls {
    appControls: { operation: string; uri: string | null }[];
    exit: number;
    hide: number;
    keys: string[]; // registered remote keys
    batches: number; // registerKeyBatch calls
    screenSaver: number[]; // states set
    screenSaverAttempts: number;
    display: ((info: DisplayInfo) => void)[]; // DISPLAY answers not given yet (display: 'never')
    logs: [LogLevel, ...unknown[]][];
    keydowns: KeyRecord[]; // keydown events that reached jellyfin-web (window, bubble phase)
    errors: unknown[]; // exceptions of event listeners and timers: see takeErrors
    productinfo: string[]; // webapis.productinfo methods called
    scrolled: DomElement[]; // elements the adapter scrolled into view
}

export interface Adapter {
    readonly NativeShell: NativeShellApi;
    ApiClient: FakeApiClient | undefined;
    /** The global object of the adapter */
    readonly window: Record<string, unknown>;
    readonly document: DomDocument;
    readonly location: { hash: string; href: string; origin: string; protocol: string };
    readonly navigator: { userAgent: string; onLine: boolean };
    readonly calls: Calls;
    readonly store: Map<string, string>;
    readonly clock: FakeClock;
    readonly medias: FakeMedia[];
    addMedia(kind?: 'video' | 'audio'): FakeMedia;
    /** A key of the remote, on the focused element: returns the event to check what the adapter did */
    press(keyCode: number, init?: FakeKeyboardEventInit & { trusted?: boolean }): FakeKeyboardEvent;
    /** A click that bubbles up to the window: returns false when the default action was prevented */
    click(target: DomTarget): boolean;
    /** The window load event (after the scripts of the page) */
    load(): void;
    /** Home (hidden) and back */
    setHidden(hidden: boolean): void;
    advance(ms: number): Promise<void>;
    /** Runs the adapter script again in the same page */
    reload(): void;
    /** Evaluates code in the adapter realm */
    evaluate(code: string): unknown;
    /** Returns the exceptions of listeners and timers so far and clears them: the test expects them */
    takeErrors(): unknown[];
    /**
     * A copy of JSON data made in the adapter realm, as jellyfin-web gives it: its arrays have the
     * builtins of the TV (no toSorted on Tizen 7), not the ones of Node.js
     */
    inRealm<T>(value: T): T;
    /** Listeners of an event type on a target (both phases) */
    listenerCount(target: DomTarget, type: string): number;
}

/** The adapters of the running test: each must end it without exceptions it did not take */
const adapters = new Set<Adapter>();

afterEach(() => {
    const unchecked = [...adapters].flatMap((adapter) => adapter.calls.errors.splice(0));
    adapters.clear();
    if (unchecked.length) {
        const messages = unchecked.map((error) => (error instanceof Error ? error.stack ?? error.message : String(error)));
        throw new Error(`${unchecked.length} exception(s) of the adapter not taken by the test (takeErrors):\n` + messages.join('\n'));
    }
});

const ADAPTER_CODE = (): string => readFileSync(ADAPTER, 'utf8');

/** Builtins of the adapter realm the harness makes values with */
interface Realm {
    ArrayBuffer: ArrayBufferConstructor;
    Error: ErrorConstructor;
    JSON: JSON;
    Promise: PromiseConstructor;
    Uint8Array: Uint8ArrayConstructor;
}

/** The NodeList of the browsers, made in the adapter realm: not an Array */
const NODE_LIST = `(() => {
    class NodeList {
        constructor(nodes) {
            for (let i = 0; i < nodes.length; i++) this[i] = nodes[i];
            Object.defineProperty(this, 'length', { value: nodes.length });
        }
        item(index) { return index >= 0 && index < this.length ? this[index] : null; }
        forEach(callback, thisArg) { for (let i = 0; i < this.length; i++) callback.call(thisArg, this[i], i, this); }
        *keys() { for (let i = 0; i < this.length; i++) yield i; }
        *values() { for (let i = 0; i < this.length; i++) yield this[i]; }
        *entries() { for (let i = 0; i < this.length; i++) yield [i, this[i]]; }
        [Symbol.iterator]() { return this.values(); }
    }
    return (nodes) => new NodeList(nodes);
})()`;

/** Loads the adapter in a new page of a TV */
export function loadAdapter(userAgent: string, page: Page = {}): Adapter {
    const chromium = chromiumVersion(userAgent);
    const calls: Calls = { appControls: [], exit: 0, hide: 0, keys: [], batches: 0, screenSaver: [], screenSaverAttempts: 0, display: [], logs: [], keydowns: [], errors: [], productinfo: [], scrolled: [] };
    const store = new Map<string, string>(Object.entries(page.storage ?? {}));
    const clock = new FakeClock(calls.errors);
    // Tizen answers its asynchronous calls later, never within the call
    const later = (callback: () => void): void => void setImmediate(callback);
    let screenSaverFailures = page.screenSaverFailures ?? 0;
    let hidden = false;

    // --- DOM
    const html = parseHTML('<!DOCTYPE html><html><head></head><body>' + (page.html ?? '') + '</body></html>') as unknown as { document: DomDocument & Record<string, unknown>; addEventListener: unknown };
    const document = html.document;
    void html.addEventListener; // creates the window event target, parent of the document
    const windowTarget = (document as unknown as { _getParent(): DomTarget })._getParent();
    errorSinks.set(document, calls.errors);
    scrolls.set(document, calls.scrolled);
    errorSinks.set(windowTarget, calls.errors);
    canPlayAnswers.set(document, page.canPlay ?? '');
    Object.defineProperties(document, {
        hidden: { get: () => hidden },
        visibilityState: { get: () => (hidden ? 'hidden' : 'visible') },
        activeElement: {
            get: () => {
                const element = focused.get(document) as DomElement | undefined;
                return element?.isConnected ? element : document.body;
            }
        }
    });
    const createElement = document.createElement.bind(document);
    document.createElement = (name: string): DomElement => {
        const tag = name.toLowerCase();
        if (tag === 'video') return new FakeVideo(document) as unknown as DomElement;
        if (tag === 'audio') return new FakeAudio(document) as unknown as DomElement;
        return createElement(name);
    };
    if (page.asyncEvents) asyncEventPages.add(document);

    // jellyfin-web: its keyboard handler sees the keydown events the adapter lets through
    windowTarget.addEventListener('keydown', (event) => {
        const key = event as FakeKeyboardEvent;
        calls.keydowns.push({ code: key.code, keyCode: key.keyCode, trusted: key.isTrusted, repeat: key.repeat, target: (key.target as DomElement).localName });
    });

    // --- Browser globals, at the level of the TV
    const record = (level: LogLevel) => (...args: unknown[]): void => void calls.logs.push([level, ...args]);
    const TvDate = class Date extends globalThis.Date {
        constructor(value?: string | number | globalThis.Date) {
            super(value ?? clock.now);
        }

        static override now(): number {
            return clock.now;
        }
    };
    const location = { hash: page.hash ?? '', href: 'file:///opt/usr/apps/AprZAARz4r/res/wgt/www/index.html', origin: 'file://', protocol: 'file:' };
    const navigator = { userAgent, onLine: true };
    const checkStorage = (): void => {
        if (page.storageError) throw new Error('SecurityError: localStorage');
    };
    const localStorage = {
        getItem: (key: string): string | null => (checkStorage(), store.get(String(key)) ?? null),
        setItem: (key: string, value: unknown): void => (checkStorage(), void store.set(String(key), String(value))),
        removeItem: (key: string): void => (checkStorage(), void store.delete(String(key))),
        clear: (): void => (checkStorage(), store.clear()),
        key: (index: number): string | null => (checkStorage(), [...store.keys()][index] ?? null),
        get length(): number {
            checkStorage();
            return store.size;
        }
    };
    const productinfo = page.productinfo === false ? undefined : (() => {
        const answer = <T,>(name: string, value: T) => (): T => {
            calls.productinfo.push(name);
            if (page.productinfo === 'throw') throw new Error('productinfo');
            return value;
        };
        const model = page.model === undefined ? 'QE75QN90F' : page.model;
        const duid = page.duid === undefined ? 'ZPCGVGAGGH73S' : page.duid;
        return {
            is8KPanelSupported: answer('is8KPanelSupported', page.is8K ?? false),
            isUdPanelSupported: answer('isUdPanelSupported', page.uhd ?? true),
            getDuid: answer('getDuid', duid ?? undefined),
            getRealModel: answer('getRealModel', model ?? undefined)
        };
    })();
    const display = page.display ?? { resolutionWidth: 1920, resolutionHeight: 1080 };

    // What the adapter gets from the browser is made in its realm (created below)
    let realm: Realm;
    const encoder = new TextEncoder();
    const TvTextEncoder = class TextEncoder {
        readonly encoding = 'utf-8';
        encode(input = ''): Uint8Array {
            return new realm.Uint8Array(encoder.encode(input));
        }
    };
    // A real SHA-256, computed at once and resolved in a microtask of the adapter realm
    const subtle = page.subtle === false ? undefined : {
        digest: (algorithm: string | { name: string }, data: ArrayBuffer | ArrayBufferView): Promise<ArrayBuffer> => {
            if (page.subtle === 'reject') return realm.Promise.reject(new realm.Error('digest'));
            const name = typeof algorithm === 'string' ? algorithm : algorithm.name;
            if (name.toUpperCase() !== 'SHA-256') return realm.Promise.reject(new realm.Error('NotSupportedError: ' + name + ' is not faked'));
            const bytes = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);
            const digest = createHash('sha256').update(bytes).digest();
            const buffer = new realm.ArrayBuffer(digest.length);
            new realm.Uint8Array(buffer).set(digest);
            return realm.Promise.resolve(buffer);
        }
    };
    // Classes of this page: removeLaterApis hides their newer members (URL.canParse, size), and the
    // searchParams of a URL, made by Node.js, hides its size too before Chromium 113
    const TvURLSearchParams = class URLSearchParams extends globalThis.URLSearchParams {};
    const hideSize = chromium < sinceChromium('URLSearchParams size');
    const searchParams = new WeakMap<object, globalThis.URLSearchParams>();
    const TvURL = class URL extends globalThis.URL {};
    const nodeSearchParams = Object.getOwnPropertyDescriptor(globalThis.URL.prototype, 'searchParams')!.get!;
    if (hideSize) {
        Object.defineProperty(TvURL.prototype, 'searchParams', {
            configurable: true,
            get(this: globalThis.URL): globalThis.URLSearchParams {
                const params = nodeSearchParams.call(this) as globalThis.URLSearchParams;
                let tv = searchParams.get(params);
                if (!tv) {
                    tv = new Proxy(params, {
                        get: (target, name) => {
                            if (name === 'size') return undefined;
                            const value: unknown = Reflect.get(target, name, target);
                            return typeof value === 'function' ? value.bind(target) : value;
                        },
                        has: (target, name) => name !== 'size' && name in target
                    });
                    searchParams.set(params, tv);
                }
                return tv;
            }
        });
    }

    const globals: Record<string, unknown> = {
        console: { log: record('log'), info: record('info'), debug: record('debug'), warn: record('warn'), error: record('error') },
        navigator,
        location,
        localStorage,
        document,
        Date: TvDate,
        crypto: { getRandomValues: <T extends ArrayBufferView>(array: T): T => crypto.getRandomValues(array as never), subtle },
        TextEncoder: TvTextEncoder,
        TextDecoder,
        URL: TvURL,
        URLSearchParams: TvURLSearchParams,
        structuredClone,
        atob,
        btoa,
        queueMicrotask,
        setTimeout: clock.setTimeout,
        clearTimeout: clock.clearTimeout,
        setInterval: clock.setInterval,
        clearInterval: clock.clearInterval,
        addEventListener(this: unknown, type: string, listener: unknown, options?: unknown): void {
            if (type === page.failingListener) throw new Error(`addEventListener ${type}`);
            (windowTarget.addEventListener as (...args: unknown[]) => void).call(this, type, listener, options);
        },
        removeEventListener: windowTarget.removeEventListener,
        dispatchEvent: windowTarget.dispatchEvent,
        Event: FakeEvent,
        KeyboardEvent: FakeKeyboardEvent,
        EventTarget,
        Node,
        Element,
        HTMLElement,
        HTMLAnchorElement,
        HTMLButtonElement,
        HTMLInputElement,
        HTMLTextAreaElement,
        HTMLMediaElement: FakeMedia,
        HTMLVideoElement: FakeVideo,
        HTMLAudioElement: FakeAudio,
        tizen: {
            ApplicationControl: class ApplicationControl {
                readonly operation: string;
                readonly uri: string | null;
                constructor(operation: string, uri: string | null = null) {
                    this.operation = operation;
                    this.uri = uri;
                }
            },
            application: {
                getCurrentApplication: () => {
                    if (page.appInfo === 'throw') throw new Error('getCurrentApplication');
                    return {
                    appInfo: { version: '12.4.3' },
                    exit: () => void calls.exit++,
                    hide: page.hide === false ? undefined : () => void calls.hide++
                    };
                },
                launchAppControl: (control: { operation: string; uri: string | null }, _id?: string | null, onSuccess?: () => void, onError?: (error: Error) => void): void => {
                    if (page.launch === 'throw') throw new Error('launchAppControl');
                    if (page.launch === 'error') {
                        later(() => onError?.(new Error('NotFoundError')));
                        return;
                    }
                    calls.appControls.push({ operation: control.operation, uri: control.uri });
                    later(() => onSuccess?.());
                }
            },
            systeminfo: {
                getPropertyValue: (property: string, onSuccess: (info: DisplayInfo) => void, onError?: (error: Error) => void): void => {
                    if (property !== 'DISPLAY') throw new Error('Unexpected property ' + property);
                    if (display === 'throw') throw new Error('systeminfo');
                    if (display === 'error') later(() => onError?.(new Error('DISPLAY')));
                    else if (display === 'never') calls.display.push(onSuccess);
                    else later(() => onSuccess({ ...display }));
                }
            },
            tvinputdevice: page.tvinputdevice === false ? undefined : {
                registerKey: (key: string): void => {
                    if (key === page.failingKey) throw new Error('registerKey ' + key);
                    calls.keys.push(key);
                },
                registerKeyBatch: page.keyBatch ? (keys: string[], onSuccess?: () => void, onError?: (error: Error) => void): void => {
                    calls.batches++;
                    if (page.keyBatch === 'throw') throw new Error('registerKeyBatch');
                    if (page.keyBatch === 'error') {
                        later(() => onError?.(new Error('registerKeyBatch')));
                        return;
                    }
                    calls.keys.push(...keys);
                    later(() => onSuccess?.());
                } : undefined
            }
        },
        webapis: {
            productinfo,
            avinfo: page.hdr === 'missing' ? undefined : {
                isHdrTvSupport: (): boolean => {
                    if (page.hdr === 'throw') throw new Error('avinfo');
                    return page.hdr !== false;
                }
            },
            appcommon: page.appcommon === false ? undefined : {
                AppCommonScreenSaverState: { SCREEN_SAVER_OFF: 0, SCREEN_SAVER_ON: 1 },
                setScreenSaver: (state: number, onSuccess?: () => void, onError?: (error: Error) => void): void => {
                    calls.screenSaverAttempts++;
                    if (screenSaverFailures > 0) {
                        screenSaverFailures--;
                        if (page.screenSaverFailure === 'throw') throw new Error('setScreenSaver');
                        later(() => onError?.(new Error('setScreenSaver')));
                        return;
                    }
                    calls.screenSaver.push(state);
                    later(() => onSuccess?.());
                }
            }
        }
    };
    // 'late': the key API shows up with the window load only
    let loaded = false;
    windowTarget.addEventListener('load', () => { loaded = true; }, true);
    if (page.tvinputdevice === 'late') {
        const tizen = globals.tizen as Record<string, unknown>;
        const tvinputdevice = tizen.tvinputdevice;
        Object.defineProperty(tizen, 'tvinputdevice', { get: () => (loaded ? tvinputdevice : undefined) });
    }
    globals.window = globals;
    globals.self = globals;

    const context = vm.createContext(globals);
    removeLaterApis(context, chromium);
    realm = vm.runInContext('({ ArrayBuffer, Error, JSON, Promise, Uint8Array })', context) as Realm;
    const nodeList = vm.runInContext(NODE_LIST, context) as (nodes: readonly unknown[]) => unknown;
    tvPages.set(document, {
        chromium,
        nodeList,
        upgradeMedia(root) {
            for (const parsed of Array.from((root as DomDocument).querySelectorAll('video, audio'))) {
                if (parsed instanceof FakeMedia) continue;
                const media = document.createElement(parsed.localName) as unknown as DomElement & { replaceWith(node: unknown): void };
                const element = parsed as unknown as DomElement & { getAttributeNames(): string[]; childNodes: Iterable<DomElement>; replaceWith(node: unknown): void };
                for (const name of element.getAttributeNames()) media.setAttribute(name, element.getAttribute(name) ?? '');
                media.append(...Array.from(element.childNodes));
                element.replaceWith(media);
            }
        }
    });
    // The media of the page HTML, parsed before the fakes were there
    tvPages.get(document)!.upgradeMedia(document);
    // The file name gives readable stack traces and lets the coverage count www/tizen.js
    const run = (): void => void vm.runInContext(ADAPTER_CODE(), context, { filename: fileURLToPath(ADAPTER) });

    const medias: FakeMedia[] = [];
    const addMedia = (kind: 'video' | 'audio' = 'video'): FakeMedia => {
        const media = document.createElement(kind) as unknown as FakeMedia;
        document.body.append(media as unknown as DomElement);
        return media;
    };
    for (let i = 0; i < (page.medias ?? 0); i++) medias.push(addMedia());

    run();

    const adapter: Adapter = {
        get NativeShell() { return globals.NativeShell as NativeShellApi; },
        get ApiClient() { return globals.ApiClient as FakeApiClient | undefined; },
        set ApiClient(api) { globals.ApiClient = api; },
        window: globals,
        document,
        location,
        navigator,
        calls,
        store,
        clock,
        medias,
        addMedia,
        press(keyCode, init = {}) {
            const event = new FakeKeyboardEvent('keydown', { code: '', key: '', bubbles: true, cancelable: true, ...init, keyCode });
            if (init.trusted !== false) FakeEvent.trusted(event);
            (document.activeElement ?? document.body).dispatchEvent(event);
            return event;
        },
        click(target) {
            return target.dispatchEvent(new FakeEvent('click', { bubbles: true, cancelable: true }));
        },
        load() {
            windowTarget.dispatchEvent(new FakeEvent('load'));
        },
        setHidden(value) {
            hidden = value;
            document.dispatchEvent(new FakeEvent('visibilitychange', { bubbles: true }));
        },
        advance: (ms) => clock.advance(ms),
        reload: run,
        evaluate: (code) => vm.runInContext(code, context),
        takeErrors: () => calls.errors.splice(0),
        inRealm: <T,>(value: T): T => (value === undefined ? value : realm.JSON.parse(JSON.stringify(value)) as T),
        listenerCount: (target, type) => registrations.get(target)?.get(type)?.length ?? 0
    };
    adapters.add(adapter);
    return adapter;
}

/** Plain objects: the adapter runs in another realm */
export const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Codes of the keydown events the adapter dispatched to jellyfin-web */
export const dispatchedCodes = (adapter: Adapter): string[] => adapter.calls.keydowns.filter((key) => !key.trusted).map((key) => key.code);

/** Key codes of the remote keys jellyfin-web received as they were (not stopped by the adapter) */
export const receivedKeys = (adapter: Adapter): number[] => adapter.calls.keydowns.filter((key) => key.trusted).map((key) => key.keyCode);

/** Messages logged at a level */
export const logged = (adapter: Adapter, level: LogLevel): string[] => adapter.calls.logs.filter(([logLevel]) => logLevel === level).map(([, message]) => String(message));

export function sampleProfile(): DeviceProfile {
    return {
        DirectPlayProfiles: [
            { Container: 'mp4,m4v', Type: 'Video', VideoCodec: 'h264,hevc,vc1', AudioCodec: 'aac,ac3,opus' },
            { Container: 'mkv', Type: 'Video', VideoCodec: 'h264,vc1', AudioCodec: 'aac,wma' },
            { Container: 'm2ts', Type: 'Video', VideoCodec: 'vc1', AudioCodec: 'ac3' },
            { Container: 'wmv', Type: 'Video' },
            { Container: 'asf', Type: 'Video', VideoCodec: '' },
            { Container: 'wma', Type: 'Audio' },
            { Container: 'flac', Type: 'Audio' },
            { Container: 'hls', Type: 'Video', VideoCodec: 'h264,hevc', AudioCodec: 'aac,opus' },
            { Container: 'hls', Type: 'Video', VideoCodec: 'av1', AudioCodec: 'opus' }
        ],
        TranscodingProfiles: [
            { Container: 'mp4', Type: 'Video', Protocol: 'hls', VideoCodec: 'hevc,h264', AudioCodec: 'aac,ac3,opus' },
            { Container: 'opus', Type: 'Audio', Protocol: 'http', AudioCodec: 'opus' }
        ],
        CodecProfiles: []
    };
}

// --- Playback in the background ----------------------------------------------------------------

export const ITEM = '2472f7a8b82333bb09cdbb4867b36f86';
export const SERVER = 'http://thor/jellyfin';
export const SERVER_STREAM = SERVER + '/videos/2472f7a8-b823-33bb-09cd-bb4867b36f86/master.m3u8?MediaSourceId=abc&AudioStreamIndex=1';
export const DIRECT_STREAM = SERVER + '/Videos/' + ITEM + '/stream.mkv?Static=true';
export const POSITION = 1538;
/** The stream of the new playback a delivered PlayNow command starts: jellyfin-web loads a new URL */
export const NEW_STREAM = SERVER_STREAM + '&PlaySessionId=new';
export const RESTART = 'Sessions/session1/Playing?playCommand=PlayNow&itemIds=' + ITEM + '&startPositionTicks=15380000000&mediaSourceId=abc&audioStreamIndex=1&subtitleStreamIndex=5';

export interface PlaybackOptions {
    src?: string;
    duration?: number;
    sessions?: FakeSession[][]; // getSessions answers, then one session
    deliver?: boolean; // the app plays the item again on the PlayNow command (default true): NEW_STREAM in the same media
    onCommand?: (playback: Playback) => void; // what the app does on the PlayNow command instead
    report?: 'reportPlaybackStart' | 'reportPlaybackProgress';
    reportedItem?: string;
}

export interface Playback {
    adapter: Adapter;
    media: FakeMedia;
    requests: string[]; // URLs of the ApiClient.ajax calls
    queries: Record<string, string>[]; // getSessions queries
}

/** A jellyfin-web playback at POSITION, with its streams reported to the server */
export function playback(options: PlaybackOptions = {}): Playback {
    const requests: string[] = [];
    const queries: Record<string, string>[] = [];
    const adapter = loadAdapter(TIZEN_10, { medias: 1, hash: '#/video' });
    const media = adapter.medias[0]!;
    const sessions = options.sessions ?? [];
    const result: Playback = { adapter, media, requests, queries };

    adapter.ApiClient = {
        deviceId: () => 'dev',
        serverAddress: () => SERVER,
        getSessions: async (query) => {
            queries.push({ ...query });
            return adapter.inRealm(sessions.shift() ?? [{ Id: 'session1' }]);
        },
        getUrl: (name, params) => name + '?' + new URLSearchParams(params as Record<string, string>).toString(),
        ajax: async (request) => {
            requests.push(request.url);
            // The server sends the command to the app, which plays the item again: a new source
            if (options.onCommand) options.onCommand(result);
            else if (options.deliver !== false) {
                media.currentSrc = NEW_STREAM;
                media.fire('loadstart');
            }
        },
        reportPlaybackStart: () => undefined,
        reportPlaybackProgress: () => undefined
    };

    media.currentSrc = options.src ?? DIRECT_STREAM;
    media.duration = options.duration ?? 6000;
    void media.play(); // jellyfin-web playback: the adapter hooks the reports
    media.setTime(POSITION);
    adapter.ApiClient[options.report ?? 'reportPlaybackProgress']!({ ItemId: options.reportedItem ?? ITEM, MediaSourceId: 'abc', AudioStreamIndex: 1, SubtitleStreamIndex: 5 });
    return result;
}

/**
 * Home and back after awayMs: Tizen pauses the media just before hiding the app (pausedBeforeHideMs
 * before), and reloads it at reloadedAt (a server stream keeps its clock, a direct play restarts at 0)
 */
export async function background(adapter: Adapter, media: FakeMedia, awayMs: number, { pausedBeforeHideMs = 0, reloadedAt }: { pausedBeforeHideMs?: number; reloadedAt?: number } = {}): Promise<void> {
    media.pause();
    await adapter.advance(pausedBeforeHideMs);
    adapter.setHidden(true);

    await adapter.advance(awayMs);
    media.setTime(reloadedAt ?? (media.currentSrc.includes('master.m3u8') ? media.currentTime : 0));
    adapter.setHidden(false);
    await flush();
}
