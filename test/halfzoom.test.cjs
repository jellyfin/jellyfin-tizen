// Node harness: loads halfzoom.js against a minimal DOM stub and exercises the
// plugin's aspect logic (menu patch, persistence, k computation, CSS apply).
'use strict';
const fs = require('fs');
const assert = require('assert');
const path = require('path');

// --- minimal DOM stub ---
const handlers = {};
const windowHandlers = {};

function makeEl(tag) {
    return {
        tag,
        children: [],
        parentNode: null,
        style: {},
        attrs: {},
        setAttribute(k, v) { this.attrs[k] = v; },
        getAttribute(k) { return (k in this.attrs) ? this.attrs[k] : null; },
        removeAttribute(k) { delete this.attrs[k]; },
        insertBefore(node, ref) {
            if (node.parentNode) node.parentNode.removeChild(node);
            const i = ref ? this.children.indexOf(ref) : this.children.length;
            this.children.splice(i === -1 ? this.children.length : i, 0, node);
            node.parentNode = this;
            return node;
        },
        appendChild(node) { return this.insertBefore(node, null); },
        removeChild(node) {
            const i = this.children.indexOf(node);
            if (i !== -1) this.children.splice(i, 1);
            node.parentNode = null;
            return node;
        },
    };
}

const container = makeEl('div');           // .videoPlayerContainer
container.classList = { add() {}, remove() {} };
const video = makeEl('video');
video.clientWidth = 1920;
video.clientHeight = 1080;
video.videoWidth = 1440;
video.videoHeight = 1080;
video.currentTime = 0;
video.paused = false;
video.isConnected = true;
container.appendChild(video);

const body = makeEl('body');
const head = makeEl('head');

global.window = {
    addEventListener(ev, fn) { windowHandlers[ev] = fn; },
    devicePixelRatio: 1,
};
global.MutationObserver = class { observe() {} };

global.document = {
    body: body,
    head: head,
    querySelector(sel) {
        if (sel === '.videoPlayerContainer video') return video;
        return null;
    },
    createElement(tag) { return makeEl(tag); },
    addEventListener(ev, fn) { handlers[ev] = fn; },
};

// --- fake playbackManager (mirrors playbackmanager.js shape) ---
const stored = {};
const fakeAppSettings = {
    aspectRatio(v) {
        if (v !== undefined) { stored.aspectRatio = v; return; }
        return stored.aspectRatio || '';
    }
};
const fakePlayer = {
    _aspect: 'auto',
    // Mirror real HtmlVideoPlayer.setAspectRatio: persist via appSettings AND
    // apply object-fit. 'halfzoom' is an invalid object-fit, so the browser
    // ignores it -> the plugin wrapper corrects it to contain+scale.
    setAspectRatio(v) { this._aspect = v; fakeAppSettings.aspectRatio(v); },
    getAspectRatio() { return this._aspect; },
    getSupportedAspectRatios() {
        return [
            { name: 'Auto', id: 'auto' },
            { name: 'Ausfüllen', id: 'cover' },
            { name: 'Strecken', id: 'fill' }
        ];
    },
    currentMediaSource() {
        return { MediaStreams: [{ Type: 'Video', AspectRatio: '4:3', Width: 1440, Height: 1080 }] };
    }
};
const fakePm = {
    _currentPlayer: fakePlayer,
    currentMediaSource(p) {
        if (!p) throw new Error('player cannot be null');
        if (p.currentMediaSource) return p.currentMediaSource();
        return null;
    },
    getSupportedAspectRatios(p) {
        p = p || this._currentPlayer;
        if (p && p.getSupportedAspectRatios) return p.getSupportedAspectRatios();
        return [];
    },
    setAspectRatio(val, p) {
        p = p || this._currentPlayer;
        if (p && p.setAspectRatio) p.setAspectRatio(val);
    },
    getAspectRatio(p) {
        p = p || this._currentPlayer;
        if (p && p.getAspectRatio) return p.getAspectRatio();
    },
    _currentPlayerRef: fakePlayer
};

// --- load plugin ---
const src = fs.readFileSync(path.join(__dirname, '..', 'halfzoom.js'), 'utf8');
(0, eval)(src);
assert.strictEqual(typeof global.window.halfzoom, 'function', 'window.halfzoom must be an async factory');

