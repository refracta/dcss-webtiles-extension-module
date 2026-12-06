import assert from 'node:assert/strict';
import test from 'node:test';
import {playRandomRecording} from './lobby-actions.js';

const minimum = 10 * 1024 * 1024;
const catalog = 'https://wtrec-json.nemelex.cards/random-recordings.json';
const archive = 'https://wtrec.nemelex.cards/wtrec/user/';
const entry = (name, size) => ({url: archive + name, size});
const download = size => new Response(new Blob([new Uint8Array(size)]));

test('one catalog fetch covers both archives and retries other candidates from the same response', async t => {
    const calls = [];
    const match = 'https://wtrec-v2.nemelex.cards/wtrec/user/match.zip';
    t.mock.method(Math, 'random', () => 0);
    t.mock.method(globalThis, 'fetch', async url => {
        calls.push(url);
        if (url === catalog) return Response.json([
            entry('gone.wtrec', minimum), entry('short.wtrec', minimum - 1),
            {url: match, size: minimum}, entry('broken.wtrec', minimum + 1), entry('stale.wtrec', minimum)
        ]);
        if (url === archive + 'gone.wtrec') return new Response(null, {status: 404});
        if (url === archive + 'stale.wtrec') return download(1);
        return download(url.endsWith('broken.wtrec') ? minimum + 1 : minimum);
    });
    const played = [];
    await playRandomRecording(AbortSignal.timeout(5000), blob => {
        played.push(blob.size);
        if (blob.size === minimum + 1) throw new Error('Unreadable recording');
    });
    assert.deepEqual(played, [minimum + 1, minimum]);
    assert.deepEqual(calls, [catalog, archive + 'gone.wtrec', archive + 'stale.wtrec', archive + 'broken.wtrec', match]);
});

test('refreshes a temporarily unavailable or empty catalog until a recording appears', async t => {
    t.mock.timers.enable({apis: ['setTimeout']});
    let reads = 0;
    t.mock.method(globalThis, 'fetch', async url => {
        if (url !== catalog) return download(minimum);
        reads++;
        if (reads === 1) return new Response(null, {status: 503});
        if (reads === 2) return Response.json([]);
        return Response.json([entry('new.wtrec', minimum)]);
    });
    let selected;
    const pending = playRandomRecording(AbortSignal.timeout(5000), blob => { selected = blob; });
    for (let i = 1; i <= 2; i++) {
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(reads, i);
        t.mock.timers.tick(5000);
    }
    await pending;
    assert.equal(selected.size, minimum);
    assert.equal(reads, 3);
});
