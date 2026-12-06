import {interpolateColor, isKorean, randomChoice, wait} from './utils.js';

const LATENCY_CHECK_PAYLOAD = {
    msg: 'register',
    username: '',
    password: 'LATENCY_CHECK',
    email: ''
};
const SARANGBANG_BLACKLIST = ['CNCPublicChat'];
const WTREC_ARCHIVES = ['wtrec', 'wtrec-v2'];
const MIN_RANDOM_RECORDING_BYTES = 10 * 1024 * 1024;

function takeRandom(items) {
    const i = Math.floor(Math.random() * items.length);
    const item = items[i];
    items[i] = items[items.length - 1];
    items.pop();
    return item;
}

async function readRecordingIndex(url, signal) {
    signal.throwIfAborted();
    try {
        const response = await fetch(url, {
            cache: 'no-cache',
            signal: AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : signal
        });
        if (response.ok) {
            const entries = await response.json();
            if (Array.isArray(entries)) return entries;
        }
    } catch (error) {
        signal.throwIfAborted();
        console.warn('Could not read WTRec index', url, error);
    }
    return [];
}

async function downloadRecording(url, signal) {
    const response = await fetch(url, {signal});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.blob();
}

async function listRecordingPlayers(signal) {
    const players = new Map();
    await Promise.all(WTREC_ARCHIVES.map(async archive => {
        const index = `https://${archive}-json.nemelex.cards/wtrec/`;
        for (const {type, name} of await readRecordingIndex(index, signal)) {
            if (type !== 'directory') continue;
            const player = name.toLowerCase();
            if (!players.has(player)) players.set(player, []);
            players.get(player).push({archive, path: encodeURIComponent(name) + '/'});
        }
    }));
    return Array.from(players.values());
}

async function listPlayerRecordings(directories, signal) {
    const listings = await Promise.all(directories.map(async ({archive, path}) => {
        const entries = await readRecordingIndex(`https://${archive}-json.nemelex.cards/wtrec/${path}`, signal);
        return entries.filter(file => file.type === 'file' && file.size > MIN_RANDOM_RECORDING_BYTES &&
            /\.(?:wtrec|zip)$/i.test(file.name)).map(file =>
            `https://${archive}.nemelex.cards/wtrec/${path}${encodeURIComponent(file.name)}`);
    }));
    return listings.flat();
}

export async function playRandomRecording(signal, play) {
    while (true) {
        const players = await listRecordingPlayers(signal);
        while (players.length) {
            const files = await listPlayerRecordings(takeRandom(players), signal);
            while (files.length) {
                const url = takeRandom(files);
                try {
                    const blob = await downloadRecording(url, signal);
                    if (blob.size <= MIN_RANDOM_RECORDING_BYTES) continue;
                    signal.throwIfAborted();
                    await play(blob);
                    return;
                } catch (error) {
                    signal.throwIfAborted();
                    console.warn('Skipping unplayable random WTRec', url, error);
                }
            }
        }
        signal.throwIfAborted();
        await wait(5000);
    }
}

export default class LobbyActions {
    latency = null;
    latencySocket = null;
    chartModule = null;
    chart = null;
    chartData = null;
    count = 1;
    showLatencyIndicator = false;
    sarangbang = false;

    getLatencySocket() {
        const {WebSocketFactory} = DWEM.Modules;
        let startTime;
        const socket = WebSocketFactory.create((data) => {
            if (data.msg === 'register_fail') {
                socket.latencyResolver(Date.now() - startTime);
            } else if (data.msg === 'ping') {
                socket.send(JSON.stringify({msg: 'pong'}));
            }
        });
        socket.getLatency = function () {
            startTime = Date.now();
            return new Promise(resolve => {
                socket.latencyResolver = resolve;
                this.send(JSON.stringify(LATENCY_CHECK_PAYLOAD));
            });
        };
        return socket;
    }