(async () => {
    const PluginClass = await global.window.halfzoom();
    const plugin = new PluginClass({
        playbackManager: fakePm,
        appSettings: fakeAppSettings,
        globalize: { getCurrentLocale: () => 'de-DE' },
    });

    // ---- 1) menu: one entry after "cover", before "fill" ----
    const ids = fakePm.getSupportedAspectRatios().map(r => r.id);
    assert.deepStrictEqual(ids, ['auto', 'cover', 'halfzoom', 'fill'], 'menu order: ' + ids);
    const again = fakePm.getSupportedAspectRatios().map(r => r.id);
    assert.strictEqual(again.filter(x => x === 'halfzoom').length, 1, 'no double entry');
    const name = fakePm.getSupportedAspectRatios().find(r => r.id === 'halfzoom').name;
    assert.strictEqual(name, 'Halb Ausfüllen', 'de name, got: ' + name);

    // ---- 2) Half Zoom: persist + contain + scale(7/6) for 4:3 on 16:9 ----
    fakePm.setAspectRatio('halfzoom');
    assert.strictEqual(stored.aspectRatio, 'halfzoom', 'persisted halfzoom');
    assert.strictEqual(video.style['object-fit'], 'contain');
    assert.strictEqual(video.style.transformOrigin, 'center center');
    let k = parseFloat((video.style.transform || '').match(/scale\(([\d.]+)\)/)[1]);
    assert.ok(Math.abs(k - 7 / 6) < 1e-9, 'halfzoom k=7/6, got ' + k);
    assert.strictEqual(video.getAttribute('data-hz'), '1');

    // ---- 3) re-applied on a media event (video element recreated/cleared) ----
    video.style.transform = '';
    video.removeAttribute('data-hz');
    assert.ok(typeof handlers.loadedmetadata === 'function', 'loadedmetadata listener registered');
    handlers.loadedmetadata();
    assert.strictEqual(video.getAttribute('data-hz'), '1', 're-applied on loadedmetadata');
    k = parseFloat((video.style.transform || '').match(/scale\(([\d.]+)\)/)[1]);
    assert.ok(Math.abs(k - 7 / 6) < 1e-9, 'k still 7/6 after event');

    // ---- 4) switch to auto: transform/attribute cleared ----
    fakePm.setAspectRatio('auto');
    assert.strictEqual(stored.aspectRatio, 'auto');
    assert.strictEqual(video.style.transform, '', 'no transform on auto');
    assert.strictEqual(video.getAttribute('data-hz'), null, 'data-hz removed on auto');

    // ---- 5) 16:9 content on 16:9 display -> k = 1 (degrades to Auto) ----
    fakePlayer.currentMediaSource = () => ({ MediaStreams: [{ Type: 'Video', AspectRatio: '16:9', Width: 1920, Height: 1080 }] });
    fakePm.setAspectRatio('halfzoom');
    assert.strictEqual(video.style.transform, '', 'no transform when ratios match');
    assert.strictEqual(video.getAttribute('data-hz'), '1', 'still marked as halfzoom');

    // ---- 6) anamorphic content: DAR from MediaStream.AspectRatio, not the
    //         coded frame (720x480 would be 1.5; the DAR is 16:9) ----
    // 4:3 display (1280x960), content DAR 16:9 -> k = (1 + 4/3) / 2 = 7/6.
    // Using the coded ratio 720/480 = 1.5 would give k = 1.0625 instead.
    video.clientWidth = 1280;
    video.clientHeight = 960;
    video.videoWidth = 720;
    video.videoHeight = 480;
    fakePlayer.currentMediaSource = () => ({ MediaStreams: [{ Type: 'Video', AspectRatio: '16:9', Width: 720, Height: 480 }] });
    fakePm.setAspectRatio('halfzoom');
    k = parseFloat((video.style.transform || '').match(/scale\(([\d.]+)\)/)[1]);
    assert.ok(Math.abs(k - 7 / 6) < 1e-9, 'anamorphic: DAR used (k=7/6), got ' + k);

    console.log('ALL HALFZOOM TESTS PASSED');
})().catch(e => { console.error('FAIL:', e && e.stack || e); process.exit(1); });
