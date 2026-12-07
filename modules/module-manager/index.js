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
    header { margin-bottom: 8px; }
    h2 { margin: 0; font-size: 18px; }
    a { color: inherit; }
    .project-link { text-decoration: none; }
    .project-link:hover { text-decoration: underline; }
    header p { margin: 4px 0 0; color: #ccc; }
    .module-list { overflow-y: auto; }
    .row {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        align-items: start;
        gap: 8px;
        padding: 10px;
        margin: 5px 0;
        background: #333;
        overflow-wrap: anywhere;
    }
    input { margin: .2em 0 0; accent-color: #7d623c; }
    summary { cursor: pointer; }
    .status { color: #ccc; font-size: .875em; }
    .status:not(:empty) { margin-left: 1em; }
    [data-pending] .status, .changes { color: #ffdf87; }
    .dependencies:empty, .description:empty { display: none; }
    footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px; padding-top: 10px; }
    .changes:not(:empty) { flex-basis: 100%; text-align: center; }
    .changes:empty { display: none; }
    button {
        padding: 6px 16px;
        border: 1px solid #7d623c;
        background: #7d623c;
        color: #fff;
        font: inherit;
        cursor: pointer;
    }
    button:hover:enabled { border-color: #fff; }
    button:disabled { background: #292624; color: #aaa; border-color: #514638; cursor: default; }
    :focus-visible { outline: 1px solid #ffdf87; outline-offset: 1px; }
`;

export default class ModuleManager {
    static name = 'ModuleManager';
    static version = '1.0';
    static dependencies = [];
    static description = 'Manage which DWEM modules start when Webtiles loads.';

    onLoad() {
        this.content = document.createElement('div');
        this.content.setAttribute('data-html2canvas-ignore', 'true');
        this.shadow = this.content.attachShadow({mode: 'open'});
        this.shadow.innerHTML = `
            <style>${style}</style>
            <dialog aria-labelledby="manager-title">
                <header>
                    <h2 id="manager-title"><a class="project-link" href="https://github.com/refracta/dcss-webtiles-extension-module" target="_blank" rel="noopener"></a> · Module Manager</h2>
                    <p>Changes are saved automatically and take effect on reload.</p>
                </header>
                <div class="module-list"></div>
                <footer>
                    <span class="changes" role="status"></span>
                    <button class="close-button" type="button">Close</button>
                    <button class="reload-button" type="button">Reload now</button>
                </footer>
            </dialog>`;
        document.body.append(this.content);
        this.container = this.shadow.querySelector('dialog');
        this.shadow.querySelector('.project-link').textContent = `DWEM v${DWEM.Config.Version}`;
        this.shadow.querySelector('.close-button').onclick = () => this.toggle(false);
        this.shadow.querySelector('.reload-button').onclick = () => location.reload();
        this.container.addEventListener('click', event => {
            if (event.target === this.container) {
                const rect = this.container.getBoundingClientRect();
                if (event.clientX < rect.left || event.clientX > rect.right ||
                    event.clientY < rect.top || event.clientY > rect.bottom) {
                    this.toggle(false);
                }
            }
        });
        document.addEventListener('keydown', event => {
            if (event.ctrlKey && event.key === 'F12') {
                event.preventDefault();
                this.toggle();
            }
        });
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
        for (const module of DWEM.ModuleClasses) {
            const row = document.createElement('div');
            row.className = 'row';
            row.innerHTML = `
                <input type="checkbox">
                <details open>
                    <summary><strong class="name"></strong><span class="status"></span></summary>
                    <div class="dependencies"></div>
                    <div class="description"></div>
                    <div>Entrypoint: <a class="entrypoint"></a></div>
                </details>`;
            row.querySelector('.name').textContent = module.identifier;
            row.querySelector('.description').textContent = module.description ? `Description: ${module.description}` : '';
            row.querySelector('.dependencies').textContent = module.dependencies.length
                ? `Dependencies: ${module.dependencies.join(', ')}` : '';
            const link = row.querySelector('.entrypoint');
            link.href = new URL(module.path, DWEM.Entrypoint).href;
            link.textContent = module.path;
            link.title = link.href;
            if (module.onMMMClicked && DWEM.Modules[module.name]) {
                row.querySelector('summary').onclick = () => module.onMMMClicked();
            }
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
                this.updateStatus();
            };
            list.append(row);
            this.rows.set(module, row);
        }
        this.updateStatus();
    }

    updateStatus() {
        const disabled = new Set(DWEM.Config.DisabledModules);
        const active = new Set(DWEM.getActiveModuleClasses(disabled));
        const available = new Set([...active].flatMap(module => [module.name, module.identifier]));
        let changes = 0;
        for (const [module, row] of this.rows) {
            const loaded = Object.hasOwn(DWEM.Modules, module.name);
            const enabled = !disabled.has(module.path) || module.name === ModuleManager.name;
            const next = active.has(module);
            const pending = loaded !== next;
            row.querySelector('input').checked = enabled;
            row.toggleAttribute('data-pending', pending);
            let status = next ? '' : 'Disabled';
            if (pending) {
                changes++;
                status = next ? 'On after reload' : 'Off after reload';
            }
            if (enabled && !next) {
                const missing = module.dependencies.filter(dep => !available.has(dep));
                status += ` · Needs ${missing.join(', ')}`;
            }
            row.querySelector('.status').textContent = module.name === ModuleManager.name ? 'Always on' : status;
        }
        this.shadow.querySelector('.reload-button').disabled = changes === 0;
        this.shadow.querySelector('.changes').textContent = changes
            ? `${changes} module${changes === 1 ? '' : 's'} will change on reload.` : '';
    }
}