    getLatency() {
        const {WebSocketFactory} = DWEM.Modules;
        return new Promise(resolve => {
            let startTime;
            const socket = WebSocketFactory.create((data) => {
                if (data.msg === 'register_fail') {
                    socket.close();
                    resolve(Date.now() - startTime);
                }
            });

            socket.onopen = () => {
                startTime = Date.now();
                socket.send(JSON.stringify(LATENCY_CHECK_PAYLOAD));
            };
        });
    }

    getLobbyList() {
        const {WebSocketFactory} = DWEM.Modules;
        return new Promise(resolve => {
            const lobbyList = [];
            const socket = WebSocketFactory.create((data) => {
                if (data.msg === 'lobby_entry') {
                    lobbyList.push(data);
                } else if (data.msg === 'lobby_complete') {
                    socket.close();
                    resolve(lobbyList);
                }
            });
        });
    }

    async goSarangbang() {
        let list = await this.getLobbyList();
        list = list.filter(e => !SARANGBANG_BLACKLIST.includes(e.username));
        if (list.length > 0) {
            list.sort((a, b) => a.spectator_count - b.spectator_count);
            const count = list[list.length - 1].spectator_count;
            list = list.filter(msg => msg.spectator_count === count);
            const {username} = randomChoice(list);
            location.hash = `#watch-${username}`;
        } else {
            setTimeout(this.goSarangbang.bind(this), 1000);
        }
    }

    async enterSarangbang() {
        for (let i = 10; i > 0; i--) {
            document.getElementById('sarangbang-second').style.color = 'blue';
            document.getElementById('sarangbang-second').textContent = ` (${i}s)`;
            await wait(1000);
            if (!this.sarangbang) {
                return;
            }
        }
        await this.goSarangbang();
    }

    async toggleSarangbang() {
        const {IOHook} = DWEM.Modules;
        const {before, after} = IOHook.handle_message;
        this.sarangbang = !this.sarangbang;
        if (this.sarangbang) {
            before.addHandler('cnc-banner-sarangbang', (data) => {
                if (data.msg === 'game_ended') {
                    return true;
                }
            });
            after.addHandler('cnc-banner-sarangbang', (data) => {
                if (data.msg === 'go_lobby') {
                    this.enterSarangbang();
                }
            });
            await this.goSarangbang();
        } else {
            document.getElementById('sarangbang-second').style.color = '';
            document.getElementById('sarangbang-second').textContent = '';
            before.removeHandler('cnc-banner-sarangbang');
            after.removeHandler('cnc-banner-sarangbang');
        }
    }

    async updateLatencyText(force = false) {
        if (!this.latency || force) {
            this.latency = await this.getLatency();
        }

        const latency = document.getElementById('latency');
        if (!latency) {
            return;
        }

        latency.textContent = this.latency;
        latency.style.color = this.getLatencyColor(this.latency);
    }

    getLatencyColor(latency) {
        if (latency <= 50) {
            return interpolateColor('#00FF00', '#0000FF', latency / 50);
        } else if (latency <= 150) {
            return interpolateColor('#0000FF', '#FFFF00', (latency - 50) / 100);
        } else if (latency <= 300) {
            return interpolateColor('#FFFF00', '#FF0000', (latency - 150) / 150);
        } else if (latency <= 1000) {
            return interpolateColor('#FF0000', '#808080', (latency - 300) / 700);
        }
        return '#808080';
    }

    async loadChart() {
        if (!this.chartModule) {
            this.chartModule = await import('https://cdn.skypack.dev/chart.js@v4.4.7');
            this.chartModule.Chart.register(...this.chartModule.registerables);
        }
        return this.chartModule.Chart;
    }

