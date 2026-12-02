import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import websocket from 'websocket';
import JSZip from 'jszip';

const source = fileURLToPath(new URL('../index.js', import.meta.url));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function fixture(t, options = {}) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wtrec-test-'));
    const username = options.username || 'ASCIIPhilia';
    const lobbyEntries = options.lobbyEntries || [{id: 1, username, game_id: 'test'}];
    const state = {connections: [], watches: [], logs: '', resources: options.resources || 'ok', login: options.login !== false,
        start: options.start !== false, requests: 0, ready: 0};
    const server = http.createServer((request, response) => {
        if (request.url === '/donation') {
            response.setHeader('Content-Type', 'application/json');
            response.end('{"donations":[]}');
        } else if (request.url === '/gamedata/test/game.js') {
            state.requests++;
            if (state.resources === 'hang') return;
            response.statusCode = state.resources === 'fail' ? 503 : 200;
            response.end('define([], function () {});');
        } else {
            response.statusCode = 404;
            response.end();
        }
    });
    const transportSockets = new Set();
    server.on('connection', socket => {
        transportSockets.add(socket);
        socket.on('close', () => transportSockets.delete(socket));
    });
    const wsServer = new websocket.server({httpServer: server});
    const send = (connection, ...msgs) => {
        if (connection.connected && !connection.muted) connection.sendUTF(JSON.stringify({msgs}));
    };
    wsServer.on('request', request => {
        const connection = request.accept('no-compression');
        connection.on('ping', cancel => { if (connection.muted) cancel(); });
        state.connections.push(connection);
        connection.on('message', message => {
            const data = JSON.parse(message.utf8Data);
            if (data.msg === 'login' && state.login) {
                send(connection, {msg: 'login_success', username: 'wtrec', wtrec_protocol: options.protocol}, {msg: 'lobby_clear'},
                    ...lobbyEntries.map(entry => ({msg: 'lobby_entry', ...entry})), {msg: 'lobby_complete'});
            } else if (data.msg === 'watch') {
                connection.watchedUsername = data.username;
                connection.targetId = data.wtrec_lobby_id;
                state.watches.push(connection);
                if (state.start) send(connection,
                    {msg: 'game_client', version: 'test', content: '<html><head></head><body></body></html>'},
                    {msg: 'player', name: data.username, xl: 7});
            } else if (data.msg === 'chat_msg') {
                state.ready++;
            }
        });
    });
    const heartbeat = setInterval(() => {
        for (const connection of state.connections) send(connection, {msg: 'ping'});
    }, 40);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = server.address().port;
    await fs.writeFile(path.join(directory, 'config.json'), JSON.stringify({
        websocket: `ws://127.0.0.1:${port}/socket`, entrypoint: `http://127.0.0.1:${port}`,
        donationApiUrl: `http://127.0.0.1:${port}/donation`, wtrecPath: 'https://recordings.invalid',
        username: 'wtrec', password: 'test-password', randomRecordingRate: 0,
        socketConnectTimeoutMs: 500, socketIdleTimeoutMs: 350, socketLoginTimeoutMs: 300,
        recordingStartTimeoutMs: 300, resourceFetchTimeoutMs: 150, resourcePreparationTimeoutMs: 1000,
        reconnectDelayMs: 100, recordingRetryDelayMs: 1100, queueIntervalMs: 30,
        ...options.config
    }));
    const args = [];
    if (options.now) {
        const clock = path.join(directory, 'clock.cjs');
        await fs.writeFile(clock, `
            const OriginalDate = Date;
            let now = ${Date.parse(options.now)};
            globalThis.Date = class extends OriginalDate {
                constructor(...args) { super(...(args.length ? args : [now])); }
                static now() { return now; }
            };
            process.on('message', message => {
                now = message.now;
                process.send({now});
            });
        `);
        args.push('--require', clock);
    }
    args.push(source);
    const child = spawn(process.execPath, args, {cwd: directory, stdio: ['ignore', 'pipe', 'pipe', 'ipc']});
    state.setTime = async value => {
        const changed = once(child, 'message');
        child.send({now: Date.parse(value)});
        await changed;
    };
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { state.logs += chunk; });
    state.stop = async () => {
        if (child.exitCode === null && child.signalCode === null) {
            const exited = once(child, 'exit');
            child.kill('SIGTERM');
            await exited;
        }
    };
    t.after(async () => {
        await state.stop();
        clearInterval(heartbeat);
        wsServer.shutDown();
        for (const socket of transportSockets) socket.destroy();
        await new Promise(resolve => server.close(resolve));
        await fs.rm(directory, {recursive: true, force: true});
    });
    state.waitFor = async predicate => {
        const deadline = Date.now() + 8000;
        while (Date.now() < deadline) {
            if (await predicate()) return;
            if (child.exitCode !== null || child.signalCode !== null) break;
            await delay(25);
        }
        assert.fail(`Condition did not become true. Bot output:\n${state.logs}`);
    };
    state.send = send;
    state.recordings = async () => {
        const folder = path.join(directory, `data/wtrec/${username}`);
        try { return (await fs.readdir(folder)).filter(name => name.endsWith('.wtrec')).map(name => path.join(folder, name)); }
        catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    };
    state.readRecording = async filename => JSON.parse(await (await JSZip.loadAsync(await fs.readFile(filename))).file('wtrec.json').async('string'));
    return state;
}

