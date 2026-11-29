/**
 * Mutants of the built adapter for npm run test:mutation (scripts/mutation.ts): each one is a
 * targeted change of www/tizen.js that the adapter tests (test/adapter/) must detect. They pin the
 * behaviours that are easy to break without a failing test: a surviving mutant is a missing test.
 *
 * One per line: the part (src/<part>.ts in www/tizen.js), the code to find there (exactly once, in
 * the output of tsc), its replacement, and why a test must see it. test/scripts/mutation.test.ts
 * checks that every needle is still in www/tizen.js: when src/ changes, update the needle.
 */
export interface Mutant {
    part: string;
    find: string;
    replace: string;
    why: string;
}

export const MUTANTS: readonly Mutant[] = [
    // Screen saver (src/screensaver.ts)
    { part: 'screensaver', find: "'ended', 'emptied', 'error']", replace: "'ended', 'error']", why: 'a source emptied (Stop) turns the screen saver back on at once' },
    { part: 'screensaver', find: "'emptied', 'error']", replace: "'emptied']", why: 'a media error turns the screen saver back on at once' },
    { part: 'screensaver', find: '    if (screenSaverRetry)\n        return;\n', replace: '', why: 'one retry timer at a time, whatever the events meanwhile' },
    { part: 'screensaver', find: 'const SCREEN_SAVER_CALL_TIMEOUT = 10000;', replace: 'const SCREEN_SAVER_CALL_TIMEOUT = 20000;', why: 'a call without answer is given up after 10 s' },
    { part: 'screensaver', find: '        if (settled)\n            return false;\n', replace: '', why: 'a late answer, after the guard, changes nothing' },

    // Playback reports (src/background.ts)
    { part: 'background', find: '        reportCheck = 0;\n        // Paused', replace: '        // Paused', why: 'a playback paused at the check is checked again from its next playing' },
    { part: 'background', find: 'if (!api || trackedClients.has(api))', replace: 'if (!api)', why: 'the reports are hooked once per API client' },
    { part: 'background', find: 'if (src !== undefined && src !== media.currentSrc)\n            resetPlaybackReports();\n', replace: '', why: 'a new source in the same media is a new playback, warned again' },
    { part: 'background', find: "    document.addEventListener('emptied', onPlaybackEnd, true);\n", replace: '', why: 'a source emptied ends the playback: the next one is warned again' },
    { part: 'background', find: "    document.addEventListener('ended', onPlaybackEnd, true);\n", replace: '', why: 'an ended playback cancels its report check' },
    { part: 'background', find: '    reportWarned = false;\n}', replace: '}', why: 'each playback without reports is warned' },

    // Restart after a long background (src/background.ts)
    { part: 'background', find: 'media.duration === Infinity', replace: '!isFinite(media.duration)', why: 'a NaN duration (not known yet) is not live TV' },
    { part: 'background', find: "            document.removeEventListener('loadstart', onLoad, true);\n", replace: '', why: 'the wait for the new source removes its listener' },
    { part: 'background', find: '            if (target.currentSrc !== src)\n                done(true);', replace: '            done(true);', why: 'the same source reloaded is not the new playback' },
    { part: 'background', find: '            if (target !== media && target.localName !== media.localName)\n                return;\n', replace: '', why: 'a theme song (audio) is not the new playback of a video' },
    { part: 'background', find: 'const RESTART_CHECK_DELAY = 8000;', replace: 'const RESTART_CHECK_DELAY = 9000;', why: 'an undelivered command is sent again after 8 s' },
    { part: 'background', find: 'const RESTART_RETRY_DELAY = 2500;', replace: 'const RESTART_RETRY_DELAY = 3000;', why: 'a failed attempt is retried after 2.5 s' },
    { part: 'background', find: ' || eventPlaying.has(media))', replace: ')', why: 'a pause of Tizen whose event is not delivered yet at the hide is resumed' },
    { part: 'background', find: '        eventPlaying.add(media);\n', replace: '', why: 'a pause of Tizen whose event is not delivered yet at the hide is resumed' },
    { part: 'background', find: '() => document.hidden || !media.isConnected || media.currentSrc !== src', replace: '() => !media.isConnected || media.currentSrc !== src', why: 'the app hidden again during the retries gives up' },
    { part: 'background', find: '() => document.hidden || !media.isConnected || media.currentSrc !== src', replace: '() => document.hidden || media.currentSrc !== src', why: 'the player removed during the retries gives up' },
    { part: 'background', find: '() => document.hidden || !media.isConnected || media.currentSrc !== src', replace: '() => document.hidden || !media.isConnected', why: 'another source played during the retries gives up' },
    { part: 'background', find: '            if (abandoned())\n                return false;\n            const loaded', replace: '            const loaded', why: 'the app hidden while the session is fetched: the command is not sent' },

    // Tizen settings (src/settings.ts), and their effects
    { part: 'settings', find: "    if (page.querySelector('.' + SETTINGS_ENTRY_CLASS))\n        return;\n", replace: '', why: 'the Settings page shown again keeps one Tizen entry' },
    { part: 'settings', find: " || page.id !== PREFERENCES_PAGE_ID)", replace: ')', why: 'the Tizen entry is added to the Settings page only' },
    { part: 'settings', find: "if (!section?.querySelector('a.listItem-border'))", replace: 'if (!section)', why: 'a Settings page without its native entries gets no Tizen entry' },
    { part: 'settings', find: '        click.preventDefault();\n', replace: '', why: 'the # link of the Tizen entry is not followed' },
    { part: 'settings', find: "    if (value === 'false')\n        return false;\n", replace: '', why: 'a setting turned off stays off' },
    { part: 'settings', find: "    if (value === 'true')\n        return true;\n", replace: '', why: 'a setting turned on stays on' },
    { part: 'settings', find: 'return setting.defaultValue;', replace: 'return false;', why: 'the restart and the Back hide are on by default' },
    { part: 'settings', find: "        DEBUG = value;\n", replace: '', why: 'the debug logs change at once, without a restart' },
    { part: 'settings', find: "return /^fr/i.test(lang) ? 'fr' : 'en';", replace: "return /^fr-/i.test(lang) ? 'fr' : 'en';", why: 'any French (fr, fr-FR) gives the French labels' },
    { part: 'settings', find: "document.documentElement.getAttribute('lang') || navigator.language || ''", replace: "navigator.language || ''", why: 'the language of jellyfin-web comes before the one of the TV' },
    { part: 'settings', find: '    if (settingsDialog)\n        return;\n    const lang', replace: '    const lang', why: 'one dialog at a time' },
    { part: 'settings', find: '    e.stopImmediatePropagation();\n    const items', replace: '    const items', why: 'no key of the open dialog goes to jellyfin-web' },
    { part: 'settings', find: '    e.preventDefault();\n    e.stopImmediatePropagation();\n    const items', replace: '    e.stopImmediatePropagation();\n    const items', why: 'the keys of the open dialog have no default action' },
    { part: 'settings', find: 'items[Math.max(index - 1, 0)]', replace: 'items[index - 1]', why: 'Up with the focus outside the dialog goes to its first option' },
    { part: 'settings', find: 'key === KEY_BACK || key === KEY_ESCAPE', replace: 'key === KEY_ESCAPE', why: 'Back closes the dialog' },
    { part: 'settings', find: 'key === KEY_BACK || key === KEY_ESCAPE', replace: 'key === KEY_BACK', why: 'Escape closes the dialog' },
    { part: 'settings', find: '        else if (focused) {\n            closeSettingsDialog();', replace: '        else if (focused) {', why: 'Enter on Close closes the dialog' },
    { part: 'settings', find: '    dialog.opener.focus();\n', replace: '', why: 'the focus goes back to the Tizen entry when the dialog closes' },
    { part: 'settings', find: '    dialog.backdrop.remove();\n', replace: '', why: 'the backdrop goes with the dialog' },
    { part: 'settings', find: "input.addEventListener('change', () => writeSetting(name, input.checked));", replace: '', why: 'a pointer click on a checkbox is stored' },
    { part: 'settings', find: 'choice.values.some(([known]) => known === value) ? value : choice.defaultValue', replace: '(value ?? choice.defaultValue)', why: 'an unknown stored value of a selector is its default' },
    { part: 'settings', find: 'return readStorage(key) ?? settingValues.get(key) ?? null;', replace: 'return readStorage(key);', why: 'a change that localStorage cannot write applies until the restart' },
    { part: 'settings', find: 'values[(index + step + values.length) % values.length]', replace: 'values[(index + step) % values.length]', why: 'Left on the first value of a selector goes to the last one' },
    { part: 'settings', find: 'key === KEY_RIGHT ? 1 : -1', replace: '1', why: 'Left goes back through the values of a selector' },
    { part: 'settings', find: 'else if (choice) {\n            cycleChoice(choice, 1, dialog.lang);', replace: 'else if (choice) {', why: 'Enter changes a selector, it does not close the dialog' },
    { part: 'settings', find: "button.addEventListener('click', () => cycleChoice(button, 1, lang));", replace: '', why: 'a pointer click changes a selector' },
    { part: 'settings', find: "    item.scrollIntoView({ block: 'nearest' });\n", replace: '', why: 'the focused option of the dialog is scrolled into view' },
    { part: 'settings', find: '    if (name === \'blockScreenSaver\')\n        refreshScreenSaver();\n', replace: '', why: 'the screen saver block changed during a playback applies at once' },
    { part: 'settings', find: 'return read() || NOT_AVAILABLE;', replace: 'return read() ?? NOT_AVAILABLE;', why: 'an About value the TV cannot give is a dash' },
    { part: 'settings', find: 'escapeHtml(value)', replace: 'value', why: 'the About values of the TV are text, not markup' },
    { part: 'settings', find: "AppInfo.appVersion === '0.0.0' ? undefined : AppInfo.appVersion", replace: 'AppInfo.appVersion', why: 'the placeholder app version is not shown as a version' },
    { part: 'keys', find: 'return setting ? readChoice(setting) : undefined;', replace: 'return setting ? CHOICES[setting].defaultValue : undefined;', why: 'the colour keys follow the Tizen settings' },
    { part: 'keys', find: " && action !== 'search' && (", replace: ' && (', why: 'the search of a colour key works on every page' },
    { part: 'keys', find: "e.keyCode !== KEY_PAUSE && action !== 'search' && (", replace: "action !== 'search' && (", why: 'Pause works on every page' },
    { part: 'keys', find: "    if (keyCode === KEY_CAPTION)\n        return 'subtitles';\n", replace: '', why: 'CC stays the subtitles' },
    { part: 'keys', find: "    if (keyCode === KEY_MTS)\n        return 'audio';\n", replace: '', why: 'MTS stays the audio track' },
    { part: 'background', find: 'now - hiddenAt >= getRestartDelay()', replace: 'now - hiddenAt >= 60000', why: 'the restart delay of the Tizen settings is used' },
    { part: 'screensaver', find: 'const enabled = !blocking || !isPlaying();', replace: 'const enabled = !isPlaying();', why: 'the screen saver is not blocked when turned off in the Tizen settings' },
    { part: 'screensaver', find: 'if (!blocking && screenSaverEnabled) {', replace: 'if (false) {', why: 'a scheduled retry is cancelled when the block is turned off' },
    { part: 'links', find: "if (readChoice('externalLinks') === 'ignore') {", replace: 'if (false) {', why: 'external links ignored in the Tizen settings do not open' },
    { part: 'shell', find: "if (readSetting('disableHevc'))", replace: 'if (true)', why: 'HEVC is kept by default' },
    { part: 'profile', find: '        if (!directPlay.VideoCodec)\n            return true;\n', replace: '', why: 'HEVC disabled: a direct play profile without codec list is kept' },
    { part: 'profile', find: "removeFromList(transcoding.VideoCodec, HEVC_CODECS) || 'h264'", replace: 'removeFromList(transcoding.VideoCodec, HEVC_CODECS)', why: 'HEVC disabled: a transcoding left without video codec gets H.264' },
    { part: 'profile', find: "(codecProfile.Codec ?? '').toLowerCase()", replace: "(codecProfile.Codec ?? '')", why: 'HEVC disabled: its codec profiles go whatever their case' },
    { part: 'profile', find: 'return !!directPlay.VideoCodec;', replace: 'return true;', why: 'HEVC disabled: a direct play profile left without codec goes' },
    { part: 'profile', find: '    if (isVideoLimitedTo1080p())\n        return Math.min(width, FULL_HD_WIDTH);\n', replace: '', why: 'the 1080p limit caps the widest video of the profile' },
    { part: 'display', find: 'Math.min(systeminfo.resolutionWidth, FULL_HD_WIDTH)', replace: 'FULL_HD_WIDTH', why: 'the 1080p limit does not raise a smaller screen' },
    { part: 'display', find: 'limited ? Math.min(systeminfo.resolutionHeight, FULL_HD_HEIGHT) : ', replace: '', why: 'the 1080p limit caps the screen height too' },
    { part: 'main', find: "    ['settings', installSettings],\n    ['keys', installKeys],", replace: "    ['keys', installKeys],\n    ['settings', installSettings],", why: 'the keys of the dialog are not seen by src/keys.ts (a Back that closes it is not a Back to exit)' },
    { part: 'background', find: " && readSetting('restartAfterBackground')", replace: '', why: 'the restart turned off in the Tizen settings sends no PlayNow' },
    { part: 'shell', find: "readSetting('backHidesApp') && ", replace: '', why: 'Back hide turned off in the Tizen settings quits' },
    { part: 'core', find: "DEBUG = readSetting('debug');", replace: "DEBUG = false;", why: 'the stored debug logs are on at the start' },

    // Display (src/display.ts)
    { part: 'display', find: 'panelScale ??=', replace: 'panelScale =', why: 'the panel is read once from the product info' }
];
