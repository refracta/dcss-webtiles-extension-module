import assert from 'node:assert/strict';
import test from 'node:test';
import {playRandomRecording} from './lobby-actions.js';

const minimum = 10 * 1024 * 1024;
const v1 = 'https://wtrec-json.nemelex.cards/wtrec/';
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
        if (url.startsWith(v1)) {
            folders.push(url);
            return Response.json(folders.length < 64
                ? [file('small.wtrec', minimum - 1), file('boundary.wtrec', minimum), file('other.json', minimum + 2)]
                : [file('a.wtrec', minimum + 2), file('b.wtrec', minimum + 1)]);
        }
        downloads.push(url);
        return download(minimum + 1);
    });
    let picked, sourceUrl;
    await playRandomRecording(AbortSignal.timeout(5000), (blob, url) => {
        picked = blob;
        sourceUrl = url;
    });
    assert.equal(folders[0], v1 + 'player35/');
    assert.equal(folders.length, 64);
    assert.equal(new Set(folders).size, folders.length);
    assert.deepEqual(downloads, [folders.at(-1).replace('wtrec-json.', 'wtrec.') + 'b.wtrec']);
    assert.equal(picked.size, minimum + 1);
    assert.equal(sourceUrl, downloads[0]);
});

test('uses only the original archive and retries files from the same player listing', async t => {
    const listings = [];
    const downloads = [];
    t.mock.method(globalThis, 'fetch', async url => {
        if (url.startsWith(v1)) {
            listings.push(url);
            if (url === v1) return Response.json([directory('Some User')]);
            return Response.json([
                file('one:00.wtrec', minimum + 1), file('two.zip', minimum + 2),
                file('three.wtrec', minimum + 3), file('four.wtrec', minimum + 4)
            ]);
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
    assert.deepEqual(listings, [v1, v1 + 'Some%20User/']);
    assert.deepEqual(new Set(downloads), new Set([
        'https://wtrec.nemelex.cards/wtrec/Some%20User/one%3A00.wtrec',
        'https://wtrec.nemelex.cards/wtrec/Some%20User/two.zip',
        'https://wtrec.nemelex.cards/wtrec/Some%20User/three.wtrec',
        'https://wtrec.nemelex.cards/wtrec/Some%20User/four.wtrec'
    ]));
    assert.equal(downloads.length, 4);
    assert.equal(plays, 2);
});

test('refreshes exhausted player lists if the archive was unavailable', async t => {
    t.mock.timers.enable({apis: ['setTimeout']});
    let reads = 0;
    t.mock.method(globalThis, 'fetch', async url => {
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
