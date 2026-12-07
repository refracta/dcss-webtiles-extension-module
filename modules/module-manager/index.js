const style = `
    dialog {
        --margin: min(50px, 4vw, 6vh);
        position: fixed;
        inset: var(--margin) auto auto var(--margin);
        box-sizing: border-box;
        width: calc(100% - 2 * var(--margin));
        max-width: none;
        max-height: calc(100% - 2 * var(--margin));
        margin: 0;
        padding: min(20px, 3vw);
        border: 1px solid #000;
        outline: 2px solid #7d623c;
        background: #040204;
        color: #fff;
        font: inherit;
        font-family: var(--crt-font, monospace);
    }
    dialog[open] { display: flex; flex-direction: column; }
    dialog::backdrop { background: rgba(0, 0, 0, .65); }
    header { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
    h2, h3, p, dl, dd { margin: 0; }
    h2 { font-size: 18px; }
    h3 { font-size: 1em; overflow-wrap: anywhere; }
    a { color: inherit; }
    .version-actions { display: flex; align-items: baseline; flex-wrap: wrap; justify-content: end; gap: 8px; }
    .project-link, .update-button { font-size: .875em; }
    .project-link { color: #ccc; }
    .update-button { border: 1px solid #7d623c; background: transparent; color: #ffdf87; padding: 2px 6px; }
    .update-button:hover:enabled { border-color: #ffdf87; }
    .filters { display: flex; flex-wrap: wrap; gap: 12px; margin: 12px 0 8px; }
    button { font: inherit; cursor: pointer; }
    .filters button, .inspect {
        border: 0; background: transparent; color: inherit; text-align: left; padding: 0;
    }
    .filters button { color: #bbb; border-bottom: 2px solid transparent; }
    .filters button[aria-pressed=true] { color: #ffdf87; border-color: #7d623c; }
    .filters button:hover, .inspect:hover { text-decoration: underline; }
    .panes {
        display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
        min-height: 0; border-block: 1px solid #7d623c;
    }
    .module-list, .info { overflow: auto; min-width: 0; }
    .module-list { padding: 4px 8px 4px 0; }
    .row:not([hidden]) {
        display: grid; grid-template-columns: auto minmax(0, 1fr) auto;
        align-items: center; gap: 8px; padding: 3px 8px;
        border-inline-start: 3px solid transparent;
    }
    .row:nth-of-type(even) { background: #1b1b1b; }
    .row[data-selected] { border-color: #c69b58; background: #333; }
    input { accent-color: #7d623c; margin: 0; }
    .inspect { overflow-wrap: anywhere; padding-block: 1px; }
    .flag { font-size: .875em; color: #bdbdbd; }
    [data-pending] .flag, .changes, .reason { color: #ffdf87; }
    .info { border-inline-start: 1px solid #53432d; padding: 12px 16px; }
    .version { color: #bbb; font-weight: normal; }
    .info p:not(:empty) { margin-top: 10px; }
    .info dt { margin: 14px 0 3px; color: #bbb; }
    .info dd, .info p { overflow-wrap: anywhere; }
    .readme { margin-top: 16px; border-top: 1px solid #53432d; }
    .readme h4 { margin: 12px 0 6px; font-size: .875em; color: #bbb; }
    .readme-body { overflow-wrap: anywhere; }
    .readme-body :is(h1, h2, h3) { margin: 1em 0 .4em; font-size: 1.05em; }
    .readme-body > :first-child { margin-top: 0; }
    .readme-body :is(ul, ol) { padding-left: 1.6em; }
    .readme-body pre { overflow-x: auto; padding: 8px; background: #1b1b1b; }
    .readme-body code { font-family: inherit; color: #ffdf87; }
    .readme-body pre code { color: inherit; }
    .readme-body img { max-width: 100%; height: auto; }
    .readme-body table { display: block; overflow-x: auto; border-collapse: collapse; }
    .readme-body :is(th, td) { border: 1px solid #53432d; padding: 3px 6px; }
    .empty { color: #ccc; padding: 8px; }
    footer { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 10px; }
    .message { flex: 1 1 200px; color: #ccc; font-size: .875em; }
    .message.changes { color: #ffdf87; }
    footer button { padding: 5px 14px; border: 1px solid #7d623c; background: #7d623c; color: #fff; }
    footer button:hover:enabled { border-color: #fff; }
    button:disabled { background: #292624; color: #aaa; border-color: #514638; cursor: default; }
    :focus-visible { outline: 1px solid #ffdf87; outline-offset: 1px; }
    @media (max-width: 700px) {
        .panes { display: flex; flex-direction: column; overflow: auto; }
        .module-list { max-height: 35vh; flex: 0 0 auto; padding-right: 0; }
        .info { overflow: visible; border: 0; border-top: 1px solid #53432d; padding: 10px 4px; }
    }
`;

