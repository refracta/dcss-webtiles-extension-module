import assert from 'node:assert/strict';
import test from 'node:test';
import {ReplayTimeline} from './replay-timeline.js';
import {createReplayClient, readRecording, recordingArchive} from './replay-client.js';

test('classifies WTRec links by their exact HTTPS archive host', () => {
    const path = '/wtrec/player/12%3A34.wtrec';
    for (const suffix of ['', '-json']) {
        assert.equal(recordingArchive(`https://wtrec-v2${suffix}.nemelex.cards${path}`), 'v2');
        assert.equal(recordingArchive(`https://wtrec${suffix}.nemelex.cards${path}?from=wtrec-v2.nemelex.cards`), 'v1');
    }
    for (const url of [undefined, 'local.wtrec', 'http://wtrec-v2.nemelex.cards/',
        'https://wtrec-v2.nemelex.cards.example.org/', 'https://wtrec-v2.nemelex.cards:8443/',
        'blob:https://wtrec-v2.nemelex.cards/id']) {
        assert.equal(recordingArchive(url), null);
    }
});

function fixture(changes, apply = () => {}) {
    let state = {};
    let rendered;
    const events = [];
    const data = changes.map((fields, index) => ({...fields, wtrec: {type: 'receive', timing: index}}));
    const timeline = new ReplayTimeline(data, {
        async applyFrame(frame, i) {
            await apply(i);
            Object.assign(state, frame);
            events.push(i);
        },
        reset() { state = {}; },
        render(i) { rendered?.({i, ...state}); },
        setSeeking() {}
    }, {autoplay: false, speed: 100});
    return {timeline, events, nextRender: () => new Promise(resolve => { rendered = resolve; })};
}

test('seeks include the target, preserve partial stats and remove future state on rewind', async () => {
    const {timeline, events, nextRender} = fixture([{place: 'Dungeon', depth: 10, hp: 5}, {hp: 3}, {depth: 11}]);
    let rendered = nextRender();
    const done = timeline.run(1);
    try {
        assert.equal((await rendered).hp, 3);
        rendered = nextRender();
        timeline.seek(2);
        const floor = await rendered;
        assert.deepEqual([floor.i, floor.place, floor.depth, floor.hp], [2, 'Dungeon', 11, 3]);
        rendered = nextRender();
        timeline.seek(0);
        assert.equal((await rendered).hp, 5);
        assert.deepEqual(events, [0, 1, 2, 0]);
    } finally {
        timeline.stop();
        await done;
    }
});

test('a new seek during asynchronous client loading wins and dispatches each frame once', async () => {
    let started, release;
    const loading = new Promise(resolve => { started = resolve; });
    const ready = new Promise(resolve => { release = resolve; });
    const {timeline, events, nextRender} = fixture([{}, {}, {}, {}], i => {
        if (i === 0) { started(); return ready; }
    });
    const rendered = nextRender();
    const done = timeline.run(1);
    try {
        await loading;
        timeline.step(1);
        timeline.step(1);
        release();
        assert.equal((await rendered).i, 3);
        assert.deepEqual(events, [0, 1, 2, 3]);
        assert.equal(timeline.playing, false);
    } finally {
        timeline.stop();
        await done;
    }
});

test('the last frame is dispatched during regular playback', async () => {
    const events = [];
    const data = [0, 1].map(timing => ({wtrec: {timing}}));
    let finish;
    const end = new Promise(resolve => { finish = resolve; });
    const timeline = new ReplayTimeline(data, {
        applyFrame(_, i) { events.push(i); }, reset() {}, setSeeking() {},
        render(i) { if (i === 1) finish(); }
    }, {autoplay: true, speed: 1});
    const done = timeline.run(0);
    await end;
    timeline.stop();
    await done;
    assert.deepEqual(events, [0, 1]);
    assert.equal(timeline.playing, false);
});

const fullMap = {msg: 'map', clear: true, cells: [{x: 2, y: 1}], vgrdc: {x: 2, y: 1}, player_on_level: true};

test('seeks omit only maps superseded in the same game and retain other streams in order', async () => {
    const map = {msg: 'map'};
    const {timeline, events, nextRender} = fixture([
        map, {msg: 'game_client'}, map, {msg: 'player'}, {msg: 'msgs'}, fullMap,
        map, {...fullMap, spect_only: true}, {...fullMap, cells: []}, {msg: 'game_ended'}, fullMap
    ]);
    const rendered = nextRender();
    const done = timeline.run(10);
    try {
        await rendered;
        assert.deepEqual(events, [0, 1, 3, 4, 5, 6, 7, 8, 9, 10]);
    } finally {
        timeline.stop();
        await done;
    }
});

test('retargeting before a pending map replacement restores the omitted deltas', async () => {
    let started, release;
    const loading = new Promise(resolve => { started = resolve; });
    const ready = new Promise(resolve => { release = resolve; });
    const {timeline, events, nextRender} = fixture([
        {msg: 'map', oldCell: 42}, {msg: 'player'}, {msg: 'msgs'}, fullMap
    ], i => { if (i === 1) { started(); return ready; } });
    const rendered = nextRender();
    const done = timeline.run(3);
    try {
        await loading;
        timeline.seek(2);
        release();
        const state = await rendered;
        assert.equal(state.oldCell, 42);
        assert.deepEqual(events, [1, 0, 1, 2]);
    } finally {
        timeline.stop();
        await done;
    }
});

test('accepts an archive without embedded assets and reports missing or empty timelines', async () => {
    const data = [{msg: 'cursor', wtrec: {type: 'receive', timing: 0}}];
    function zip(recording) {
        const entry = recording && {name: 'wtrec.json', async: async () => JSON.stringify(recording)};
        return {loadAsync: async () => ({file: () => entry, files: entry ? {'wtrec.json': entry} : {}})};
    }
    assert.deepEqual(await readRecording(zip({data}), new Blob()), {data, assets: []});
    await assert.rejects(readRecording(zip(null), new Blob()), /missing wtrec.json/);
    await assert.rejects(readRecording(zip({data: []}), new Blob()), /no playable timeline/);
});

test('does not dispatch orphan menu updates or modify recorded frames', async () => {
    const events = [];
    const client = createReplayClient(frame => {
        events.push(frame.msg);
        if (frame.msg === 'map') frame.cells.pop();
    }, []);
    const incoming = msg => ({msg, wtrec: {type: 'receive', timing: 0}});
    for (const msg of ['menu_scroll', 'menu', 'menu_scroll', 'close_menu', 'menu_scroll', 'wtrec_input']) {
        await client.applyFrame(incoming(msg));
    }
    const map = {...incoming('map'), cells: [{}]};
    await client.applyFrame(map);
    assert.deepEqual(events, ['menu', 'menu_scroll', 'close_menu', 'map']);
    assert.equal(map.cells.length, 1);
    client.dispose();
});
