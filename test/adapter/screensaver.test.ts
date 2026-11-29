import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeEvent, type FakeMedia, flush, loadAdapter, logged, TIZEN_10 } from '../helpers/adapter.ts';

const OFF = 0;
const ON = 1;

test('the screen saver is off during the playback only', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;

    media!.play();
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);
    await flush();
    media!.play(); // already playing: no event, no call
    media!.pause();
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [OFF, ON]);
    assert.equal(adapter.calls.screenSaverAttempts, 2);
});

test('a change during a call waits for its answer', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    media!.play();
    media!.pause(); // the TV has not answered the OFF yet
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [OFF, ON]);
});

test('the screen saver stays off while one of several media plays, and comes back at the end', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 2 });
    const [video, theme] = adapter.medias;

    video!.play();
    theme!.play();
    await flush();
    theme!.pause();
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);

    video!.finish();
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [OFF, ON]);
});

test('an audio element counts as a playback too', async () => {
    const adapter = loadAdapter(TIZEN_10);
    const audio = adapter.addMedia('audio');
    audio.play();
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);
});

test('a player removed while playing (Stop) is noticed by the check every 5 s, which then stops', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    media!.play();
    await flush();
    media!.remove(); // no media event

    await adapter.advance(4999);
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);
    await adapter.advance(1);
    assert.deepEqual(adapter.calls.screenSaver, [OFF, ON]);
    await adapter.advance(60_000);
    assert.deepEqual(adapter.calls.screenSaver, [OFF, ON]);
    assert.equal(adapter.clock.pending, 0); // the check every 5 s is gone
});

test('a source emptied (Stop) or a media error turns the screen saver back on at once, not at the 5 s check', async () => {
    const ends: [string, (media: FakeMedia) => void][] = [
        ['emptied', (media) => media.empty()],
        ['error', (media) => {
            media.paused = true; // the player stops on the error, without a 'pause' event
            media.fail();
        }]
    ];
    for (const [name, end] of ends) {
        const adapter = loadAdapter(TIZEN_10, { medias: 1 });
        const [media] = adapter.medias;
        media!.play();
        await flush();
        end(media!);
        await flush();
        assert.deepEqual(adapter.calls.screenSaver, [OFF, ON], name);
    }
});

test('events of other elements are ignored', async () => {
    const adapter = loadAdapter(TIZEN_10, { html: '<div id="other"></div>', medias: 1 });
    adapter.medias[0]!.play();
    await flush();
    // e.g. a 'pause' of a custom element: not a media
    adapter.document.querySelector('#other')!.dispatchEvent(new FakeEvent('pause'));
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);
});

test('a failed call is retried after 5 s, then less and less often, and the delay starts again after a success', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, screenSaverFailures: 2 });
    const [media] = adapter.medias;

    media!.play();
    assert.equal(adapter.calls.screenSaverAttempts, 1);
    await adapter.advance(4999);
    assert.equal(adapter.calls.screenSaverAttempts, 1);
    await adapter.advance(1);
    assert.equal(adapter.calls.screenSaverAttempts, 2); // failed again: next one in 10 s
    await adapter.advance(9999);
    assert.equal(adapter.calls.screenSaverAttempts, 2);
    await adapter.advance(1);
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);
    assert.deepEqual(logged(adapter, 'warn'), ['setScreenSaver failed', 'setScreenSaver failed']);

    media!.pause();
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [OFF, ON]);
});

test('pause and play while a retry is scheduled do not schedule another one', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, screenSaverFailures: 100 });
    const [media] = adapter.medias;
    media!.play();
    await flush(); // failed: retried in 5 s
    const pending = adapter.clock.pending;
    for (let i = 0; i < 3; i++) {
        media!.pause();
        await flush();
        media!.play(); // a new call, that fails too
        await flush();
    }
    assert.equal(adapter.calls.screenSaverAttempts, 4);
    assert.equal(adapter.clock.pending, pending);

    await adapter.advance(5_000); // one retry, and the next one in 10 s
    assert.equal(adapter.calls.screenSaverAttempts, 5);
    await adapter.advance(9_999);
    assert.equal(adapter.calls.screenSaverAttempts, 5);
    await adapter.advance(1);
    assert.equal(adapter.calls.screenSaverAttempts, 6);
});