async function loadReadme(url) {
    const response = await fetch(url);
    if (response.status === 404 || response.status === 410) {
        return null;
    }
    if (!response.ok) {
        throw new Error(`README request failed (${response.status})`);
    }
    if (response.headers.get('Content-Type')?.startsWith('text/html')) {
        return null;
    }
    const markdown = await response.text();
    const template = document.createElement('template');
    try {
        const {default: MarkdownIt} = await import('https://cdn.jsdelivr.net/npm/markdown-it@15.0.3/+esm');
        template.innerHTML = new MarkdownIt({html: false}).render(markdown);
        for (const link of template.content.querySelectorAll('a[href]')) {
            link.href = new URL(link.getAttribute('href'), response.url).href;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
        }
        for (const img of template.content.querySelectorAll('img[src]')) {
            img.src = new URL(img.getAttribute('src'), response.url).href;
            img.loading = 'lazy';
        }
    } catch {
        const pre = document.createElement('pre');
        pre.textContent = markdown;
        template.content.replaceChildren(pre);
    }
    return template.content;
}

export default class ModuleManager {
    static name = 'ModuleManager';
    static version = '1.0';
    static dependencies = [];
    static description = 'Manage which DWEM modules start when Webtiles loads.';

    readmes = new Map();

    onLoad() {
        this.content = document.createElement('div');
        this.content.setAttribute('data-html2canvas-ignore', 'true');
        this.shadow = this.content.attachShadow({mode: 'open'});
        this.shadow.innerHTML = `
            <style>${style}</style>
            <dialog aria-labelledby="manager-title">
                <header>
                    <h2 id="manager-title">Module Manager</h2>
                    <div class="version-actions">
                        <a class="project-link" href="https://github.com/refracta/dcss-webtiles-extension-module" target="_blank" rel="noopener"></a>
                        <button type="button" class="update-button" title="Fetch the latest DWEM version and reload Webtiles">Update DWEM</button>
                    </div>
                </header>
                <div class="filters" role="group" aria-label="Filter modules">
                    <button type="button" data-filter="all">All (<span></span>)</button>
                    <button type="button" data-filter="off">Off (<span></span>)</button>
                    <button type="button" data-filter="pending">Changes (<span></span>)</button>
                </div>
                <div class="panes">
                    <div class="module-list"></div>
                    <section class="info" aria-labelledby="module-name">
                        <h3 id="module-name"><span class="name"></span><span class="version"></span></h3>
                        <p class="description"></p><p class="reason"></p>
                        <dl><dt>Dependencies</dt><dd class="dependencies"></dd>
                            <dt>Entrypoint</dt><dd><a class="entrypoint"></a></dd></dl>
                        <section class="readme" aria-label="README" hidden>
                            <h4><a target="_blank" rel="noopener noreferrer">README.md</a></h4>
                            <div class="readme-body"></div>
                        </section>
                    </section>
                </div>
                <footer>
                    <span class="message" role="status"></span>
                    <button class="close-button" type="button">Close</button>
                    <button class="reload-button" type="button">Reload now</button>
                </footer>
            </dialog>`;
        document.body.append(this.content);
        this.container = this.shadow.querySelector('dialog');
        this.shadow.querySelector('.project-link').textContent = `DWEM v${DWEM.Config.Version}`;
        const update = this.shadow.querySelector('.update-button');
        if (localStorage.DWEM_DEBUG === 'true') {
            update.disabled = true;
            update.title = 'The debug loader is active.';
        }
        update.onclick = () => this.updateVersion(update);
        this.shadow.querySelector('.close-button').onclick = () => this.toggle(false);
        this.shadow.querySelector('.reload-button').onclick = () => location.reload();
        this.filter = 'all';
        this.filters = this.shadow.querySelectorAll('[data-filter]');
        for (const button of this.filters) {
            button.onclick = () => {
                this.filter = button.dataset.filter;
                this.updateStatus();
            };
        }
        this.container.addEventListener('click', event => {
            if (event.target === this.container) {
                const rect = this.container.getBoundingClientRect();
                if (event.clientX < rect.left || event.clientX > rect.right ||
                    event.clientY < rect.top || event.clientY > rect.bottom) {
                    this.toggle(false);
                }
            }
        });
        window.addEventListener('keydown', event => {
            if ((event.ctrlKey && event.key === 'F12') || (this.container.open && event.key === 'Escape')) {
                event.preventDefault();
                event.stopPropagation();
                this.toggle();
            }
        }, true);
    }

