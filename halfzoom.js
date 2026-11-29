/**
 * Jellyfin Web plugin: "Half Zoom" aspect ratio
 * ---------------------------------------------
 * Adds one aspect-ratio option beside Auto / Zoom(cover) / Stretch(fill):
 *
 *   halfzoom   halves BOTH the letterbox/pillarbox bars AND the crop
 *              (contain + transform: scale(k), k = (1 + max(D/A, A/D)) / 2)
 *
 * 4:3 on 16:9: bars 240px -> 120px and crop 180px -> 90px (at 1920x1080).
 * 16:9 on 16:9: k = 1 (degrades to Auto). Works in both directions.
 *
 * How it plugs in (client-side only, no server changes):
 *   - Registers as a web plugin via the `window.halfzoom` global. The app's
 *     pluginManager (components/pluginManager.js#loadPlugin) instantiates any
 *     plugin spec that exists as a window global, passing a DI bundle.
 *   - Wraps playbackManager.getSupportedAspectRatios to append the entry.
 *   - Wraps playbackManager.setAspectRatio: the player persists the choice to
 *     localStorage (aspectRatio) as usual; the plugin then enforces/cleans the
 *     rendering, since the id is not a valid object-fit value.
 *
 * The plugin is idempotent (window.__halfzoomLoaded guard) and defensive
 * (never throws into the app; a missing dependency just no-ops).
 *
 * NOTE: the "Edge Stretch" variants (piecewise horizontal stretch, no crop)
 * were implemented and evaluated, but Tizen TVs give the 2D canvas no access
 * to video frames (canvas.drawImage(video) yields nothing), so they cannot be
 * rendered client-side on those devices. Details: EDGE_STRETCH-towi.md.
 */