test('a call that throws is retried the same way', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, screenSaverFailures: 1, screenSaverFailure: 'throw' });
    adapter.medias[0]!.play();
    assert.deepEqual(adapter.calls.screenSaver, []);
    await adapter.advance(5000);
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);
    assert.equal(adapter.calls.screenSaverAttempts, 2);
});

test('the retry delay doubles up to 60 s at most', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, screenSaverFailures: 100 });
    adapter.medias[0]!.play();

    await adapter.advance(5_000 + 10_000 + 20_000 + 40_000); // retries after 5, 10, 20 and 40 s
    assert.equal(adapter.calls.screenSaverAttempts, 5);
    await adapter.advance(59_999); // then 60 s, not 80 s
    assert.equal(adapter.calls.screenSaverAttempts, 5);
    await adapter.advance(1);
    assert.equal(adapter.calls.screenSaverAttempts, 6);
    await adapter.advance(60_000);
    assert.equal(adapter.calls.screenSaverAttempts, 7);
});

test('without the appcommon API, the playback goes on', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, appcommon: false });
    await adapter.medias[0]!.play();
    await adapter.advance(10_000);
    assert.equal(adapter.medias[0]!.paused, false);
    assert.deepEqual(adapter.calls.errors, []);
    assert.equal(adapter.calls.screenSaverAttempts, 0);
});


// --- A call the TV never answers ----------------------------------------------------------------

/** setScreenSaver of the TV that never answers: its callbacks are kept */
function silentScreenSaver(adapter: ReturnType<typeof loadAdapter>): { calls: number[]; answers: (() => void)[] } {
    const appcommon = (adapter.window.webapis as { appcommon: { setScreenSaver: unknown } }).appcommon;
    const silent = { calls: [] as number[], answers: [] as (() => void)[] };
    appcommon.setScreenSaver = (state: number, onSuccess: () => void): void => {
        silent.calls.push(state);
        silent.answers.push(onSuccess);
    };
    return silent;
}

test('a call without answer is given up after 10 s, not before, then retried', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const silent = silentScreenSaver(adapter);
    const [media] = adapter.medias;
    media!.play();
    assert.deepEqual(silent.calls, [OFF]);

    await adapter.advance(9_999);
    media!.pause();
    media!.play(); // still waiting for the answer: no new call
    assert.deepEqual(silent.calls, [OFF]);
    assert.deepEqual(logged(adapter, 'warn'), []);

    await adapter.advance(1);
    assert.deepEqual(logged(adapter, 'warn'), ['setScreenSaver did not answer']);
    await adapter.advance(4_999);
    assert.deepEqual(silent.calls, [OFF]);
    await adapter.advance(1);
    assert.deepEqual(silent.calls, [OFF, OFF]);
});

test('a late answer, after the 10 s, changes nothing', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const silent = silentScreenSaver(adapter);
    const [media] = adapter.medias;
    media!.play();
    await adapter.advance(15_000); // given up, then retried: the second call waits
    assert.deepEqual(silent.calls, [OFF, OFF]);

    silent.answers[0]!(); // the first call answers now
    media!.pause();
    await flush();
    assert.deepEqual(silent.calls, [OFF, OFF]); // the second call still waits
    assert.deepEqual(adapter.calls.errors, []);

    silent.answers[1]!(); // OFF confirmed, the media is paused: ON
    assert.deepEqual(silent.calls, [OFF, OFF, ON]);
    silent.answers[2]!();
    await adapter.advance(60_000); // the guards of the answered calls are gone
    assert.deepEqual(logged(adapter, 'warn'), ['setScreenSaver did not answer']);
    assert.equal(adapter.clock.pending, 0);
});