test('a forced donor already in the lobby is recorded and saved as a valid WTREC archive', {timeout: 12000}, async t => {
    const s = await fixture(t);
    await s.waitFor(() => s.ready === 1);
    assert.equal(s.watches.length, 1);
    s.send(s.watches[0], {msg: 'go_lobby'});
    await s.waitFor(async () => (await s.recordings()).length === 1);
    const recording = await s.readRecording((await s.recordings())[0]);
    assert.equal(recording.type, 'server');
    assert.equal(recording.interrupted, undefined);
    assert.equal(recording.data[0].username, 'ASCIIPhilia');
    assert.ok(recording.data.some(message => message.msg === 'player' && message.xl === 7));
    assert.equal(recording.data.at(-1).msg, 'go_lobby');
});

test('a silent lobby reconnects without duplicating an active recording', {timeout: 12000}, async t => {
    const s = await fixture(t);
    await s.waitFor(() => s.ready === 1);
    s.connections[0].muted = true;
    await s.waitFor(() => s.logs.includes('lobby reconnect in'));
    await s.waitFor(() => s.logs.split('lobby received:').length >= 3);
    await delay(250);
    assert.equal(s.watches.length, 1);
});

test('a silent recording saves its captured data and reattaches to the same lobby player', {timeout: 12000}, async t => {
    const s = await fixture(t);
    await s.waitFor(() => s.ready === 1);
    s.watches[0].muted = true;
    await s.waitFor(async () => (await s.recordings()).length === 1);
    const recording = await s.readRecording((await s.recordings())[0]);
    assert.equal(recording.interrupted, true);
    assert.ok(recording.data.some(message => message.msg === 'player'));
    await s.waitFor(() => s.ready === 2);
    assert.equal(s.watches.length, 2);
    assert.equal(s.watches[0].connected, false);
});

for (const failure of ['fail', 'hang']) {
    test(`resource requests that ${failure} release the player for a successful retry`, {timeout: 12000}, async t => {
        const s = await fixture(t, {resources: failure});
        await s.waitFor(() => s.logs.includes('record preparation failed'));
        assert.ok(s.requests >= 3);
        assert.equal((await s.recordings()).length, 0);
        s.resources = 'ok';
        await s.waitFor(() => s.ready === 1);
        assert.ok(s.watches.length >= 2);
        s.send(s.watches.at(-1), {msg: 'go_lobby'});
        await s.waitFor(async () => (await s.recordings()).length === 1);
        assert.ok(!s.logs.includes('UnhandledPromiseRejection'));
    });
}

test('login cannot wait forever while server heartbeats continue', {timeout: 12000}, async t => {
    const s = await fixture(t, {login: false});
    await s.waitFor(() => s.logs.includes('login timeout'));
    s.login = true;
    await s.waitFor(() => s.ready === 1);
});

test('a missing game_client cannot pin a player while heartbeats continue', {timeout: 12000}, async t => {
    const s = await fixture(t, {start: false});
    await s.waitFor(() => s.logs.includes('recording start timeout'));
    s.start = true;
    await s.waitFor(() => s.ready === 1);
    assert.equal(s.watches.length, 2);
});

test('the December tournament picks up every existing game at its start, even with custom periods', {timeout: 12000}, async t => {
    const s = await fixture(t, {
        now: '2026-12-04T19:59:59.999Z',
        config: {specialRecordingPeriods: [], randomRecordingRate: 0},
        lobbyEntries: [
            {id: 1, username: 'TournamentPlayer', game_id: 'dcss-0.35'},
            {id: 2, username: 'OtherVersionPlayer', game_id: 'dcss-git'},
            {id: 3, username: 'CNCPublicChat', game_id: 'dcss-git'}
        ]
    });
    await s.waitFor(() => s.logs.includes('[lobby] login succeeded'));
    await delay(150);
    assert.equal(s.watches.length, 0);
    await s.setTime('2026-12-04T20:00:00.000Z');
    // No new lobby_entry is sent: the clock transition alone selects both games.
    await s.waitFor(() => s.logs.split('record started (').length === 3);
    assert.deepEqual(s.watches.map(connection => connection.watchedUsername).sort(), ['OtherVersionPlayer', 'TournamentPlayer']);
});

