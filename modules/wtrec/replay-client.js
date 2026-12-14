export function recordingArchive(url) {
    if (!url) return null;
    try {
        const {protocol, host} = new URL(url);
        if (protocol !== 'https:') return null;
        if (host === 'wtrec-v2.nemelex.cards' || host === 'wtrec-v2-json.nemelex.cards') return 'v2';
        if (host === 'wtrec.nemelex.cards' || host === 'wtrec-json.nemelex.cards') return 'v1';
    } catch {
        return null;
    }
    return null;
}

export async function fetchRecordingBlob(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status} while loading ${response.url || url}`);
    return response.blob();
}

export async function readRecording(JSZip, file) {
    const zip = await JSZip.loadAsync(file);
    const entry = zip.file('wtrec.json');
    if (!entry) throw new Error('The archive is missing wtrec.json.');
    const {data, type, resourcePath} = JSON.parse(await entry.async('string'));
    if (!Array.isArray(data) || !data.length ||
        !data.every(frame => frame?.wtrec && Number.isFinite(frame.wtrec.timing))) {
        throw new Error('The archive has no playable timeline.');
    }
    let files = Object.values(zip.files).filter(f => !f.dir && f.name !== entry.name);
    if (!files.length && type === 'server') {
        const resources = await JSZip.loadAsync(await fetchRecordingBlob(resourcePath));
        files = Object.values(resources.files).filter(f => !f.dir);
    }
    const assets = await Promise.all(files.map(async file => {
        if (file.name.endsWith('/ui-layouts.js')) {
            // Older clients schedule a scroll callback that can outlive its popup.
            // The archived code assumes top_popup() always returns a jQuery object.
            const source = (await file.async('string')).replaceAll(
                'if (!$popup.hasClass("formatted-scroller"))',
                'if (!$popup || !$popup.hasClass("formatted-scroller"))'
            );
            return [file.name, new Blob([source], {type: 'text/javascript'})];
        }
        return [file.name, await file.async('blob')];
    }));
    return {data, assets};
}

function requireModules(names) {
    return new Promise((resolve, reject) => require(names, (...modules) => resolve(modules), reject));
}

function waitForClient(ready) {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Timed out loading the recorded WebTiles client.')), 30000);
    });
    return Promise.race([ready, timeout]).finally(() => clearTimeout(timer));
}

export function createReplayClient(dispatch, assets) {
    const bundles = new Map();
    for (const [filename, blob] of assets) {
        const match = filename.match(/(?:^|\/)gamedata\/([^/]+)\/(.+)$/);
        if (!match) continue;
        const [, version, path] = match;
        if (!bundles.has(version)) bundles.set(version, new Map());
        const type = path.endsWith('.css') ? 'text/css' : blob.type;
        bundles.get(version).set(path, URL.createObjectURL(blob.slice(0, blob.size, type)));
    }

    let loaded = false;
    let menuDepth = 0;
    async function loadClient(frame) {
        reset();
        // The recorder deduplicates resources by content. A shared ZIP may have
        // the same files under another build's directory name.
        const files = bundles.get(frame.version) ?? (bundles.size === 1 ? bundles.values().next().value : null);
        const paths = {};
        for (const [path, url] of files || []) {
            if (path.endsWith('.js')) paths[path.slice(0, -3)] = url + '#';
        }
        // Live DWEM game mappers match version/name IDs and expect RC options
        // negotiated by a live session. Keep the player's flat AMD module IDs.
        require.config({paths});
        const content = frame.content
            .replaceAll(`game-${frame.version}/game`, 'game')
            .replace(/\/gamedata\/[\w-]+\/([^\s"']+)/g, (url, path) => files?.get(path) ?? url);
        loaded = true;
        dispatch({...frame, content});
        await waitForClient((async () => {
            // The inline game_client script first requires jquery/client and then
            // the game. Queue behind both stages before dispatching game frames.
            await requireModules(['jquery', 'client']);
            await requireModules(['game']);
            await Promise.all(Array.from(document.querySelectorAll('#game img[src]'), image => image.decode()));
        })());
    }

    function reset() {
        menuDepth = 0;
        if (!loaded) return;
        const ui = require.defined('ui') ? require('ui') : null;
        if (require.defined('menu')) dispatch({msg: 'close_all_menus'});
        ui?.hide_all_popups?.();
        $(document).trigger('game_cleanup');
        $('#game').empty();
        require('client').set_layer('lobby');
        loaded = false;
    }

    return {
        applyFrame(frame) {
            if (frame.wtrec.type !== 'receive' || ['wtrec_input', 'wtrec_status', 'go_lobby'].includes(frame.msg)) return;
            // Several WebTiles handlers modify the message and its nested data.
            const message = structuredClone(frame);
            if (message.msg === 'game_client') return loadClient(message);
            if (loaded && message.msg === 'ui-stack') {
                const popups = () => Array.from(document.querySelectorAll('#ui-stack > * .ui-popup-inner > :first-child'));
                const isMenu = popup => popup.matches('.menu, .menu_txt');
                // The initial spectator snapshot describes the entire stack. Open
                // events may already have arrived. Unwind them inside the snapshot
                // so the native spectator-only, once-per-game guard covers both.
                const close = popups().reverse().map(popup => ({msg: isMenu(popup) ? 'close_menu' : 'ui-pop'}));
                message.items.unshift(...close);
                dispatch(message);
                menuDepth = popups().filter(isMenu).length;
                return;
            }
            // A spectator can receive menu_scroll before the corresponding menu,
            // or join after a menu was opened. No local menu can accept that delta.
            if (!menuDepth && ['menu_scroll', 'update_menu', 'update_menu_items', 'close_menu'].includes(message.msg)) return;
            if (message.msg === 'menu') {
                if (!menuDepth) delete message.replace;
                if (!message.replace) menuDepth++;
            } else if (message.msg === 'close_menu') {
                menuDepth--;
            } else if (message.msg === 'close_all_menus') {
                menuDepth = 0;
            }
            dispatch(message);
        },
        reset,
        dispose() {
            try {
                reset();
            } finally {
                for (const files of bundles.values()) {
                    for (const url of files.values()) URL.revokeObjectURL(url);
                }
            }
        }
    };
}
