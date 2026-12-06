import assert from 'node:assert/strict';
import test from 'node:test';
import {playRandomRecording} from './lobby-actions.js';

const minimum = 10 * 1024 * 1024;
const v1 = 'https://wtrec-json.nemelex.cards/wtrec/';
const v2 = 'https://wtrec-v2-json.nemelex.cards/wtrec/';
const directory = name => ({type: 'directory', name});
const file = (name, size) => ({type: 'file', name, size});
const download = size => ({ok: true, blob: async () => new Blob([new Uint8Array(size)])});

test('tries distinct random players until one has a recording over 10 MiB', async t => {
    const players = Array.from({length: 70}, (_, i) => directory('player' + i));
    const folders = [];
    const downloads = [];
    t.mock.method(Math, 'random', () => 0.5);
    t.mock.method(globalThis, 'fetch', async url => {
        if (url === v1) return Response.json(players);
        if (url === v2) return Response.json([]);
        if (url.startsWith(v1)) {
            folders.push(url);
            return Response.json(folders.length < 64
                ? [file('small.wtrec', minimum - 1), file('boundary.wtrec', minimum), file('other.json', minimum + 2)]
                : [file('a.wtrec', minimum + 2), file('b.wtrec', minimum + 1)]);
        }
        downloads.push(url);
        return download(minimum + 1);
    });
    let picked;
    await playRandomRecording(AbortSignal.timeout(5000), blob => { picked = blob; });
    assert.equal(folders[0], v1 + 'player35/');
    assert.equal(folders.length, 64);
    assert.equal(new Set(folders).size, folders.length);
    assert.deepEqual(downloads, [folders.at(-1).replace('wtrec-json.', 'wtrec.') + 'b.wtrec']);
    assert.equal(picked.size, minimum + 1);
});

test('pools one player’s two archive folders and retries files without listing the player again', async t => {
    const folders = [];
    const downloads = [];
    t.mock.method(globalThis, 'fetch', async url => {
        if (url === v1) return Response.json([directory('Some User')]);
        if (url === v2) return Response.json([directory('some user')]);
        if (url.startsWith(v1) || url.startsWith(v2)) {
            folders.push(url);
            return Response.json([file('one:00.wtrec', minimum + 1), file('two.zip', minimum + 2)]);
        }
        downloads.push(url);
        if (downloads.length === 1) return new Response(null, {status: 404});
        if (downloads.length === 2) return download(minimum);
        return download(minimum + 1);
    });
    let plays = 0;
    await playRandomRecording(AbortSignal.timeout(5000), () => {
        if (++plays === 1) throw new Error('Unreadable recording');
    });
    assert.deepEqual(folders.sort(), [v1 + 'Some%20User/', v2 + 'some%20user/'].sort());
    assert.deepEqual(new Set(downloads), new Set([
        'https://wtrec.nemelex.cards/wtrec/Some%20User/one%3A00.wtrec',
        'https://wtrec.nemelex.cards/wtrec/Some%20User/two.zip',
        'https://wtrec-v2.nemelex.cards/wtrec/some%20user/one%3A00.wtrec',
        'https://wtrec-v2.nemelex.cards/wtrec/some%20user/two.zip'
    ]));
    assert.equal(downloads.length, 4);
    assert.equal(plays, 2);
});

test('refreshes exhausted player lists if the archive was unavailable', async t => {
    t.mock.timers.enable({apis: ['setTimeout']});
    let reads = 0;
    t.mock.method(globalThis, 'fetch', async url => {
        if (url === v2) return Response.json([]);
        if (url === v1) return ++reads === 1
            ? new Response(null, {status: 503}) : Response.json([directory('new')]);
        if (url === v1 + 'new/') return Response.json([file('new.wtrec', minimum + 1)]);
        return download(minimum + 1);
    });
    let selected;
    const pending = playRandomRecording(AbortSignal.timeout(5000), blob => { selected = blob; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(reads, 1);
    t.mock.timers.tick(5000);
    await pending;
    assert.equal(selected.size, minimum + 1);
    assert.equal(reads, 2);
});
