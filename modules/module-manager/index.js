const style = `
    dialog {
        box-sizing: border-box;
        width: min(650px, calc(100vw - 28px));
        max-height: min(760px, calc(100vh - 32px));
        padding: 0;
        border: 1px solid #97754b;
        background: #161513;
        color: #f1ece4;
        color-scheme: dark;
        font: 15px/1.4 system-ui, sans-serif;
        box-shadow: 0 14px 56px #0009;
    }
    dialog[open] { display: flex; flex-direction: column; }
    dialog::backdrop { background: #000a; }
    header, footer { padding: 16px 20px; }
    header { border-bottom: 1px solid #423d35; }
    h2 { margin: 0; font-size: 20px; }
    header a { float: right; }
    a { color: #e3bf86; }
    p { margin: 6px 0 0; color: #c2bbae; }
    .module-list { overflow-y: auto; }
    .row {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto;
        align-items: start;
        gap: 10px;
        padding: 11px 20px;
        border-bottom: 1px solid #36332d;
    }
    input { width: 17px; height: 17px; margin: 2px 0; accent-color: #d3a95d; }
    summary { cursor: pointer; font-weight: 600; overflow-wrap: anywhere; }
    .version, .status { font-size: 13px; color: #bdb5a7; }
    .version { font-weight: normal; }
    .status { text-align: right; max-width: 20ch; }
    [data-pending] .status { color: #f2c783; }
    details a { display: inline-block; margin-top: 6px; overflow-wrap: anywhere; }
    footer { display: flex; align-items: center; gap: 8px; }
    .changes { margin-right: auto; font-size: 13px; color: #e3bf86; }
    button { font: inherit; padding: 5px 12px; cursor: pointer; }
    button:disabled { opacity: .5; cursor: default; }
    :focus-visible { outline: 2px solid #e3bf86; outline-offset: 2px; }
    @media (max-width: 480px) {
        header, footer, .row { padding-left: 12px; padding-right: 12px; }
        .row { grid-template-columns: auto minmax(0, 1fr); row-gap: 4px; }
        .status { grid-column: 2; max-width: none; text-align: left; }
    }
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
                    <a class="project-link" href="https://github.com/refracta/dcss-webtiles-extension-module" target="_blank" rel="noopener"></a>
                    <h2 id="manager-title">Module Manager</h2>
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
                <details><summary><span class="name"></span> <span class="version"></span></summary>
                    <p class="description"></p><p class="dependencies"></p><a class="entrypoint"></a>
                </details>
                <span class="status"></span>`;
            row.querySelector('.name').textContent = module.name;
            row.querySelector('.version').textContent = `v${module.version}`;
            row.querySelector('.description').textContent = module.description ?? '';
            row.querySelector('.dependencies').textContent = module.dependencies.length
                ? `Requires ${module.dependencies.join(', ')}` : '';
            const link = row.querySelector('.entrypoint');
            link.href = new URL(module.path, DWEM.Entrypoint).href;
            link.textContent = link.href;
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
            let status = next ? 'Enabled' : 'Disabled';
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