    async toggleLatencyIndicator(event) {
        event?.preventDefault?.();
        this.showLatencyIndicator = !this.showLatencyIndicator;
        const indicator = document.getElementById('latency-indicator');
        if (!indicator) {
            return;
        }

        if (this.showLatencyIndicator) {
            const Chart = await this.loadChart();
            this.chartData = {
                labels: [],
                datasets: [{
                    label: 'Latency',
                    backgroundColor: 'rgba(255, 99, 132, 0.2)',
                    borderColor: 'rgba(255, 99, 132, 1)',
                    data: [],
                    fill: false,
                }]
            };
            indicator.innerHTML = '';
            const canvas = document.createElement('canvas');
            indicator.appendChild(canvas);
            const span = document.createElement('span');
            indicator.appendChild(span);
            const ctx = canvas.getContext('2d');
            this.chart = new Chart(ctx, {
                type: 'line',
                data: this.chartData,
                options: {
                    scales: {
                        x: {type: 'category', position: 'bottom'},
                        y: {beginAtZero: true}
                    },
                    animation: {duration: 0},
                    maintainAspectRatio: true
                }
            });
            this.count = 1;
            this.latencySocket = this.getLatencySocket();
            setTimeout(async () => {
                while (this.latencySocket) {
                    const latency = await this.latencySocket.getLatency();
                    this.chartData.labels.push(`${this.count++}t`);
                    const data = this.chartData.datasets[0].data;
                    data.push(latency);
                    this.chart.update();
                    const sum = data.reduce((a, v) => a + v, 0);
                    const min = data.reduce((a, v) => Math.min(a, v), Number.MAX_SAFE_INTEGER);
                    const max = data.reduce((a, v) => Math.max(a, v), Number.MIN_SAFE_INTEGER);
                    const avg = Math.floor(sum / data.length * 100) / 100;
                    span.textContent = `${data.length}t=${latency}MS, AVG=${avg}MS, MAX=${max}MS, MIN=${min}MS`;
                    await wait(500);
                }
            }, 1000);
        } else {
            this.latencySocket?.close();
            this.latencySocket = null;
        }
        indicator.style.display = this.showLatencyIndicator ? '' : 'none';
    }

    async playWTRec() {
        const url = prompt(
            "Please enter a URL in the form of\n\"https://wtrec.nemelex.cards/wtrec/*/*.wtrec\".\n\nOK with empty input ('') = play random.\nCancel = do nothing."
        );
        if (url === null) {
            return;
        }
        this.recordingRequest?.abort();
        const request = this.recordingRequest = new AbortController();
        const cancel = () => request.abort();
        window.addEventListener('hashchange', cancel, {signal: request.signal});
        window.addEventListener('pagehide', cancel, {signal: request.signal});
        try {
            const play = file => DWEM.Modules.WTRec.playWTRec(file);
            if (url === '') {
                await playRandomRecording(request.signal, play);
            } else {
                const file = await downloadRecording(url, request.signal);
                request.signal.throwIfAborted();
                window.removeEventListener('hashchange', cancel);
                window.removeEventListener('pagehide', cancel);
                await play(file);
            }
        } catch (error) {
            if (request.signal.aborted) return;
            console.error(error);
            alert(`Could not play this WTRec. ${error.message}`);
        } finally {
            request.abort();
            if (this.recordingRequest === request) this.recordingRequest = null;
        }
    }

    uploadWTRec(event) {
        event?.preventDefault();
        this.recordingRequest?.abort();
        return DWEM.Modules.WTRec.playWTRecByInput();
    }

    enhanceWTRecLinks() {
        const links = document.querySelectorAll('a[href="javascript:DWEM.Modules.CNCBanner.playWTRec()"]');
        const titleText = isKorean()
            ? '좌클릭: URL 입력 또는 랜덤 재생 | 우클릭: 내 wtrec 파일 업로드 후 재생'
            : 'Left click: Enter URL or play random | Right click: Upload your wtrec and play';

        links.forEach(a => {
            if (a.dataset.wtrecEnhanced) {
                return;
            }
            try {
                a.oncontextmenu = null;
                a.removeAttribute('oncontextmenu');
            } catch (_) {}
            a.title = a.title || titleText;
            a.addEventListener('contextmenu', (e) => {
                try {
                    e.preventDefault();
                } catch (_) {}
                try {
                    e.stopPropagation();
                } catch (_) {}
                try {
                    DWEM.Modules.CNCBanner.uploadWTRec(e);
                } catch (_) {}
                return false;
            }, {passive: false});
            a.dataset.wtrecEnhanced = 'true';
        });
    }
}