test('the tournament end is exclusive and does not retain period-only eligibility', {timeout: 12000}, async t => {
    const s = await fixture(t, {
        username: 'TournamentPlayer',
        now: '2026-12-20T19:59:59.999Z',
        config: {specialRecordingPeriods: [], randomRecordingRate: 0}
    });
    await s.waitFor(() => s.logs.includes('TournamentPlayer record started ('));
    await s.setTime('2026-12-20T20:00:00.000Z');
    s.send(s.connections[0], {msg: 'lobby_entry', id: 2, username: 'LatePlayer', game_id: 'dcss-0.35'});
    s.send(s.watches[0], {msg: 'go_lobby'});
    await s.waitFor(async () => (await s.recordings()).length === 1);
    // Advance beyond the retry cooldown so it cannot hide stale eligibility.
    await s.setTime('2026-12-20T20:01:00.000Z');
    await delay(200);
    assert.equal(s.watches.length, 1);
    const recording = await s.readRecording((await s.recordings())[0]);
    assert.equal(recording.interrupted, undefined);
});

test('recordAll starts promptly, shares resource fetches and watches one version per player', async t => {
    const s = await fixture(t, {
        username: 'Player', config: {recordAll: true, queueIntervalMs: 30000, socketLoginTimeoutMs: 2500,
            socketConnectTimeoutMs: 2500, recordingStartTimeoutMs: 2500, socketIdleTimeoutMs: 3000},
        lobbyEntries: [{id: 1, username: 'Player'}, {id: 2, username: 'Player'}, {id: 3, username: 'Second'}]
    });
    await s.waitFor(() => s.logs.split('record started (').length === 3);
    assert.deepEqual(s.watches.map(w => w.watchedUsername).sort(), ['Player', 'Second']);
    assert.equal(s.requests, 1);
    const player = s.watches.find(w => w.watchedUsername === 'Player');
    s.send(player, {msg: 'wtrec_input', key: 'Tab', seq: 1}, {msg: 'go_lobby'});
    await s.waitFor(async () => (await s.recordings()).length === 1);
    const archive = await s.readRecording((await s.recordings())[0]);
    assert.equal(archive.data.find(m => m.msg === 'wtrec_input').key, 'Tab');
    s.send(s.connections[0], {msg: 'lobby_remove', id: 1});
    await s.waitFor(() => s.watches.length === 3);
});


test('v2 stays out of the roster on older servers and selects an advertised session ID on patched ones', async t => {
    const cfg = {username: 'Player', config: {recordAll: true, requireRecorderProtocol: true}};
    const old = await fixture(t, cfg);
    await old.waitFor(() => old.logs.includes('Waiting for WebTiles recorder protocol'));
    await delay(200);
    assert.equal(old.watches.length, 0);
    const patched = await fixture(t, {...cfg, protocol: 1});
    await patched.waitFor(() => patched.watches.length === 1);
    assert.equal(patched.watches[0].targetId, 1);
});

test('a rolling handover leaves the existing player with the previous worker until released', async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wtrec-handover-'));
    t.after(() => fs.rm(directory, {recursive: true, force: true}));
    const marker = path.join(directory, 'player');
    await fs.writeFile(marker, '');
    const s = await fixture(t, {
        config: {recordAll: true, handoverDirectory: directory, socketLoginTimeoutMs: 2000,
            socketConnectTimeoutMs: 2000, recordingStartTimeoutMs: 2000, socketIdleTimeoutMs: 3000},
        lobbyEntries: [{id: 1, username: 'Player'}, {id: 2, username: 'Player'}, {id: 3, username: 'Other'}]
    });
    await s.waitFor(() => s.watches.length > 0);
    assert.deepEqual(s.watches.map(w => w.watchedUsername), ['Other']);
    await fs.unlink(marker);
    await s.waitFor(() => s.watches.length === 2);
    assert.deepEqual(s.watches.map(w => w.watchedUsername), ['Other', 'Player']);
});

test('graceful replacement resumes the same sampled game and rechecks reused lobby IDs', async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wtrec-roll-'));
    t.after(() => fs.rm(directory, {recursive: true, force: true}));
    const config = {selectionStateFile: path.join(directory, 'selections.json'), socketLoginTimeoutMs: 2000,
        socketConnectTimeoutMs: 2000, recordingStartTimeoutMs: 2000, socketIdleTimeoutMs: 3000};
    const first = await fixture(t, {now: '2026-01-10T00:00:00Z', config: {...config, randomRecordingRate: 1},
        lobbyEntries: [{id: 1, username: 'Player'}, {id: 2, username: 'Former'}]});
    await first.waitFor(() => first.watches.length === 2);
    await first.stop();
    const next = await fixture(t, {now: '2026-01-10T00:00:00Z', config: {...config, randomRecordingRate: 0},
        lobbyEntries: [{id: 1, username: 'Player'}, {id: 2, username: 'NewName'}, {id: 3, username: 'NewGame'}]});
    await next.waitFor(() => next.watches.length > 0);
    assert.deepEqual(next.watches.map(w => w.watchedUsername), ['Player']);
});