    async updateVersion(button) {
        button.disabled = true;
        button.textContent = 'Checking…';
        try {
            const response = await fetch('https://api.github.com/repos/refracta/dcss-webtiles-extension-module/commits/main', {cache: 'no-store'});
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            const {sha} = await response.json();
            if (!/^[0-9a-f]{40}$/.test(sha)) {
                throw new Error('Invalid commit SHA');
            }
            localStorage.setItem('DWEM_LATEST', sha);
            localStorage.setItem('DWEM_LATEST_TIME', String(Date.now()));
            location.reload();
        } catch {
            button.disabled = false;
            button.textContent = 'Update DWEM';
            this.shadow.querySelector('.message').textContent = 'Could not check for a DWEM update. Try again.';
        }
    }

    toggle(forceState = !this.container.open) {
        if (forceState && !this.container.open) {
            this.showModules();
            this.container.showModal();
        } else if (!forceState && this.container.open) {
            this.container.close();
        }
    }

    showModules() {
        const list = this.shadow.querySelector('.module-list');
        list.replaceChildren();
        this.rows = new Map();
        const modules = [...DWEM.ModuleClasses].sort((a, b) => a.name.localeCompare(b.name));
        for (const module of modules) {
            const row = document.createElement('div');
            row.className = 'row';
            row.innerHTML = '<input type="checkbox"><button type="button" class="inspect"></button><span class="flag"></span>';
            const inspect = row.querySelector('.inspect');
            inspect.textContent = module.name;
            inspect.onclick = () => {
                this.showDetails(module);
                if (DWEM.Modules[module.name]) {
                    module.onMMMClicked?.();
                }
            };
            const checkbox = row.querySelector('input');
            checkbox.setAttribute('aria-label', `Enable ${module.name}`);
            checkbox.disabled = module.name === ModuleManager.name;
            checkbox.onchange = () => {
                const config = DWEM.Config;
                const disabled = new Set(config.DisabledModules);
                if (checkbox.checked) {
                    disabled.delete(module.path);
                } else {
                    disabled.add(module.path);
                }
                DWEM.Config = {...config, DisabledModules: [...disabled]};
                this.updateStatus(module);
            };
            this.rows.set(module, row);
            list.append(row);
        }
        this.empty = document.createElement('p');
        this.empty.className = 'empty';
        list.append(this.empty);
        this.updateStatus();
    }