(function () {
    'use strict';

    if (window.__halfzoomLoaded) return;
    window.__halfzoomLoaded = true;

    // Parse "4:3", "16:9", "1.41:1", "1.33" -> number, else null.
    function parseRatio(s) {
        if (s === null || s === undefined) return null;
        var str = String(s).trim();
        var m = str.match(/^([\d.]+)\s*[:x]\s*([\d.]+)$/i);
        if (m) {
            var w = parseFloat(m[1]);
            var h = parseFloat(m[2]);
            if (w > 0 && h > 0) return w / h;
            return null;
        }
        var f = parseFloat(str);
        return (isFinite(f) && f > 0) ? f : null;
    }

    // Content display aspect (DAR). Prefer the server-reported MediaStream.AspectRatio
    // (the authoritative display aspect, correct for anamorphic content); fall back to
    // the coded frame ratio. Cached per video element.
    var _aspectCache = { video: null, value: null };
    function contentAspect(pm, video) {
        if (_aspectCache.video === video && _aspectCache.value) return _aspectCache.value;
        var result = null;
        try {
            // pm.currentMediaSource(player) throws if player is null, so resolve
            // the current player on the playbackManager singleton first.
            var player = pm._currentPlayer;
            var ms = (player && pm.currentMediaSource) ? pm.currentMediaSource(player) : null;
            if (ms && ms.MediaStreams) {
                for (var i = 0; i < ms.MediaStreams.length; i++) {
                    var st = ms.MediaStreams[i];
                    if (st && String(st.Type) === 'Video') {
                        var a = parseRatio(st.AspectRatio);
                        if (a) { result = a; break; }
                        if (st.Width > 0 && st.Height > 0) { result = st.Width / st.Height; break; }
                    }
                }
            }
        } catch (e) { /* ignore, fall through */ }
        if (!result && video && video.videoWidth > 0 && video.videoHeight > 0) {
            result = video.videoWidth / video.videoHeight;
        }
        _aspectCache.video = video;
        _aspectCache.value = result;
        return result;
    }

    function currentVideo() {
        try {
            return document.querySelector('.videoPlayerContainer video');
        } catch (e) {
            return null;
        }
    }

    window.halfzoom = async function () {
        return class HalfZoomPlugin {
            constructor(deps) {
                this.id = 'halfzoom';
                this.name = 'Half Zoom';
                this._deps = deps || {};
                this._pm = this._deps.playbackManager;
                this._appSettings = this._deps.appSettings;
                this._globalize = this._deps.globalize;
                this._hzApplied = false;
                this._init();
            }

            _de() {
                var loc = 'en';
                try { loc = (this._globalize && this._globalize.getCurrentLocale) ? this._globalize.getCurrentLocale() : 'en'; }
                catch (e) { /* keep en */ }
                return String(loc || 'en').toLowerCase();
            }

            displayName(id) {
                var loc = this._de();
                var de = loc === 'de' || loc.indexOf('de-') === 0 || loc.indexOf('de_') === 0;
                var names = {
                    halfzoom: de ? 'Halb Ausfüllen' : 'Half Zoom'
                };
                return names[id] || id;
            }

            // k = (1 + max(D/A, A/D)) / 2: the exact halfway between contain (1)
            // and cover (max(D/A, A/D)), so bars AND crop are both halved.
            _computeK(video) {
                var W = video.clientWidth;
                var H = video.clientHeight;
                if (!W || !H) return 1;
                var D = W / H;
                var A = contentAspect(this._pm, video);
                if (!A || !(A > 0)) A = D; // cannot tell -> no change
                var r = Math.max(D / A, A / D);
                return (1 + r) / 2;
            }

            _hzApply(video) {
                video.style['object-fit'] = 'contain';
                var k = this._computeK(video);
                video.style.transformOrigin = 'center center';
                video.style.transform = (k > 1.0005) ? ('scale(' + k + ')') : '';
                video.setAttribute('data-hz', '1');
                this._hzApplied = true;
            }

            _hzClear(video) {
                if (!video || video.getAttribute('data-hz') !== '1') {
                    this._hzApplied = false;
                    return;
                }
                video.style.transform = '';
                video.removeAttribute('data-hz');
                this._hzApplied = false;
            }

            // Enforce (or clean up) the selected mode on a live <video>.
            _sync(video) {
                // _sync runs on every media event (loadedmetadata/play/pause/resize/
                // mutation/setAspectRatio) -> a safe place to invalidate the per-video
                // aspect cache (a new item reuses the same <video> element).
                _aspectCache.video = null;
                _aspectCache.value = null;

                var mode = null;
                try { mode = this._appSettings ? this._appSettings.aspectRatio() : null; }
                catch (e) { mode = null; }

                if (mode === 'halfzoom') {
                    if (video) this._hzApply(video);
                } else {
                    this._hzClear(video);
                }
            }

            _init() {
                var pm = this._pm;
                if (!pm || typeof pm.getSupportedAspectRatios !== 'function') {
                    console.warn('[halfzoom] playbackManager not available; plugin inactive.');
                    return;
                }

                var self = this;

                // 1) Menu: append the entry after "cover", before "fill".
                var origRatios = pm.getSupportedAspectRatios;
                pm.getSupportedAspectRatios = function (player) {
                    var list;
                    try { list = origRatios.call(pm, player) || []; }
                    catch (e) { list = []; }
                    var out = list.slice();
                    for (var i = 0; i < out.length; i++) {
                        if (out[i].id === 'halfzoom') return out; // already present
                    }
                    var entry = { id: 'halfzoom', name: self.displayName('halfzoom') };
                    var at = out.length;
                    for (i = 0; i < out.length; i++) {
                        if (out[i].id === 'cover') { at = i + 1; break; }
                    }
                    out.splice(at, 0, entry);
                    return out;
                };

                // 2) Write path: persist + apply (player does the persistence),
                //    then enforce/clean up the rendering.
                var origSet = pm.setAspectRatio;
                pm.setAspectRatio = function (val, player) {
                    var r;
                    try { r = origSet.call(pm, val, player); }
                    catch (e) { r = undefined; }
                    try { self._sync(currentVideo()); } catch (e) { /* ignore */ }
                    return r;
                };

                // 3) Read/refresh path: (re)apply whenever a video is ready or the
                //    layout changes. Capture-phase listeners fire for non-bubbling
                //    media events on any descendant <video>.
                var onEvt = function () {
                    try { self._sync(currentVideo()); } catch (e) { /* ignore */ }
                };
                document.addEventListener('loadedmetadata', onEvt, true);
                document.addEventListener('loadeddata', onEvt, true);
                document.addEventListener('play', onEvt, true);
                document.addEventListener('pause', onEvt, true);
                window.addEventListener('resize', onEvt);

                // Safety net: catch a <video> created before the listeners above see it.
                if (typeof MutationObserver !== 'undefined' && document.body) {
                    var mo = new MutationObserver(function () {
                        try { self._sync(currentVideo()); } catch (e) { /* ignore */ }
                    });
                    mo.observe(document.body, { childList: true, subtree: true });
                }
            }
        };
    };
})();
