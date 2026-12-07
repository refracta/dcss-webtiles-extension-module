import JSZip from 'https://cdn.skypack.dev/jszip@3.10.1';

import {createReplayClient, fetchRecordingBlob, readRecording} from './replay-client.js';
import {ReplayTimeline} from './replay-timeline.js';

export default class WTRec {
    static name = 'WTRec'
    static version = '0.1'
    static author = 'refracta';
    static dependencies = ['IOHook', 'CommandManager', 'RCManager', 'SiteInformation']
    static description = '(Beta) This module provides features for webtiles game recording.'

    // --- IndexedDB helpers ---
    generateSessionName(username, ts) {
        const d = ts ? new Date(ts) : new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const nameTs = `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}_${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`;
        const player = (username || '').trim() || 'player';
        return `${player}__${nameTs}`;
    }

    async openDB() {
        if (this._dbPromise) return this._dbPromise;
        this._dbPromise = new Promise((resolve, reject) => {
            const request = indexedDB.open('dwem-wtrec', 1);
            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains('sessions')) {
                    const store = db.createObjectStore('sessions', {keyPath: 'name'});
                    store.createIndex('createdAt', 'createdAt', {unique: false});
                }
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        return this._dbPromise;
    }

    async saveSession(session) {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction('sessions', 'readwrite');
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.objectStore('sessions').put(session);
        });
    }

    async listSessions() {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction('sessions', 'readonly');
            const store = tx.objectStore('sessions');
            const req = store.getAll();
            req.onsuccess = () => {
                const list = req.result || [];
                list.sort((a, b) => a.createdAt - b.createdAt);
                resolve(list);
            };
            req.onerror = () => reject(req.error);
        });
    }

    async getSession(name) {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction('sessions', 'readonly');
            const req = tx.objectStore('sessions').get(name);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
        });
    }

    async deleteSession(name) {
        const db = await this.openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction('sessions', 'readwrite');
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.objectStore('sessions').delete(name);
        });
    }

    // Approximate byte size of a session (messages + resources)
    async estimateSessionSize(session) {
        let bytes = 0;
        try {
            const json = JSON.stringify({version: WTRec.version, data: session.data});
            bytes += new Blob([json]).size;
        } catch (e) {}
        if (Array.isArray(session.blobs)) {
            for (const b of session.blobs) {
                try { bytes += b?.size || 0; } catch (e) {}
            }
        }
        return bytes;
    }

    async downloadWTRec() {
        const zip = new JSZip();
        for (let i = 0; i < this.resources.length; i++) {
            const resource = this.resources[i];
            const blob = this.blobs[i];
            zip.file(resource, blob);
        }
        zip.file("wtrec.json", JSON.stringify({version: WTRec.version, data: this.data}));
        const zipBlob = await zip.generateAsync({type: "blob"});
        const link = document.createElement('a');
        link.href = URL.createObjectURL(zipBlob);
        link.download = 'wtrec.wtrec';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }

    // Build a downloadable zip from a stored session
    async buildZipFromSession(session) {
        const zip = new JSZip();
        if (Array.isArray(session.resources) && Array.isArray(session.blobs) && session.resources.length === session.blobs.length) {
            for (let i = 0; i < session.resources.length; i++) {
                zip.file(session.resources[i], session.blobs[i]);
            }
        }
        zip.file('wtrec.json', JSON.stringify({version: WTRec.version, data: session.data}));
        return zip.generateAsync({type: 'blob'});
    }

    async playWTRec(file, opts = {}) {
        const request = this.playRequest = Symbol();
        const {startTime = 0, autoplay = true, speed = 10} = opts;
        const [{data, assets}] = await Promise.all([
            readRecording(JSZip, file),
            this.clientReady
        ]);
        if (request !== this.playRequest) return;
        await this.closeReplay?.();
        if (request !== this.playRequest) return;

        const client = createReplayClient(message => {
            this.dispatchingReplay = true;
            try {
                DWEM.Modules.IOHook.handle_message(message);
            } finally {
                this.dispatchingReplay = false;
            }
        }, assets);
        const listeners = new AbortController();
        let currentIndex = 0;
        let stepSize = 100;
        const timeline = new ReplayTimeline(data, {
            ...client,
            render: (index, delay, adjusted) => {
                currentIndex = index;
                updateUI(delay, adjusted);
                updatePlayButton();
            },
            setSeeking: (busy, index, target) => {
                seekStatus.hidden = !busy;
                if (busy) seekStatus.textContent = `Seeking… ${Math.max(0, index)} / ${target}`;
            }
        }, {autoplay, speed: Number.isFinite(speed) && speed > 0 ? speed : 10});

        const keyEvents = [];
        function keyAt(frame) {
            let low = 0, high = keyEvents.length;
            while (low < high) {
                const mid = Math.floor((low + high) / 2);
                if (keyEvents[mid] <= frame) low = mid + 1;
                else high = mid;
            }
            return low ? data[keyEvents[low - 1]].key : '—';
        }

        const segments = [];
        const markers = [];
        const hpData = [];
        let maxHp = 0;
        let hp = null;
        let segment = {start: 0, place: null, depth: null};
        data.forEach((m, i) => {
            if (m.msg === 'wtrec_input' && typeof m.key === 'string') keyEvents.push(i);
            if (m.msg === 'game_ended' || m.msg === 'go_lobby') markers.push(i);
            if (m.msg === 'player' && m.wtrec.type === 'receive') {
                if (['hp', 'hp_max', 'poison_survival', 'real_hp_max'].some(field => m[field] !== undefined)) {
                    hp = {
                        hp: m.hp ?? hp?.hp ?? 0,
                        hp_max: m.hp_max ?? hp?.hp_max ?? 0,
                        real_hp_max: m.real_hp_max ?? hp?.real_hp_max ?? 0,
                        poison_survival: m.poison_survival ?? hp?.poison_survival ?? m.hp ?? 0
                    };
                    maxHp = Math.max(maxHp, hp.real_hp_max || hp.hp_max);
                }
                const place = m.place ?? segment.place;
                const depth = m.depth ?? segment.depth;
                if (place !== segment.place || depth !== segment.depth) {
                    if (i > segment.start) segments.push({...segment, end: i - 1});
                    segment = {start: i, place, depth};
                }
            }
            hpData.push(hp);
        });
        segments.push({...segment, end: data.length - 1});

        // UI creation
        const uiContainer = document.createElement('div');
        uiContainer.style.cssText = `
            position: fixed;
            top: 10px;
            left: 10px;
            z-index: 10000;
            background: linear-gradient(135deg, rgba(0, 0, 0, 0.9) 0%, rgba(20, 20, 20, 0.9) 100%);
            color: white;
            padding: 8px;
            border-radius: 5px;
            font-size: 10px;
            width: 180px;
            box-shadow: 0 2px 6px rgba(0, 0, 0, 0.5);
            border: 1px solid rgba(255, 255, 255, 0.1);
            font-family: monospace;
        `;

        // Create title
        const titleDiv = document.createElement('div');
        titleDiv.style.cssText = `
            font-size: 11px;
            font-weight: bold;
            margin-bottom: 6px;
            text-align: center;
            color: #00ff00;
            text-shadow: 0 0 3px rgba(0, 255, 0, 0.5);
        `;
        titleDiv.textContent = 'WTREC Player';
        uiContainer.appendChild(titleDiv);

        // Create status section
        const statusSection = document.createElement('div');
        statusSection.style.cssText = `
            background: rgba(0, 0, 0, 0.5);
            padding: 5px;
            border-radius: 3px;
            margin-bottom: 6px;
            border: 1px solid rgba(255, 255, 255, 0.1);
        `;

        const currentMsgDisplay = document.createElement('div');
        currentMsgDisplay.style.marginBottom = '2px';
        const keyDisplay = document.createElement('div');
        keyDisplay.hidden = keyEvents.length === 0;
        const currentIndexDisplay = document.createElement('div');
        currentIndexDisplay.style.marginBottom = '2px';
        const totalLengthDisplay = document.createElement('div');
        totalLengthDisplay.style.marginBottom = '2px';
        const progressDisplay = document.createElement('div');
        progressDisplay.style.cssText = `
            margin-bottom: 2px;
            font-weight: bold;
            color: #ffff00;
        `;
        const sleepTimeDisplay = document.createElement('div');
        sleepTimeDisplay.style.cssText = 'color: #888; line-height: 1.2;';

        // Declare updateCursor as a variable first
        let updateCursor;
        const seekStatus = document.createElement('div');
        seekStatus.setAttribute('role', 'status');
        seekStatus.textContent = 'Seeking…';
        seekStatus.hidden = true;
        statusSection.appendChild(seekStatus);

        const updateUI = (originalSleep, adjustedSleep) => {
            if (keyEvents.length) keyDisplay.textContent = `Player input: ${keyAt(currentIndex)}`;
            currentMsgDisplay.textContent = `Current msg: ${data[currentIndex].msg}`;
            currentIndexDisplay.textContent = `Current index: ${currentIndex}`;
            totalLengthDisplay.textContent = `Total length: ${data.length}`;
            progressDisplay.textContent = `Progress: ${(data.length === 1 ? 100 : currentIndex / (data.length - 1) * 100).toFixed(2)}%`;
            sleepTimeDisplay.innerHTML = `Sleep: ${originalSleep.toFixed(0)}ms<br><span style="color:#888; font-size: 9px">(Adjusted: ${adjustedSleep.toFixed(0)}ms)</span>`;

            // Update cursor position if available
            if (updateCursor) {
                updateCursor();
            }
        };

        updateUI(0, 0);

        statusSection.appendChild(keyDisplay);
        statusSection.appendChild(currentMsgDisplay);
        statusSection.appendChild(currentIndexDisplay);
        statusSection.appendChild(totalLengthDisplay);
        statusSection.appendChild(progressDisplay);
        statusSection.appendChild(sleepTimeDisplay);
        uiContainer.appendChild(statusSection);

        // Create controls section
        const controlsSection = document.createElement('div');
        controlsSection.style.cssText = `
            background: rgba(0, 0, 0, 0.5);
            padding: 5px;
            border-radius: 3px;
            margin-bottom: 6px;
            border: 1px solid rgba(255, 255, 255, 0.1);
        `;

        const playPauseButton = document.createElement('button');
        playPauseButton.style.cssText = `
            width: 100%;
            padding: 3px;
            margin-bottom: 5px;
            background: #2a2a2a;
            border: 1px solid #444;
            color: white;
            border-radius: 3px;
            cursor: pointer;
            transition: all 0.2s;
            font-size: 10px;
        `;
        playPauseButton.onmouseover = () => playPauseButton.style.background = '#3a3a3a';
        playPauseButton.onmouseout = () => playPauseButton.style.background = '#2a2a2a';
        const updatePlayButton = () => {
            playPauseButton.innerHTML = (timeline.playing ? '⏸ Pause' : '▶ Play') + ' <span style="color:#888; font-size: 9px">(Space)</span>';
        };
        updatePlayButton();
        playPauseButton.title = 'Play/Pause (Space)';
        playPauseButton.onclick = () => {
            timeline.playing = !timeline.playing;
            if (timeline.playing && timeline.index === data.length - 1) timeline.seek(0);
            timeline.wake?.();
            updatePlayButton();
        };
        controlsSection.appendChild(playPauseButton);

        const speedInput = document.createElement('input');
        speedInput.type = 'number';
        speedInput.value = timeline.speed;
        speedInput.min = '0.1';
        speedInput.step = '0.1';
        speedInput.style.width = '50px';
        speedInput.onchange = () => {
            const value = Number(speedInput.value);
            if (Number.isFinite(value) && value > 0) timeline.speed = value;
            speedInput.value = timeline.speed;
            timeline.wake?.();
        };
        const speedControl = document.createElement('div');
        speedControl.style.cssText = 'margin-bottom: 5px; display: flex; align-items: center; justify-content: space-between;';
        speedControl.innerHTML = '<span>Speed <span style="color:#888; font-size: 9px">(X/C)</span>:</span>';
        speedInput.style.cssText = 'width: 45px; background: #1a1a1a; border: 1px solid #444; color: white; padding: 2px; border-radius: 3px; font-size: 10px;';
        speedControl.appendChild(speedInput);
        controlsSection.appendChild(speedControl);

        const stepInput = document.createElement('input');
        stepInput.type = 'number';
        stepInput.value = stepSize;
        stepInput.min = '1';
        stepInput.onchange = () => {
            const value = Number(stepInput.value);
            if (Number.isSafeInteger(value) && value > 0) stepSize = value;
            stepInput.value = stepSize;
        };

        const stepControl = document.createElement('div');
        stepControl.style.cssText = 'margin-bottom: 5px; display: flex; align-items: center; justify-content: space-between;';
        stepControl.innerHTML = '<span>Step:</span>';
        stepInput.style.cssText = 'width: 45px; background: #1a1a1a; border: 1px solid #444; color: white; padding: 2px; border-radius: 3px; font-size: 10px;';
        stepControl.appendChild(stepInput);
        controlsSection.appendChild(stepControl);

        // Navigation buttons
        const navButtons = document.createElement('div');
        navButtons.style.cssText = 'display: flex; gap: 3px; margin-bottom: 5px;';

        const buttonStyle = `
            flex: 1;
            padding: 3px;
            background: #2a2a2a;
            border: 1px solid #444;
            color: white;
            border-radius: 3px;
            cursor: pointer;
            transition: all 0.2s;
            font-size: 10px;
        `;

        const leftButton = document.createElement('button');
        leftButton.style.cssText = buttonStyle;
        leftButton.innerHTML = '◀◀ <span style="color:#888; font-size: 9px">(←)</span>';
        leftButton.title = 'Step Backward (← Arrow)';
        leftButton.onmouseover = () => leftButton.style.background = '#3a3a3a';
        leftButton.onmouseout = () => leftButton.style.background = '#2a2a2a';
        leftButton.onclick = () => timeline.step(-stepSize);
        navButtons.appendChild(leftButton);

        const rightButton = document.createElement('button');
        rightButton.style.cssText = buttonStyle;
        rightButton.innerHTML = '<span style="color:#888; font-size: 9px">(→)</span> ▶▶';
        rightButton.title = 'Step Forward (→ Arrow)';
        rightButton.onmouseover = () => rightButton.style.background = '#3a3a3a';
        rightButton.onmouseout = () => rightButton.style.background = '#2a2a2a';
        rightButton.onclick = () => timeline.step(stepSize);
        navButtons.appendChild(rightButton);
        controlsSection.appendChild(navButtons);

        const lobbyButton = document.createElement('button');
        lobbyButton.style.cssText = buttonStyle + 'width: 100%;';
        lobbyButton.textContent = '🏠 Go to Lobby';
        lobbyButton.onclick = () => { location.href = '/'; };
        lobbyButton.onmouseover = () => lobbyButton.style.background = '#3a3a3a';
        lobbyButton.onmouseout = () => lobbyButton.style.background = '#2a2a2a';
        controlsSection.appendChild(lobbyButton);

        uiContainer.appendChild(controlsSection);

        // Create help section (collapsible)
        const helpSection = document.createElement('div');
        helpSection.style.cssText = `
            background: rgba(0, 0, 0, 0.5);
            padding: 0;
            border-radius: 3px;
            border: 1px solid rgba(255, 255, 255, 0.1);
            overflow: hidden;
            transition: all 0.3s;
        `;

        const helpTitle = document.createElement('div');
        helpTitle.style.cssText = `
            padding: 5px;
            cursor: pointer;
            background: rgba(40, 40, 40, 0.5);
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 10px;
        `;
        helpTitle.innerHTML = '<span>⌨️ Keyboard Shortcuts</span><span id="help-toggle">▼</span>';

        const helpContent = document.createElement('div');
        helpContent.style.cssText = `
            padding: 5px;
            display: none;
            font-size: 9px;
            line-height: 1.4;
        `;
        helpContent.innerHTML = `
            <div style="margin-bottom: 4px"><b>Space</b> - Play/Pause</div>
            <div style="margin-bottom: 4px"><b>← / →</b> - Step backward/forward</div>
            <div style="margin-bottom: 4px"><b>X / C</b> - Decrease/Increase speed</div>
            <div style="margin-bottom: 4px"><b>0-9</b> - Jump to 0%-90% position</div>
            <div style="margin-bottom: 4px"><b>P</b> - Toggle progress bar</div>
            <div style="margin-bottom: 4px"><b>H</b> - Toggle this UI</div>
            <div style="margin-bottom: 4px"><b>Click bar</b> - Seek to position</div>
        `;

        helpTitle.onclick = () => {
            const isOpen = helpContent.style.display === 'block';
            helpContent.style.display = isOpen ? 'none' : 'block';
            document.getElementById('help-toggle').textContent = isOpen ? '▼' : '▲';
        };

        helpSection.appendChild(helpTitle);
        helpSection.appendChild(helpContent);
        uiContainer.appendChild(helpSection);

        document.body.appendChild(uiContainer);
        uiContainer.style.touchAction = 'none';
        let drag;
        uiContainer.onpointerdown = event => {
            if (!event.isPrimary || event.button !== 0 || event.target.closest('button, input, select, textarea, a')) return;
            const bounds = uiContainer.getBoundingClientRect();
            drag = {id: event.pointerId, x: event.clientX - bounds.left, y: event.clientY - bounds.top};
            event.target.setPointerCapture(event.pointerId);
            event.preventDefault();
        };
        uiContainer.onpointermove = event => {
            if (event.pointerId !== drag?.id) return;
            uiContainer.style.left = (event.clientX - drag.x) + 'px';
            uiContainer.style.top = (event.clientY - drag.y) + 'px';
        };
        uiContainer.onlostpointercapture = event => {
            if (event.pointerId === drag?.id) drag = null;
        };

        document.body.tabIndex = 0;
        document.addEventListener('keydown', (e) => {
            if (['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
            if (e.key === ' ') {
                e.preventDefault();
                playPauseButton.onclick();
            } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                leftButton.onclick();
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                rightButton.onclick();
            } else if (e.key === 'x') {
                e.preventDefault();
                timeline.speed = Math.max(0.1, parseFloat((timeline.speed - 0.1).toFixed(1)));
                speedInput.value = timeline.speed;
                timeline.wake?.();
            } else if (e.key === 'c') {
                e.preventDefault();
                timeline.speed = parseFloat((timeline.speed + 0.1).toFixed(1));
                speedInput.value = timeline.speed;
                timeline.wake?.();
            } else if (e.key === 'p' || e.key === 'P') {
                e.preventDefault();
                progressContainer.style.display = progressContainer.style.display === 'none' ? '' : 'none';
            } else if (e.key === 'h' || e.key === 'H') {
                e.preventDefault();
                uiContainer.style.display = uiContainer.style.display === 'none' ? '' : 'none';
            } else if (e.key >= '0' && e.key <= '9') {
                e.preventDefault();
                // Calculate target position (0 = 0%, 1 = 10%, ..., 9 = 90%)
                const percent = parseInt(e.key) * 0.1;
                const targetIndex = Math.floor(percent * data.length);
                timeline.seek(targetIndex);
            }
        }, {signal: listeners.signal});

        // Create new progress bar
        const progressContainer = document.createElement('div');
        progressContainer.style.cssText = `
            position: fixed;
            bottom: 10px;
            left: 50%;
            transform: translateX(-50%);
            width: calc(100vw - 30px);
            height: 65px;
            background: rgba(0, 0, 0, 0.9);
            border: 2px solid rgba(255, 255, 255, 0.3);
            border-radius: 5px;
            padding: 5px;
            z-index: 10001;
            overflow: visible;
            box-shadow: 0 2px 10px rgba(0, 0, 0, 0.5);
        `;

        // HP graph canvas
        const hpCanvas = document.createElement('canvas');
        hpCanvas.width = window.innerWidth - 54; // 30px container margin + 10px container padding + 4px border + 10px canvas margin
        hpCanvas.height = 25; // HP bar height
        hpCanvas.style.cssText = `
            position: absolute;
            top: 5px;
            left: 5px;
            width: calc(100% - 10px);
            height: 25px;
            cursor: pointer;
        `;
        progressContainer.appendChild(hpCanvas);
        const hpCtx = hpCanvas.getContext('2d');

        // Label container
        const labelContainer = document.createElement('div');
        labelContainer.style.cssText = `
            position: absolute;
            top: 30px;
            left: 5px;
            width: calc(100% - 10px);
            height: 40px;
            pointer-events: none;
        `;
        progressContainer.appendChild(labelContainer);

        // Canvas for rendering segments
        const canvas = document.createElement('canvas');
        canvas.width = window.innerWidth - 54; // 30px container margin + 10px container padding + 4px border + 10px canvas margin
        canvas.height = 40;
        canvas.style.cssText = `
            position: absolute;
            top: 30px;
            left: 5px;
            width: calc(100% - 10px);
            height: 40px;
            cursor: pointer;
        `;
        progressContainer.appendChild(canvas);

        const ctx = canvas.getContext('2d');

        // Color generator
        function getPlaceColor(place, depth) {
            let hash = 0;
            for (let i = 0; i < place.length; i++) {
                hash = ((hash << 5) - hash) + place.charCodeAt(i);
                hash = hash & hash;
            }
            const hue = Math.abs(hash) % 360;
            const lightness = Math.max(60 - (depth * 4), 20);
            const saturation = Math.min(60 + (depth * 3), 85);
            return `hsl(${hue}, ${saturation}%, ${lightness}%)`;
        }

        function hpColor(fraction) {
            if (fraction > 0.75) return '#00ff00';
            if (fraction > 0.50) return '#ffff00';
            if (fraction > 0.25) return '#ff8800';
            return '#ff0000';
        }

        // Draw HP graph
        const hpBackground = document.createElement('canvas');
        hpBackground.width = 0;
        function drawHpGraph() {
            if (hpBackground.width === hpCanvas.width && hpBackground.height === hpCanvas.height) {
                hpCtx.drawImage(hpBackground, 0, 0);
                return;
            }
            hpCtx.clearRect(0, 0, hpCanvas.width, hpCanvas.height);

            // Draw background
            hpCtx.fillStyle = 'rgba(0, 0, 0, 0.8)';
            hpCtx.fillRect(0, 0, hpCanvas.width, hpCanvas.height);

            // Draw background grid
            hpCtx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
            hpCtx.lineWidth = 1;
            for (let i = 0; i <= 4; i++) {
                const y = (i / 4) * hpCanvas.height;
                hpCtx.beginPath();
                hpCtx.moveTo(0, y);
                hpCtx.lineTo(hpCanvas.width, y);
                hpCtx.stroke();
            }

            // Consecutive frames share an HP object until a stat changes.
            for (let start = 0; start < hpData.length;) {
                const hp = hpData[start];
                let end = start + 1;
                while (end < hpData.length && hpData[end] === hp) end++;
                if (hp && maxHp > 0) {
                    const x = Math.floor(start / data.length * hpCanvas.width);
                    const width = Math.max(1, Math.ceil(end / data.length * hpCanvas.width) - x);
                    const bar = (value, color) => {
                        const height = value / maxHp * hpCanvas.height;
                        hpCtx.fillStyle = color;
                        hpCtx.fillRect(x, hpCanvas.height - height, width, height);
                    };
                    const capacity = hp.real_hp_max || hp.hp_max;
                    const effectiveHp = Math.min(hp.hp, hp.poison_survival);
                    const percent = effectiveHp / capacity;
                    bar(capacity, 'rgba(50, 50, 50, 0.8)');
                    if (effectiveHp < hp.hp) bar(hp.hp, 'rgba(128, 0, 255, 0.6)');
                    bar(effectiveHp, hpColor(percent));
                }
                start = end;
            }

            // Draw scale labels
            hpCtx.fillStyle = 'rgba(255, 255, 255, 0.7)';
            hpCtx.font = '10px monospace';
            hpCtx.textAlign = 'right';
            hpCtx.fillText(maxHp.toString(), 35, 10);
            hpCtx.fillText('0', 35, hpCanvas.height - 2);
            hpBackground.width = hpCanvas.width;
            hpBackground.height = hpCanvas.height;
            hpBackground.getContext('2d').drawImage(hpCanvas, 0, 0);
        }

        // Draw segments and labels
        function drawSegments() {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            labelContainer.innerHTML = '';

            // Draw background for progress bar
            ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            segments.forEach((seg, idx) => {
                const x = Math.floor((seg.start / data.length) * canvas.width);
                let width;

                // Calculate width to prevent gaps
                if (idx < segments.length - 1) {
                    const nextX = Math.floor((segments[idx + 1].start / data.length) * canvas.width);
                    width = nextX - x;
                } else {
                    width = canvas.width - x;
                }

                // Draw segment
                ctx.fillStyle = seg.place ? getPlaceColor(seg.place, seg.depth || 0) : '#222';
                ctx.fillRect(x, 0, width, canvas.height);

                // Add place label
                if (width > 15) { // Show labels for smaller segments too
                    const label = document.createElement('div');
                    label.style.cssText = `
                        position: absolute;
                        left: ${(x / canvas.width) * 100}%;
                        top: 50%;
                        color: white;
                        font-size: 10px;
                        padding: 2px 4px;
                        background: rgba(0, 0, 0, 0.8);
                        border-radius: 2px;
                        white-space: nowrap;
                        transform: translateY(-50%);
                        border-left: 2px solid ${seg.place ? getPlaceColor(seg.place, seg.depth || 0) : '#666'};
                    `;
                    if (seg.place) {
                        label.textContent = (seg.depth && seg.depth !== 0) ? `${seg.place}:${seg.depth}` : seg.place;
                    } else {
                        label.textContent = '(Unknown)';
                        label.style.fontStyle = 'italic';
                        label.style.opacity = '0.7';
                    }

                    // Center label in segment if it fits
                    const labelText = seg.place ? ((seg.depth && seg.depth !== 0) ? `${seg.place}:${seg.depth}` : seg.place) : '(Unknown)';
                    const labelWidth = labelText.length * 7 + 10; // More accurate estimate
                    if (labelWidth < width) {
                        label.style.left = `${((x + width/2) / canvas.width) * 100}%`;
                        label.style.transform = 'translateX(-50%) translateY(-50%)';
                    }

                    // Ensure label doesn't overlap with cursor
                    label.style.zIndex = '8';

                    labelContainer.appendChild(label);
                }
            });

            // Draw markers
            markers.forEach(idx => {
                const x = (idx / data.length) * canvas.width;
                ctx.fillStyle = 'white';
                ctx.fillRect(x, 0, 2, canvas.height);
            });
        }

        // Cursor element
        const cursor = document.createElement('div');
        cursor.style.cssText = `
            position: absolute;
            top: 0;
            width: 3px;
            height: 100%;
            background: red;
            box-shadow: 0 0 10px red;
            pointer-events: none;
            z-index: 10;
        `;
        progressContainer.appendChild(cursor);

        // Tooltip
        const tooltip = document.createElement('div');
        tooltip.style.cssText = `
            position: absolute;
            bottom: 105%;
            left: 50%;
            transform: translateX(-50%);
            background: rgba(0, 0, 0, 0.9);
            color: white;
            padding: 4px 8px;
            border-radius: 3px;
            font-size: 12px;
            font-weight: bold;
            white-space: nowrap;
            pointer-events: none;
            display: none;
        `;
        cursor.appendChild(tooltip);

        // HP display element (separate from cursor for better z-index control)
        const hpDisplay = document.createElement('div');
        hpDisplay.style.cssText = `
            position: absolute;
            top: 17.5px;
            transform: translateY(-50%);
            background: rgba(0, 0, 0, 0.9);
            color: white;
            padding: 4px 8px;
            border-radius: 3px;
            border: 1px solid rgba(255, 255, 255, 0.5);
            font-size: 12px;
            font-weight: bold;
            font-family: monospace;
            white-space: nowrap;
            pointer-events: none;
            z-index: 20;
            display: none;
        `;

        // Index display element
        const indexDisplay = document.createElement('div');
        indexDisplay.style.cssText = `
            position: absolute;
            top: 50px;
            transform: translateY(-50%);
            background: rgba(0, 0, 0, 0.9);
            color: white;
            padding: 4px 8px;
            border-radius: 3px;
            border: 1px solid rgba(255, 255, 255, 0.5);
            font-size: 12px;
            font-weight: bold;
            font-family: monospace;
            white-space: nowrap;
            pointer-events: none;
            z-index: 20;
            display: none;
        `;
        progressContainer.appendChild(hpDisplay);
        progressContainer.appendChild(indexDisplay);

        // Update cursor position
        updateCursor = () => {
            const percent = currentIndex / data.length;
            cursor.style.left = (percent * 100) + '%';

            const {place, depth} = segments.find(seg => currentIndex <= seg.end);
            tooltip.textContent = place ? (depth ? `${place}:${depth}` : place) : '(Unknown)';
            tooltip.style.color = place ? getPlaceColor(place, depth || 0) : '#666';
            tooltip.style.display = 'block';

            // Draw current position indicator on HP graph
            drawHpGraph();
            const x = (currentIndex / data.length) * hpCanvas.width;
            hpCtx.strokeStyle = 'rgba(255, 0, 0, 0.8)';
            hpCtx.lineWidth = 2;
            hpCtx.beginPath();
            hpCtx.moveTo(x, 0);
            hpCtx.lineTo(x, hpCanvas.height);
            hpCtx.stroke();

            // Update HP display element
            const currentHp = hpData[currentIndex];
            if (currentHp) {
                const hpText = `${currentHp.hp}/${currentHp.hp_max}`;
                hpDisplay.textContent = hpText;
                hpDisplay.style.display = 'block';

                // Position HP display
                let displayX = (percent * progressContainer.clientWidth);
                const displayWidth = hpDisplay.offsetWidth;

                // Keep display within bounds
                if (displayX - displayWidth/2 < 0) {
                    displayX = displayWidth/2;
                } else if (displayX + displayWidth/2 > progressContainer.clientWidth) {
                    displayX = progressContainer.clientWidth - displayWidth/2;
                }

                hpDisplay.style.left = (displayX - displayWidth/2) + 'px';

                // Color the text based on HP percentage
                const hpPercent = currentHp.hp / (currentHp.real_hp_max || currentHp.hp_max);
                hpDisplay.style.color = hpColor(hpPercent);

                // Show poison indicator if poisoned
                if (currentHp.poison_survival < currentHp.hp) {
                    hpDisplay.textContent = `${currentHp.hp}/${currentHp.hp_max} (→${currentHp.poison_survival})`;
                }
            } else {
                hpDisplay.style.display = 'none';
            }

            // Update index display
            indexDisplay.textContent = `#${currentIndex}`;
            indexDisplay.style.display = 'block';

            // Position index display to follow cursor
            let indexDisplayX = (percent * progressContainer.clientWidth);
            const indexDisplayWidth = indexDisplay.offsetWidth || 80;

            // Keep display within bounds
            if (indexDisplayX - indexDisplayWidth/2 < 0) {
                indexDisplayX = indexDisplayWidth/2;
            } else if (indexDisplayX + indexDisplayWidth/2 > progressContainer.clientWidth) {
                indexDisplayX = progressContainer.clientWidth - indexDisplayWidth/2;
            }

            indexDisplay.style.left = (indexDisplayX - indexDisplayWidth/2) + 'px';
        };

        // Create hover tooltip separate from cursor tooltip
        const hoverTooltip = document.createElement('div');
        hoverTooltip.style.cssText = `
            position: absolute;
            bottom: 105%;
            background: rgba(0, 0, 0, 0.9);
            color: white;
            padding: 4px 8px;
            border-radius: 3px;
            font-size: 12px;
            font-weight: bold;
            white-space: nowrap;
            pointer-events: none;
            display: none;
            z-index: 11;
        `;
        progressContainer.appendChild(hoverTooltip);

        // Create hover HP display (similar to regular HP display)
        const hoverHpDisplay = document.createElement('div');
        hoverHpDisplay.style.cssText = `
            position: absolute;
            top: 17.5px;
            transform: translateY(-50%);
            background: rgba(0, 0, 0, 0.9);
            color: white;
            padding: 4px 8px;
            border-radius: 3px;
            border: 1px solid rgba(255, 255, 255, 0.5);
            font-size: 12px;
            font-weight: bold;
            font-family: monospace;
            white-space: nowrap;
            pointer-events: none;
            display: none;
            z-index: 20;
        `;

        // Create hover index display
        const hoverIndexDisplay = document.createElement('div');
        hoverIndexDisplay.style.cssText = `
            position: absolute;
            top: 50px;
            transform: translateY(-50%);
            background: rgba(0, 0, 0, 0.9);
            color: white;
            padding: 4px 8px;
            border-radius: 3px;
            border: 1px solid rgba(255, 255, 255, 0.5);
            font-size: 12px;
            font-weight: bold;
            font-family: monospace;
            white-space: nowrap;
            pointer-events: none;
            z-index: 20;
            display: none;
        `;
        progressContainer.appendChild(hoverHpDisplay);
        progressContainer.appendChild(hoverIndexDisplay);

        // Create hover cursor line (similar to regular cursor)
        const hoverCursor = document.createElement('div');
        hoverCursor.style.cssText = `
            position: absolute;
            top: 0;
            width: 2px;
            height: 100%;
            background: yellow;
            box-shadow: 0 0 5px yellow;
            pointer-events: none;
            z-index: 9;
            display: none;
        `;
        progressContainer.appendChild(hoverCursor);

        // Common mouse move handler for both canvas and HP canvas
        const handleMouseMove = (e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const percent = x / rect.width;
            const hoverIndex = Math.max(0, Math.min(data.length - 1, Math.floor(percent * data.length)));

            // Update hover tooltip position
            hoverTooltip.style.left = (percent * 100) + '%';
            hoverTooltip.style.transform = 'translateX(-50%)';

            // Update hover cursor position
            hoverCursor.style.left = (percent * 100) + '%';
            hoverCursor.style.display = 'block';

            // Update hover HP display position (same as play display)
            let hoverDisplayX = (percent * progressContainer.clientWidth);
            const hoverHpWidth = hoverHpDisplay.offsetWidth || 80;

            // Keep display within bounds
            if (hoverDisplayX - hoverHpWidth/2 < 0) {
                hoverDisplayX = hoverHpWidth/2;
            } else if (hoverDisplayX + hoverHpWidth/2 > progressContainer.clientWidth) {
                hoverDisplayX = progressContainer.clientWidth - hoverHpWidth/2;
            }

            hoverHpDisplay.style.left = (hoverDisplayX - hoverHpWidth/2) + 'px';
            hoverHpDisplay.style.right = 'auto';

            // Find which segment the mouse is over
            let hoverPlace = null;
            let hoverDepth = null;

            for (const seg of segments) {
                if (hoverIndex >= seg.start && hoverIndex <= seg.end) {
                    hoverPlace = seg.place;
                    hoverDepth = seg.depth;
                    break;
                }
            }

            // Find HP at hover position
            const hoverHp = hpData[hoverIndex];

            // Build tooltip text (without HP)
            let tooltipText = '';
            if (hoverPlace) {
                tooltipText = (hoverDepth && hoverDepth !== 0) ? `${hoverPlace}:${hoverDepth}` : hoverPlace;
                hoverTooltip.style.color = getPlaceColor(hoverPlace, hoverDepth || 0);
            } else {
                tooltipText = '(Unknown)';
                hoverTooltip.style.color = '#666';
            }

            hoverTooltip.textContent = tooltipText;
            hoverTooltip.style.display = 'block';

            // Update hover HP display
            if (hoverHp) {
                const hpText = `${hoverHp.hp}/${hoverHp.hp_max}`;
                hoverHpDisplay.textContent = hpText;
                hoverHpDisplay.style.display = 'block';

                // Color based on HP percentage
                const hpPercent = hoverHp.hp / (hoverHp.real_hp_max || hoverHp.hp_max);
                hoverHpDisplay.style.color = hpColor(hpPercent);

                // Show poison indicator if poisoned
                if (hoverHp.poison_survival < hoverHp.hp) {
                    hoverHpDisplay.textContent = `${hoverHp.hp}/${hoverHp.hp_max} (→${hoverHp.poison_survival})`;
                }
            } else {
                hoverHpDisplay.style.display = 'none';
            }

            // Update hover index display
            hoverIndexDisplay.textContent = `#${hoverIndex}`;
            hoverIndexDisplay.style.display = 'block';

            // Position hover index display (same as play display)
            let hoverIndexDisplayX = (percent * progressContainer.clientWidth);
            const hoverIndexDisplayWidth = hoverIndexDisplay.offsetWidth || 80;

            // Keep display within bounds
            if (hoverIndexDisplayX - hoverIndexDisplayWidth/2 < 0) {
                hoverIndexDisplayX = hoverIndexDisplayWidth/2;
            } else if (hoverIndexDisplayX + hoverIndexDisplayWidth/2 > progressContainer.clientWidth) {
                hoverIndexDisplayX = progressContainer.clientWidth - hoverIndexDisplayWidth/2;
            }

            hoverIndexDisplay.style.left = (hoverIndexDisplayX - hoverIndexDisplayWidth/2) + 'px';
            hoverIndexDisplay.style.right = 'auto';

            // Draw hover line on HP graph
            drawHpGraph();
            const hoverX = (hoverIndex / data.length) * hpCanvas.width;
            hpCtx.strokeStyle = 'rgba(255, 255, 0, 0.8)';
            hpCtx.lineWidth = 1;
            hpCtx.beginPath();
            hpCtx.moveTo(hoverX, 0);
            hpCtx.lineTo(hoverX, hpCanvas.height);
            hpCtx.stroke();

            // Redraw current position line
            const currentX = (currentIndex / data.length) * hpCanvas.width;
            hpCtx.strokeStyle = 'rgba(255, 0, 0, 0.8)';
            hpCtx.lineWidth = 2;
            hpCtx.beginPath();
            hpCtx.moveTo(currentX, 0);
            hpCtx.lineTo(currentX, hpCanvas.height);
            hpCtx.stroke();
        };

        // Common mouse leave handler
        const handleMouseLeave = () => {
            hoverTooltip.style.display = 'none';
            hoverHpDisplay.style.display = 'none';
            hoverIndexDisplay.style.display = 'none';
            hoverCursor.style.display = 'none';
            // Redraw HP graph without hover line
            drawHpGraph();
            updateCursor();
        };

        const handleClick = e => {
            const rect = e.currentTarget.getBoundingClientRect();
            timeline.seek(Math.floor((e.clientX - rect.left) / rect.width * data.length));
        };

        // Apply handlers to both canvas and HP canvas
        canvas.onmousemove = handleMouseMove;
        canvas.onmouseleave = handleMouseLeave;
        canvas.onclick = handleClick;

        hpCanvas.onmousemove = handleMouseMove;
        hpCanvas.onmouseleave = handleMouseLeave;
        hpCanvas.onclick = handleClick;

        // Window resize handler
        window.addEventListener('resize', () => {
            canvas.width = window.innerWidth - 54; // 30px container margin + 10px container padding + 4px border + 10px canvas margin
            hpCanvas.width = window.innerWidth - 54; // 30px container margin + 10px container padding + 4px border + 10px canvas margin
            drawSegments();
            drawHpGraph();
            updateCursor();
        }, {signal: listeners.signal});

        document.body.appendChild(progressContainer);
        drawSegments();
        drawHpGraph();
        updateCursor();

        const start = Number.isFinite(startTime) && startTime > 0
            ? data.findIndex(frame => frame.wtrec.timing >= startTime) : 0;
        const finished = timeline.run(start < 0 ? data.length - 1 : start);
        const close = async () => {
            timeline.stop();
            await finished.catch(() => {});
            if (this.closeReplay !== close) return;
            this.closeReplay = null;
            listeners.abort();
            uiContainer.remove();
            progressContainer.remove();
            client.dispose();
        };
        this.closeReplay = close;
        try {
            await finished;
        } catch (error) {
            await close();
            throw error;
        }
    }

    async playWTRecByInput() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.zip,.wtrec,application/zip';
        input.hidden = true;
        input.oncancel = () => input.remove();
        document.body.appendChild(input);
        input.onchange = async (event) => {
            const file = event.target.files[0];
            input.remove();
            if (!file) return;
            try {
                await this.playWTRec(file);
            } catch (error) {
                console.error(error);
                alert(`Could not play this WTRec. ${error.message}`);
            }
        };
        input.click();
    }


    onLoad() {
        const {SourceMapperRegistry: SMR} = DWEM;
        // app.js configures the jQuery path after DWEM loads its modules. Let
        // the real client initialize its handlers and DOM before playing frames.
        this.clientReady = new Promise(resolve => {
            if (require.defined('client')) {
                require('jquery')(() => resolve());
                return;
            }
            this.resolveClientReady = resolve;
            SMR.add('client', SMR.getSourceMapper('BeforeReturnInjection',
                '$(function () { DWEM.Modules.WTRec.resolveClientReady(); })'));
        });

        const {IOHook} = DWEM.Modules;
        // Recording via RCManager (record_wtrec = true)
        const {RCManager, CommandManager} = DWEM.Modules;

        // Internal recording state
        this._rec = {
            enabled: false,
            data: [],
            startTime: 0,
            version: null,
            keyPath: null,
            valuePath: null,
            styles: [],
            images: [],
            sources: [],
            resources: [],
            blobs: [],
            username: null,
            name: null,
            createdAt: 0,
            saved: false
        };

        const skipSend = new Set(['go_lobby', 'login', 'token_login', 'change_password', 'forget_login_cookie', 'start_change_email', 'change_email', 'set_login_cookie', 'pong']);
        const skipRecv = new Set(['login_cookie', 'html', 'ping', 'set_game_links']);

        // Hook outgoing
        IOHook.send_message.before.addHandler('wtrec', (msg, data) => {
            if (this.dispatchingReplay) return;
            // if (msg === 'play' || msg === 'watch') {
            if (msg === 'play') {
                // fresh start for each game
                this._rec.data = [{msg, ...(data || {}), wtrec: {type: 'send', timing: 0}}];
                this._rec.startTime = new Date().getTime();
                this._rec.username = data?.username || RCManager?.session?.username || DWEM.Modules.SiteInformation.current_user|| this._rec.username;
                this._rec.createdAt = Date.now();
                this._rec.saved = false;
                // pre-generate file name
                const d = new Date();
                const pad = (n) => String(n).padStart(2, '0');
                const nameTs = `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}_${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`;
                const player = this._rec.username || 'player';
                this._rec.name = `${player}__${nameTs}`;
            }
            // Capture username from login flow even if we skip logging it
            if (msg === 'login' && data?.username) {
                this._rec.username = data.username;
                if (!this._rec.name || this._rec.name.startsWith('player__')) {
                    this._rec.name = this.generateSessionName(this._rec.username, this._rec.createdAt || Date.now());
                }
            }
            if (this._rec.startTime && data && !skipSend.has(msg)) {
                const currentTime = new Date().getTime();
                const timing = currentTime - this._rec.startTime;
                const clone = {...JSON.parse(JSON.stringify(data))};
                this._rec.data.push({...clone, msg, wtrec: {type: 'send', timing}});
            }
        });

        // WebTiles requests the lobby on socket open unless the URL starts a
        // live game. Its initial reply can arrive after a replay has rendered.
        let initialLobbyPending = !/^#(?:watch|play)-/i.test(location.hash);
        IOHook.handle_message.before.addHandler('wtrec', (data) => {
            if (this.dispatchingReplay) return;
            if (initialLobbyPending && data?.msg === 'go_lobby') {
                initialLobbyPending = false;
                if (this.closeReplay) return true;
            }
            if (data && !skipRecv.has(data.msg)) {
                // Fallback init if play/watch wasn't observed
                if (!this._rec.startTime) {
                    this._rec.data = [];
                    this._rec.startTime = Date.now();
                    this._rec.createdAt = Date.now();
                    this._rec.username = this._rec.username || RCManager?.session?.username || DWEM.Modules.SiteInformation?.current_user || 'player';
                    this._rec.name = this.generateSessionName(this._rec.username, this._rec.createdAt);
                    this._rec.saved = false;
                }
                // Try to capture player name from player message structure
                if (data.msg === 'player') {
                    const candidate = data.name || data.username || data.player || data.char || null;
                    if (candidate && (!this._rec.username || this._rec.username === 'player')) {
                        this._rec.username = String(candidate);
                    }
                    if (candidate && (this._rec.name?.startsWith?.('player__') || !this._rec.name)) {
                        this._rec.name = this.generateSessionName(String(candidate), this._rec.createdAt || Date.now());
                    }
                }
                if (this._rec.startTime) {
                    const currentTime = new Date().getTime();
                    const timing = currentTime - this._rec.startTime;
                    try {
                        const clone = {...JSON.parse(JSON.stringify(data))};
                        this._rec.data.push({...clone, wtrec: {type: 'receive', timing}});
                    } catch (e) {}
                }
            }
            if (data?.msg === 'game_client') {
                try {
                    const container = document.createElement('div');
                    container.innerHTML = data.content;
                    this._rec.version = data.version;
                    this._rec.keyPath = `game-${this._rec.version}`;
                    this._rec.valuePath = `/gamedata/${this._rec.version}`;
                    this._rec.styles = Array.from(container.querySelectorAll('link')).map(link => link.getAttribute('href'));
                    this._rec.images = Array.from(container.querySelectorAll('img')).map(link => link.getAttribute('src'));
                } catch (e) {}
            } else if (data?.msg === 'version') {
                try {
                    const all = Object.keys(require.s.contexts._.defined);
                    this._rec.sources = all
                        .filter(p => p.startsWith(this._rec.keyPath))
                        .map(p => p.replace(this._rec.keyPath, this._rec.valuePath) + '.js');
                    this._rec.resources = [...this._rec.sources, ...this._rec.styles, ...this._rec.images];
                    (async () => {
                        try {
                            this._rec.blobs = await Promise.all(this._rec.resources.map(r => fetch(r).then(r => r.blob()).catch(() => null)));
                        } catch (e) {}
                    })();
                } catch (e) {}
            } else if (DWEM.Modules.SiteInformation?.playing && this._rec.enabled && (data?.msg === 'go_lobby' || data?.msg === 'game_ended')) {
                // finalize and persist
                (async () => {
                    try {
                        if (this._rec.saved) return; // avoid double-save
                        this._rec.saved = true;
                        // Always recompute final name from best-known username
                        const finalName = this.generateSessionName(this._rec.username || DWEM.Modules.SiteInformation?.current_user, this._rec.createdAt || Date.now());
                        const session = {
                            name: finalName,
                            createdAt: this._rec.createdAt || Date.now(),
                            username: this._rec.username,
                            version: this._rec.version,
                            resources: Array.isArray(this._rec.resources) ? this._rec.resources : [],
                            blobs: Array.isArray(this._rec.blobs) ? this._rec.blobs.map(b => b || new Blob()) : [],
                            data: Array.isArray(this._rec.data) ? this._rec.data : []
                        };
                        await this.saveSession(session);
                        const size = await this.estimateSessionSize(session);
                        DWEM.Modules.CommandManager?.sendChatMessage?.(`wtrec saved: ${session.name} (${session.data.length} msgs, ${(size/1024/1024).toFixed(2)}MB)`);
                    } catch (e) {
                        console.error('WTRec save error', e);
                    } finally {
                        // reset per game
                        this._rec.data = [];
                        this._rec.startTime = 0;
                        this._rec.resources = [];
                        this._rec.blobs = [];
                        this._rec.name = null;
                        this._rec.createdAt = 0;
                        this._rec.username = null;
                        this._rec.saved = false;
                    }
                })();
            }
        }, 999);

        IOHook.handle_message.before.addHandler('wtrec-metadata', data =>
            data.msg === 'wtrec_input' || data.msg === 'wtrec_status', -1000);

        // RCManager wiring: enable/disable by rc option
        RCManager?.addHandlers?.('WTRec', {
            onGameInitialize: (rcfile) => {
                try {
                    const enabled = RCManager.getRCOption(rcfile, 'record_wtrec', 'boolean', false);
                    this._rec.enabled = !!enabled;
                    if (this._rec.enabled) {
                        this._rec.username = RCManager?.session?.username || DWEM.Modules.SiteInformation.current_user || this._rec.username;
                    }
                } catch (e) {
                    this._rec.enabled = false;
                }
            },
            onGameEnd: () => {
                // If something left, the go_lobby handler above will persist; ensure reset
                this._rec.startTime = 0;
                this._rec.data = [];
                this._rec.resources = [];
                this._rec.blobs = [];
                this._rec.name = null;
                this._rec.createdAt = 0;
            }
        }, 0);

        // Add /wtrec commands via CommandManager
        const registerCommands = () => {
            const CM = DWEM.Modules.CommandManager;
            if (!CM?.addCommand) return false;
            // /wtrec list
            CM.addCommand('/wtrec list', [], async () => {
                try {
                    const sessions = await this.listSessions();
                    const estimates = await (navigator.storage?.estimate?.() || Promise.resolve({}));
                    const usage = estimates.usage || 0;
                    const quota = estimates.quota || 0;
                    const rows = await Promise.all(sessions.map(async (s, i) => {
                        const size = await this.estimateSessionSize(s);
                        return `#${i} ${s.name} - ${s.data?.length || 0} msgs, ${(size/1024/1024).toFixed(2)}MB`;
                    }));
                    const remain = Math.max(quota - usage, 0);
                    const footer = `Quota: ${(quota/1024/1024).toFixed(2)}MB, Used: ${(usage/1024/1024).toFixed(2)}MB, Free: ${(remain/1024/1024).toFixed(2)}MB`;
                    CM.sendChatMessage((rows.length ? rows.join('<br>') : '(no sessions)') + '<br>' + footer);
                } catch (e) {
                    CM.sendChatMessage('Failed to list wtrec sessions');
                }
            }, {module: WTRec.name, description: 'List recorded sessions'});

            // helper: resolve name or index
            const resolveTargets = async (arg) => {
                const all = await this.listSessions();
                if (!arg || arg === 'all') return all.map(s => s.name);
                const idx = Number.isInteger(+arg) ? parseInt(arg, 10) : NaN;
                if (!isNaN(idx)) {
                    const target = all[idx];
                    return target ? [target.name] : [];
                }
                const byName = all.find(s => s.name === arg);
                return byName ? [byName.name] : [];
            };

            // /wtrec download [all|name|index]
            CM.addCommand('/wtrec download', ['string?'], async (target) => {
                const names = await resolveTargets(target || 'all');
                if (!names.length) { CM.sendChatMessage('No matching wtrec session'); return; }
                for (const name of names) {
                    try {
                        const session = await this.getSession(name);
                        if (!session) continue;
                        const blob = await this.buildZipFromSession(session);
                        const a = document.createElement('a');
                        a.href = URL.createObjectURL(blob);
                        a.download = `${name}.wtrec`;
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                    } catch (e) { console.error(e); }
                }
                CM.sendChatMessage(`Downloaded ${names.length} session(s).`);
            }, {module: WTRec.name, description: 'Download wtrec zip', argDescriptions: ['all|name|index']});

            // /wtrec delete [all|name|index]
            CM.addCommand('/wtrec delete', ['string?'], async (target) => {
                const names = await resolveTargets(target || 'all');
                if (!names.length) { CM.sendChatMessage('No matching wtrec session'); return; }
                for (const name of names) {
                    try { await this.deleteSession(name); } catch (e) { console.error(e); }
                }
                CM.sendChatMessage(`Deleted ${names.length} session(s).`);
            }, {module: WTRec.name, description: 'Delete recorded sessions', argDescriptions: ['all|name|index']});

            // /wtrec status
            CM.addCommand('/wtrec status', [], async () => {
                try {
                    const rec = this._rec || {};
                    const running = !!rec.startTime;
                    const count = Array.isArray(rec.data) ? rec.data.length : 0;
                    const resCount = Array.isArray(rec.resources) ? rec.resources.length : 0;
                    const blobsReady = Array.isArray(rec.blobs) ? rec.blobs.filter(Boolean).length : 0;
                    const estimates = await (navigator.storage?.estimate?.() || Promise.resolve({}));
                    const usage = estimates.usage || 0;
                    const quota = estimates.quota || 0;
                    const remain = Math.max(quota - usage, 0);
                    const lines = [
                        `enabled: ${rec.enabled ? 'yes' : 'no'}`,
                        `recording: ${running ? 'yes' : 'no'}`,
                        `name: ${rec.name || '(pending)'}`,
                        `user: ${rec.username || '(unknown)'}`,
                        `messages: ${count}`,
                        `resources: ${resCount} (fetched: ${blobsReady})`,
                        `createdAt: ${rec.createdAt ? new Date(rec.createdAt).toISOString() : '-'}`,
                        `quota: ${(quota/1024/1024).toFixed(2)}MB, used: ${(usage/1024/1024).toFixed(2)}MB, free: ${(remain/1024/1024).toFixed(2)}MB`
                    ];
                    CM.sendChatMessage(lines.join('<br>'));
                } catch (e) {
                    CM.sendChatMessage('Failed to show wtrec status');
                }
            }, {module: WTRec.name, description: 'Show current wtrec recording status'});

            // /wtrec (help for this module)
            CM.addCommand('/wtrec', [], () => {
                const cmds = CM.getCommandsByModule(WTRec.name);
                const html = `<b>WTRec Commands</b><br>` + CM.generateHelpHTML(cmds);
                CM.sendChatMessage(html);
            }, {module: WTRec.name, description: 'Show WTRec command help', aliases: ['/wtrec help']});
            return true;
        };

        // Try immediate registration; if not yet available, retry shortly
        if (!registerCommands()) {
            let attempts = 0;
            const timer = setInterval(() => {
                attempts++;
                if (registerCommands() || attempts > 20) {
                    clearInterval(timer);
                }
            }, 250);
        }

        const params = new URLSearchParams(location.search);
        let wtrecUrl = params.get('wtrec_url');
        try {
            const url = new URL(wtrecUrl);
            if (!['https://wtrec.nemelex.cards', 'https://wtrec-v2.nemelex.cards',
                'https://wtrec-json.nemelex.cards', 'https://wtrec-v2-json.nemelex.cards'].includes(url.origin)) wtrecUrl = null;
        } catch {
            wtrecUrl = null;
        }
        if (wtrecUrl) {
            const wtrecTime = parseInt(params.get('wtrec_time') || '0', 10);
            const autoplay = params.get('wtrec_autoplay') !== 'false';
            const speed = parseFloat(params.get('wtrec_speed') || '10');
            fetchRecordingBlob(wtrecUrl)
                .then(b => this.playWTRec(b, {startTime: wtrecTime, autoplay, speed}))
                .catch(error => {
                    console.error('WTRec playback failed', error);
                    alert(`Could not play this WTRec. ${error.message}`);
                });
        }
    }
}