    updateStatus(preferred = this.selected) {
        const disabled = new Set(DWEM.Config.DisabledModules);
        const active = new Set(DWEM.getActiveModuleClasses(disabled));
        const available = new Set([...active].flatMap(module => [module.name, module.identifier]));
        const counts = {all: this.rows.size, off: this.rows.size - active.size, pending: 0};
        let firstVisible;
        let focusMoved = false;
        for (const [module, row] of this.rows) {
            const enabled = !disabled.has(module.path) || module.name === ModuleManager.name;
            const next = active.has(module);
            const pending = Object.hasOwn(DWEM.Modules, module.name) !== next;
            row.querySelector('input').checked = enabled;
            row.toggleAttribute('data-pending', pending);
            let status = next ? '' : (enabled ? 'Blocked' : 'Off');
            if (pending) {
                counts.pending++;
                status = next ? 'Off → On' : 'On → Off';
            }
            row.querySelector('.flag').textContent = module.name === ModuleManager.name ? 'Always on' : status;
            const missing = module.dependencies.filter(dep => !available.has(dep));
            row.dataset.reason = enabled && missing.length ? `Needs ${missing.join(', ')} to start.` : '';
            const hidden = (this.filter === 'off' && next) || (this.filter === 'pending' && !pending);
            if (hidden && row.contains(this.shadow.activeElement)) {
                focusMoved = true;
            }
            row.hidden = hidden;
            if (!hidden) {
                firstVisible ??= module;
            }
        }
        for (const button of this.filters) {
            button.setAttribute('aria-pressed', String(this.filter === button.dataset.filter));
            button.querySelector('span').textContent = counts[button.dataset.filter];
        }
        this.empty.hidden = !!firstVisible;
        this.empty.textContent = this.filter === 'off' ? 'No modules are off.' : 'No pending changes.';
        this.showDetails(this.rows.get(preferred)?.hidden === false ? preferred : firstVisible);
        if (focusMoved) {
            const target = this.rows.get(this.selected)?.querySelector('.inspect') ?? this.shadow.querySelector('[aria-pressed=true]');
            target.focus();
        }
        this.shadow.querySelector('.reload-button').disabled = counts.pending === 0;
        const message = this.shadow.querySelector('.message');
        message.classList.toggle('changes', counts.pending > 0);
        message.textContent = counts.pending
            ? `${counts.pending} module${counts.pending === 1 ? '' : 's'} will change on reload.`
            : 'Selections are saved automatically and apply on reload.';
    }

    showDetails(module) {
        const changed = module !== this.selected;
        const previous = this.rows.get(this.selected);
        previous?.removeAttribute('data-selected');
        previous?.querySelector('.inspect').removeAttribute('aria-current');
        this.selected = module;
        const info = this.shadow.querySelector('.info');
        info.hidden = !module;
        if (!module) {
            return;
        }
        const row = this.rows.get(module);
        row.setAttribute('data-selected', '');
        row.querySelector('.inspect').setAttribute('aria-current', 'true');
        info.querySelector('.name').textContent = module.name;
        info.querySelector('.version').textContent = `:${module.version}`;
        info.querySelector('.description').textContent = module.description ?? '';
        info.querySelector('.reason').textContent = row.dataset.reason;
        info.querySelector('.dependencies').textContent = module.dependencies.join(', ') || 'None';
        const link = info.querySelector('.entrypoint');
        link.href = new URL(module.path, DWEM.Entrypoint).href;
        link.textContent = module.path;
        link.title = link.href;
        if (changed) {
            info.scrollTop = 0;
            this.showReadme(module, link);
        }
    }

    async showReadme(module, entrypoint) {
        const section = this.shadow.querySelector('.readme');
        section.hidden = true;
        if (!['http:', 'https:'].includes(entrypoint.protocol)) {
            return;
        }
        const url = new URL('README.md', entrypoint.href).href;
        section.querySelector('a').href = url;
        const body = section.querySelector('.readme-body');
        let request = this.readmes.get(url);
        if (!request) {
            request = loadReadme(url);
            this.readmes.set(url, request);
        }
        try {
            const content = await request;
            if (!content || this.selected !== module) {
                return;
            }
            body.replaceChildren(content.cloneNode(true));
        } catch {
            if (this.readmes.get(url) === request) {
                this.readmes.delete(url);
            }
            if (this.selected !== module) {
                return;
            }
            body.textContent = 'Could not load README.md.';
        }
        section.hidden = false;
    }
}
