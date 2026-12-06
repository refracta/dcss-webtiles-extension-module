import assert from 'node:assert/strict';
import test from 'node:test';
import {fetchRandomRecording} from './lobby-actions.js';

const minimum = 10 * 1024 * 1024;
const user = name => ({type: 'directory', name});
const file = (name, size) => ({type: 'file', name, size});
const download = size => new Response(new Blob([new Uint8Array(size)]));

test('searches beyond 30 users per archive and continues past failed or undersized downloads', async t => {
    const visited = new Set();
    const downloads = [];
    t.mock.method(globalThis, 'fetch', async url => {
        const {pathname, hostname} = new URL(url);
        if (pathname === '/wtrec/') {
            return Response.json(Array.from({length: 40}, (_, i) => user(String(i))));
        }
        if (hostname.includes('-json.')) {
            assert.ok(!visited.has(url));
            visited.add(url);
            if (visited.size === 61) return Response.json([file('gone.wtrec', minimum)]);
            if (visited.size === 62) return Response.json([file('stale.wtrec', minimum)]);
            if (visited.size === 63) return Response.json([file('match.zip', minimum)]);
            return Response.json([file('short.wtrec', minimum - 1)]);
        }
        const name = pathname.split('/').pop();
        downloads.push(name);
        if (name === 'gone.wtrec') return new Response(null, {status: 404});
        return download(name === 'stale.wtrec' ? 1 : minimum);
    });
    const result = await fetchRandomRecording(AbortSignal.timeout(5000));
    assert.equal(result.size, minimum);
    assert.deepEqual(downloads, ['gone.wtrec', 'stale.wtrec', 'match.zip']);
    assert.equal(visited.size, 63);
});

test('refreshes exhausted indexes, including an archive that was temporarily unavailable', async t => {
    t.mock.timers.enable({apis: ['setTimeout']});
    let roots = 0;
    t.mock.method(globalThis, 'fetch', async url => {
        if (new URL(url).pathname === '/wtrec/') {
            roots++;
            if (roots <= 2) return roots === 1 ? Response.json([]) : new Response(null, {status: 503});
            return Response.json([user('new')]);
        }
        if (url.endsWith('/new/')) return Response.json([file('new.wtrec', minimum)]);
        return download(minimum);
    });
    const pending = fetchRandomRecording(AbortSignal.timeout(5000));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(roots, 2);
    t.mock.timers.tick(5000);
    assert.equal((await pending).size, minimum);
    assert.equal(roots, 4);
});
