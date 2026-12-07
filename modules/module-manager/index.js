const style = `
    dialog {
        --margin: min(50px, 4vw, 6vh);
        position: fixed;
        inset: var(--margin) auto auto var(--margin);
        box-sizing: border-box;
        width: calc(100% - 2 * var(--margin));
        max-width: none;
        height: calc(100% - 2 * var(--margin));
        max-height: none;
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
    .toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin: 12px 0 8px; }
    .filters { display: flex; flex-wrap: wrap; gap: 12px; }
    .add-module { display: flex; gap: 4px; max-width: 100%; }
    .add-module input { min-width: 0; background: #1b1b1b; color: #fff; border: 1px solid #7d623c; font: inherit; padding: 2px 5px; }
    .add-module button, .remove-module { border: 1px solid #7d623c; background: transparent; color: #ffdf87; }
    button { font: inherit; cursor: pointer; }
    .filters button, .inspect, .dependencies button {
        border: 0; background: transparent; color: inherit; text-align: left; padding: 0;
    }
    .dependencies button { color: #ffdf87; text-decoration: underline; overflow-wrap: anywhere; }
    .filters button { color: #bbb; border-bottom: 2px solid transparent; }
    .filters button[aria-pressed=true] { color: #ffdf87; border-color: #7d623c; }
    .filters button:hover, .inspect:hover { text-decoration: underline; }
    .panes {
        display: grid; grid-template-columns: min(36ch, 42%) minmax(0, 1fr);
        flex: 1; min-height: 0; border-block: 1px solid #7d623c;
    }
    .module-list, .info { overflow: auto; min-width: 0; min-height: 0; }
    .module-list { padding: 4px 8px 4px 0; }
    .row:not([hidden]) {
        display: grid; grid-template-columns: auto minmax(0, 1fr) auto;
        align-items: center; gap: 8px; padding: 3px 8px;
        border-inline-start: 3px solid transparent;
    }
    .row:nth-of-type(even) { background: #1b1b1b; }
    .remove-module { margin-top: 8px; }
    .row[data-selected] { border-color: #c69b58; background: #333; }
    input { accent-color: #7d623c; margin: 0; }
    .inspect { overflow-wrap: anywhere; padding-block: 1px; }
    .flag { font-size: .875em; color: #bdbdbd; }
    [data-pending] .flag, .changes { color: #ffdf87; }
    .reason { color: #ff7777; }
    .info { border-inline-start: 1px solid #53432d; padding: 12px 16px; }
    .version { color: #bbb; font-weight: normal; }
    .info p:not(:empty) { margin-top: 10px; }
    .info .author:not(:empty) { margin-top: 2px; color: #bbb; }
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

function moduleURL(path) {
    try {
        return new URL(path, DWEM.Entrypoint);
    } catch {
        return null;
    }
}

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
    static author = 'refracta';
    static dependencies = [];
    static description = 'Manage which DWEM modules start when Webtiles loads.';

    readmes = new Map();
    previews = new Map();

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
                <div class="toolbar">
                    <div class="filters" role="group" aria-label="Filter modules">
                        <button type="button" data-filter="all">All (<span></span>)</button>
                        <button type="button" data-filter="off">Off (<span></span>)</button>
                    </div>
                    <form class="add-module">
                        <input type="url" name="url" required aria-label="Module URL" placeholder="Module URL" spellcheck="false">
                        <button type="submit">Add module</button>
                    </form>
                </div>
                <div class="panes">
                    <div class="module-list"></div>
                    <section class="info" aria-labelledby="module-name">
                        <h3 id="module-name"><span class="name"></span><span class="version"></span></h3>
                        <p class="author"></p>
                        <p class="description"></p><p class="reason"></p>
                        <dl><dt>Dependencies</dt><dd class="dependencies"></dd>
                            <dt>Entrypoint</dt><dd><a class="entrypoint"></a></dd></dl>
                        <button type="button" class="remove-module" hidden>Remove module</button>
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
        this.initialUserPaths = new Set(DWEM.Config.UserModules);
        const form = this.shadow.querySelector('.add-module');
        const input = form.elements.url;
        input.oninput = () => input.setCustomValidity('');
        form.onsubmit = event => {
            event.preventDefault();
            const url = new URL(input.value);
            const config = DWEM.Config;
            if (!['http:', 'https:'].includes(url.protocol)) {
                input.setCustomValidity('Enter an HTTP or HTTPS module URL.');
            } else if (config.Modules.some(path => moduleURL(path)?.href === url.href)) {
                input.setCustomValidity('This module URL is already in the list.');
            }
            if (!input.reportValidity()) return;
            DWEM.Config = {...config, UserModules: [...config.UserModules, url.href]};
            form.reset();
            this.filter = 'all';
            this.previewModule(url.href);
        };
        this.shadow.querySelector('.remove-module').onclick = () => {
            const config = DWEM.Config;
            const path = this.selected.path;
            const defaults = JSON.parse(localStorage.getItem('DWEM_MODULES') ?? '[]');
            DWEM.Config = {
                ...config,
                UserModules: config.UserModules.filter(item => item !== path),
                DisabledModules: defaults.includes(path) ? config.DisabledModules : config.DisabledModules.filter(item => item !== path)
            };
            this.previews.delete(path);
            input.setCustomValidity('');
            this.showModules(path);
            input.focus();
        };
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

    async previewModule(path) {
        const preview = {path, name: path, status: 'Reading…'};
        this.previews.set(path, preview);
        this.showModules(path);
        try {
            const {default: module} = await import(path);
            const dependencies = module?.dependencies ?? [];
            if (typeof module !== 'function' || typeof module.name !== 'string' ||
                typeof module.version !== 'string' || !Array.isArray(dependencies) ||
                !dependencies.every(dep => typeof dep === 'string')) {
                throw new Error('Expected a DWEM module class with a name, version and valid dependencies.');
            }
            Object.assign(preview, {
                name: module.name, version: module.version, author: module.author,
                description: module.description, dependencies, status: 'Adding'
            });
        } catch (error) {
            preview.status = 'Not loaded';
            preview.error = `Could not read module information. ${error?.message ?? error}`;
        }
        if (this.previews.get(path) === preview && this.container.open) this.showModules();
    }

    showModules(preferredPath = this.selected?.path) {
        const list = this.shadow.querySelector('.module-list');
        list.replaceChildren();
        this.rows = new Map();
        const modules = [...DWEM.ModuleClasses];
        const imported = new Set(modules.map(module => module.path));
        for (const path of new Set([...this.initialUserPaths, ...DWEM.Config.UserModules])) {
            if (!imported.has(path)) modules.push({name: path, path, ...this.previews.get(path)});
        }
        for (const module of modules.sort((a, b) => a.name.localeCompare(b.name))) {
            const row = document.createElement('div');
            row.className = 'row';
            row.innerHTML = '<input type="checkbox"><button type="button" class="inspect"></button><span class="flag"></span>';
            const inspect = row.querySelector('.inspect');
            inspect.textContent = module.name;
            if (module.version) {
                const version = document.createElement('span');
                version.className = 'version';
                version.textContent = `:${module.version}`;
                inspect.append(version);
            }
            inspect.onclick = () => {
                this.showDetails(module);
                if (DWEM.Modules[module.name]) {
                    module.onMMMClicked?.();
                }
            };
            const checkbox = row.querySelector('input');
            checkbox.setAttribute('aria-label', `Enable ${module.name}`);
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
        this.updateStatus(modules.find(module => module.path === preferredPath));
    }

    updateStatus(preferred = this.selected) {
        const config = DWEM.Config;
        const paths = new Set(config.Modules);
        const disabled = new Set(config.DisabledModules);
        const removedPaths = DWEM.ModuleClasses.map(module => module.path).filter(path => !paths.has(path));
        const active = new Set(DWEM.getActiveModuleClasses([...disabled, ...removedPaths]));
        const available = new Set([...active].flatMap(module => [module.name, module.identifier]));
        const counts = {all: this.rows.size, off: 0, pending: 0};
        let firstVisible;
        let focusMoved = false;
        for (const [module, row] of this.rows) {
            const enabled = !disabled.has(module.path) || module.name === ModuleManager.name;
            const next = active.has(module);
            const removing = !paths.has(module.path);
            const imported = typeof module === 'function';
            const adding = !removing && !imported && (this.previews.has(module.path) || !this.initialUserPaths.has(module.path));
            const pending = adding || removing || (imported && Object.hasOwn(DWEM.Modules, module.name) !== next);
            const off = !next && !adding && !removing;
            if (off) counts.off++;
            const checkbox = row.querySelector('input');
            checkbox.checked = enabled && !removing;
            checkbox.disabled = !imported || removing || module.name === ModuleManager.name;
            row.toggleAttribute('data-pending', pending);
            let status = next ? '' : (enabled ? 'Blocked' : 'Off');
            if (pending) counts.pending++;
            if (removing) status = 'Removing';
            else if (adding) status = module.status ?? 'Adding';
            else if (!imported) status = 'Not loaded';
            else if (pending) status = next ? 'Off → On' : 'On → Off';
            row.querySelector('.flag').textContent = imported && module.name === ModuleManager.name ? 'Always on' : status;
            const missing = module.dependencies?.filter(dep => !available.has(dep)) ?? [];
            row.dataset.reason = (!imported && module.error) || (enabled && missing.length ? `Needs ${missing.join(', ')} to start.` : '');
            const hidden = this.filter === 'off' && !off;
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
        this.empty.textContent = this.filter === 'off' ? 'No modules are off.' : 'No modules.';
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
        info.querySelector('.version').textContent = module.version ? `:${module.version}` : '';
        const author = typeof module.author === 'string' ? module.author.trim() : '';
        info.querySelector('.author').textContent = author ? `By ${author}` : '';
        info.querySelector('.description').textContent = module.description ?? '';
        info.querySelector('.reason').textContent = row.dataset.reason;
        this.showDependencies(info.querySelector('.dependencies'), module.dependencies);
        info.querySelector('.remove-module').hidden = !DWEM.Config.UserModules.includes(module.path);
        const link = info.querySelector('.entrypoint');
        link.removeAttribute('href');
        const url = moduleURL(module.path);
        if (url && ['http:', 'https:'].includes(url.protocol)) link.href = url.href;
        link.textContent = module.path;
        link.title = link.href;
        if (changed) {
            info.scrollTop = 0;
            this.showReadme(module, link);
        }
    }

    showDependencies(list, dependencies) {
        list.replaceChildren();
        if (!dependencies?.length) {
            list.textContent = dependencies ? 'None' : '—';
            return;
        }
        for (const dependency of dependencies) {
            if (list.hasChildNodes()) list.append(', ');
            const target = DWEM.ModuleClasses.find(module => module.name === dependency || module.identifier === dependency);
            if (!target || !Object.hasOwn(DWEM.Modules, target.name)) {
                list.append(dependency);
                continue;
            }
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = dependency;
            button.onclick = () => {
                const row = this.rows.get(target);
                if (row.hidden) {
                    this.filter = 'all';
                    this.updateStatus(target);
                } else {
                    this.showDetails(target);
                }
                row.querySelector('.inspect').focus();
            };
            list.append(button);
        }
    }

    async showReadme(module, entrypoint) {
        const section = this.shadow.querySelector('.readme');
        section.hidden = true;
        if (!module.dependencies || !['http:', 'https:'].includes(entrypoint.protocol)) {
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
