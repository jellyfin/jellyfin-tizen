import { parseHTML } from 'linkedom';
import path from 'path';
import { defineConfig, normalizePath } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';

// Allow overriding of jellyfin-web directory
let WEB_DIR = process.env.JELLYFIN_WEB_DIR || 'node_modules/jellyfin-web/dist';
WEB_DIR = normalizePath(path.resolve(WEB_DIR));
console.info('Using jellyfin-web from', WEB_DIR);

const stripBase = normalizePath(path.relative('.', WEB_DIR)).replaceAll('../', '').split('/').length;

/** Add required tags to index.html */
async function modifyIndex(html: string) {
    const { document } = parseHTML(html);

    // inject CSP meta tag
    const meta = document.createElement('meta');
    meta.setAttribute('http-equiv', 'Content-Security-Policy');
    meta.setAttribute('content', 'default-src * \'self\' \'unsafe-inline\' \'unsafe-eval\' blob: data: gap: file: filesystem: ws: wss:;');
    document.head.appendChild(meta);

    // Search for injected main.bundle
    const apploader = document.querySelector('script[src^=main]');

    if (!apploader) throw new Error('[modifyIndex] main.bundle not found');

    console.debug('Found injected main.bundle');
    apploader.setAttribute('defer', '');

    const injectTarget = apploader.parentNode;

    if (!injectTarget) throw new Error('[modifyIndex] apploader has no parent');

    // inject webapis.js
    const webapis = document.createElement('script');
    webapis.setAttribute('src', '$WEBAPIS/webapis/webapis.js');
    injectTarget.insertBefore(webapis, apploader);

    // inject appMode script
    const appMode = document.createElement('script');
    appMode.text = 'window.appMode=\'cordova\';';
    injectTarget.insertBefore(appMode, apploader);

    // inject tizen.js
    const tizen = document.createElement('script');
    tizen.setAttribute('src', '../tizen.js');
    tizen.setAttribute('defer', '');
    injectTarget.insertBefore(tizen, apploader);

    return document.toString().replaceAll('\r', '');
};

export default defineConfig({
    build: {
        emptyOutDir: true,
        minify: false,
        outDir: normalizePath(path.resolve(import.meta.dirname, 'dist')),
        rollupOptions: {
            output: {
                entryFileNames: '[name].js',
                chunkFileNames: '[name].js',
                assetFileNames: '[name].[ext]'
            }
        }
    },
    input: [
        'index.html',
        'tizen.js'
    ],
    plugins: [
        viteStaticCopy({
            targets: [
                {
                    src: [
                        WEB_DIR,
                        '!' + WEB_DIR + '/**/*.map',
                        '!' + WEB_DIR + '/index.html'
                    ],
                    dest: 'www',
                    rename: { stripBase }
                },
                {
                    src: WEB_DIR + '/index.html',
                    dest: 'www',
                    rename: { stripBase },
                    transform: {
                        encoding: 'utf8',
                        handler: modifyIndex
                    }
                },
                {
                    src: [
                        'config.xml',
                        'icon.png'
                    ],
                    dest: '.'
                }
            ]
        })
    ],
    root: 'src'
});
