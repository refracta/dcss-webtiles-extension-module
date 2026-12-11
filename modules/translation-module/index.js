import DataManager from "./data-manager.js";
import Translator from "./translator.js";

const privateServerMessages = new Set([
    'login_cookie', 'admin_log', 'admin_pw_reset_done', 'start_change_email', 'change_email_done', 'rcfile_contents'
]);

export default class TranslationModule {
    static name = 'TranslationModule';
    static version = '0.1';
    static author = 'refracta';
    static dependencies = ['IOHook', 'RCManager', 'SiteInformation'];
    static description = '(Beta) This module provides i18n feature.';

    sendMessage(text) {
        const {IOHook} = DWEM.Modules;
        IOHook.handle_message({
            msg: 'msgs', messages: [{text}]
        });
    }

    escapeHTML(str) {
        return str.replace(/[&<>"']/g, function (match) {
            const escapeMap = {
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;'
            };
            return escapeMap[match];
        });
    }


    loadTranslationFont(language) {
        document.querySelector('#translation_font')?.remove();

        const HEAD = document.head || document.getElementsByTagName('head')[0];
        let fontFamily;

        switch (language) {
            case 'ko':
                window.WebFontConfig = {
                    custom: {
                        families: ['Nanum Gothic Coding'],
                        urls: ['https://fonts.googleapis.com/earlyaccess/nanumgothiccoding.css']
                    }
                };
                fontFamily = '"Nanum Gothic Coding", monospace';
                const wf = document.createElement('script');
                wf.src = (location.protocol === 'https:' ? 'https' : 'http') +
                    '://ajax.googleapis.com/ajax/libs/webfont/1.4.10/webfont.js';
                wf.type = 'text/javascript';
                wf.async = true;
                HEAD.insertBefore(wf, HEAD.firstChild);
                break;

            case 'ja':
                const preconnect = document.createElement('link');
                preconnect.rel = 'preconnect';
                preconnect.href = 'https://cdn.jsdelivr.net';
                HEAD.appendChild(preconnect);

                const fontFace = document.createElement('style');
                fontFace.setAttribute('data-noto-mono', 'true');
                fontFace.textContent = `
@font-face{
  font-family:"Noto Sans Mono CJK JP";
  font-style:normal;
  font-weight:400;
  font-display:swap;
  src:local("NotoSansMonoCJKjp-Regular"),
      local("Noto Sans Mono CJK JP Regular"),
      url("https://cdn.jsdelivr.net/gh/notofonts/noto-cjk/Sans/Mono/NotoSansMonoCJKjp-Regular.otf") format("opentype");
}
@font-face{
  font-family:"Noto Sans Mono CJK JP";
  font-style:normal;
  font-weight:700;
  font-display:swap;
  src:local("NotoSansMonoCJKjp-Bold"),
      local("Noto Sans Mono CJK JP Bold"),
      url("https://cdn.jsdelivr.net/gh/notofonts/noto-cjk/Sans/Mono/NotoSansMonoCJKjp-Bold.otf") format("opentype");
}
`;
                HEAD.appendChild(fontFace);

                fontFamily = '"Noto Sans Mono CJK JP", "MS Gothic", monospace';
                break;

            default:
                return;
        }

        const fontStyle = document.createElement('style');
        fontStyle.id = 'translation_font';
        fontStyle.appendChild(
            document.createTextNode(`* { font-family: ${fontFamily}; }`)
        );
        fontStyle.appendChild(
            document.createTextNode(`#stats .bar > *, #stats .bar { height: 1.2em !important; }`)
        );
        HEAD.appendChild(fontStyle);
    }

    unloadTranslationFont() {
        document.querySelector('#translation_font')?.remove?.();
    }


    #getTranslationConfig(rcfile) {
        const {RCManager} = DWEM.Modules;
        const language = RCManager.getRCOption(rcfile, 'language', 'string');
        const translationLanguage = RCManager.getRCOption(rcfile, 'translation_language', 'string');
        const translationFile = RCManager.getRCOption(rcfile, 'translation_file', 'string', 'https://translation.nemelex.cards/build/latest.json');
        const useTranslationFont = RCManager.getRCOption(rcfile, 'use_translation_font', 'boolean', true);
        const translationDebug = RCManager.getRCOption(rcfile, 'translation_debug', 'boolean', false);

        return {
            language, translationLanguage, useTranslationFont, translationFile, translationDebug
        };
    }

    onLoad() {
        const {IOHook, RCManager} = DWEM.Modules;
        const {SourceMapperRegistry: SMR} = DWEM;
        this.DataManager = DataManager;

        // Adjacent table rows share the stat width, including drained values such as "8 (18)".
        const koreanStatsStyle = document.createElement('style');
        koreanStatsStyle.textContent = `
            #ui-stack :is(.describe-spell, .describe-item) > .body { word-break: keep-all; overflow-wrap: anywhere; }
            #stats_rightcolumn > div:has(> #stats_doom_ui, > #stats_contam_ui) {
                display: table-row;
                > span { display: table-cell; }
                > :is(#stats_str, #stats_int) { padding-inline: 1ch 2ch; }
                > span > .stats_caption { margin-left: 0 !important; }
            }
        `;

        function playerUIInjector() {
            const original_update_stats_pane = update_stats_pane;

            update_stats_pane = function () {
                original_update_stats_pane();
                const {TranslationModule} = DWEM.Modules;
                const language = TranslationModule.config.translationLanguage;
                if (language) {
                    const translate = (text, category) => TranslationModule.escapeHTML(TranslationModule.translator.translate(text, language, category).translation);
                    if (language === 'ja') {
                        $('#stats_titleline').text(player.title.replace(',', '').trim() + '『' + player.name + '』');
                    }

                    const wizard_TR = translate("*WIZARD*", 'interface@stats.mode');
                    const explore_TR = translate("*EXPLORE*", 'interface@stats.mode');
                    $("#stats_wizmode").text(player.wizard ? wizard_TR : player.explore ? explore_TR : "");
                    if (player.god != "") {
                        const species_god_TR = translate(player.species + " of " + player.god, 'interface@stats.species_god');
                        $("#stats_species_god").text(species_god_TR);
                    }
                    const gozag_TR = translate("Gozag", 'interface@stats.gozag');
                    if (player.god === gozag_TR) {
                        $("#stats_gozag_gold_label").text(" " + translate("Gold: ", 'interface@stats.text'));
                        $("#stats_gozag_gold_label").css("padding-left", "0.5em");
                        $("#stats_gozag_gold").text(player.gold);
                        $("#stats_piety").text("");
                    }

                    const hp_TR = translate("HP:", 'ui-panel@stats');
                    const health_TR = translate("Health:", 'ui-panel@stats');
                    $("#stats_hpline > .stats_caption").text(
                        (player.real_hp_max != player.hp_max) ? hp_TR : health_TR);

                    $("#stats_mpline > .stats_caption").text(translate("Magic:", 'interface@stats.text'))
                    $("#stats_leftcolumn span:contains('AC:')").text(translate("AC:", 'interface@stats.text'))
                    $("#stats_leftcolumn span:contains('EV:')").text(translate("EV:", 'interface@stats.text'))
                    $("#stats_leftcolumn span:contains('SH:')").text(translate("SH:", 'interface@stats.text'))
                    $("#stats_leftcolumn span:contains('XL:')").text(translate("XL:", 'interface@stats.text'))
                    $("#stats_leftcolumn span:contains('Next:')").text(translate("Next:", 'interface@stats.text'))
                    $("#stats_leftcolumn span:contains('Noise:')").text(translate("Noise:", 'interface@stats.text'))
                    $("#stats_rightcolumn span:contains('Str:')").text(translate("Str:", 'interface@stats.text'))
                    $("#stats_rightcolumn span:contains('Int:')").text(translate("Int:", 'interface@stats.text'))
                    $("#stats_rightcolumn span:contains('Dex:')").text(translate("Dex:", 'interface@stats.text'))
                    $("#stats_rightcolumn span:contains('Place:')").text(translate("Place:", 'interface@stats.text'))
                    $("#stats_rightcolumn span:contains('Time:')").text(translate("Time:", 'interface@stats.text'))
                    $("#stats_time_caption:contains('Turn:')").text(translate("Turn:", 'interface@stats.text'));
                    $("#stats_rightcolumn span:contains('Gold:')").text(translate("Gold:", 'interface@stats.text'))
                    $("#stats_rightcolumn span.stats_caption:contains('Doom:')").text(translate("Doom:", 'interface@stats.text'))
                    $("#stats_contam_ui > .stats_caption").text(translate("Contam:", 'interface@stats.text'));
                }
            }
        }

        const playerUIMapper = SMR.getSourceMapper('BeforeReturnInjection', `!${playerUIInjector.toString()}()`);
        SMR.add('./player', playerUIMapper);

        // WTrec can load the archived client after RequireJS hooks have run.
        // Apply the same dictionary to labels that the client renders itself.
        let labelFrame = 0;
        let statsElement;
        let statsObserver;
        let tooltipObserver;
        let tooltipElement;
        const translateLabel = (source, category) => {
            const result = this.translator.translate(source, this.config.translationLanguage, category);
            return result.status === 'translated' ? result.translation : source;
        };
        const translateTooltip = () => {
            if (!tooltipElement) return;
            const walker = document.createTreeWalker(tooltipElement, NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) {
                const node = walker.currentNode;
                const value = translateLabel(node.data, 'interface@mouse.text');
                if (node.data !== value) node.data = value;
            }
        };
        const alignedTables = new WeakSet();
        const alignMonsterTables = popup => {
            for (const table of popup.querySelectorAll('.body pre')) {
                if (alignedTables.has(table)) continue;
                alignedTables.add(table);
                if (table.firstElementChild?.matches('span') && /^체력:/.test(table.textContent)) {
                    for (const cell of table.querySelectorAll(':scope > span')) {
                        cell.style.display = 'inline-block';
                        cell.style.width = '16ch';
                    }
                    continue;
                }
                if (!/^공격 {2,}최대 피해/.test(table.textContent) || table.querySelector(':not(br)')) continue;
                const grid = document.createDocumentFragment();
                let row = 1;
                let columns = 0;
                for (const node of table.childNodes) {
                    if (node.nodeName === 'BR') {
                        row++;
                        continue;
                    }
                    const values = node.textContent.trimEnd().split(/ {2,}/);
                    columns = Math.max(columns, values.length);
                    values.forEach((value, column) => {
                        const cell = document.createElement('span');
                        cell.style.gridArea = row + ' / ' + (column + 1);
                        cell.textContent = value;
                        grid.append(cell);
                    });
                }
                table.replaceChildren(grid);
                table.style.display = 'grid';
                table.style.gridTemplateColumns = 'repeat(' + columns + ', max-content)';
                table.style.columnGap = '2ch';
            }
        };
        const updateClientLabels = () => {
            labelFrame = 0;
            const stats = document.querySelector('#stats');
            if (stats && stats !== statsElement) {
                statsObserver?.disconnect();
                statsElement = stats;
                statsObserver = new MutationObserver(() => queueClientLabels({msg: 'player'}));
                for (const label of stats.querySelectorAll('#stats_hpline > .stats_caption, #stats_time_caption, #stats_wizmode, #stats_species_god')) {
                    statsObserver.observe(label, {childList: true, characterData: true, subtree: true});
                }
            }
            for (const label of stats?.querySelectorAll('.stats_caption, #stats_wizmode, #stats_species_god') || []) {
                const source = label.textContent;
                if (!/[A-Za-z]/.test(source) || label.childElementCount) continue;
                let category = 'interface@stats.text';
                if (label.closest('#stats_hpline')) category = 'ui-panel@stats';
                if (label.id === 'stats_wizmode') category = 'interface@stats.mode';
                if (label.id === 'stats_species_god') category = source.includes(' of ') ? 'interface@stats.species_god' : 'species-names';
                const value = translateLabel(source, category);
                if (value !== source) label.textContent = value;
            }
            const selector = '.footer .paneset .pane, .god-favour td:first-child, .god-powers .power:first-child > div';
            for (const popup of document.querySelectorAll('#ui-stack :is(.describe-god, .describe-monster)')) {
                if (popup.matches('.describe-monster')) alignMonsterTables(popup);
                for (const label of popup.querySelectorAll(selector)) {
                    const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
                    while (walker.nextNode()) {
                        const node = walker.currentNode;
                        const value = node.data.replace(/\(Cost\)|[A-Za-z]+(?:[ \n]+[A-Za-z]+)*/g, source =>
                            translateLabel(source.replace(/\s+/g, ' '), 'interface@popup.text'));
                        if (node.data !== value) node.data = value;
                    }
                }
            }
            const tooltip = document.querySelector('#tooltip');
            if (tooltip && tooltip !== tooltipElement) {
                tooltipObserver?.disconnect();
                tooltipElement = tooltip;
                tooltipObserver = new MutationObserver(translateTooltip);
                tooltipObserver.observe(tooltip, {childList: true, subtree: true});
                translateTooltip();
            }
        };
        const queueClientLabels = data => {
            if (!labelFrame && ['player', 'ui-push', 'ui-state', 'game_client'].includes(data.msg)) {
                labelFrame = requestAnimationFrame(updateClientLabels);
            }
        };

        function mouseControlInjector() {
            const {TranslationModule} = DWEM.Modules;
            const language = TranslationModule.config.translationLanguage;
            if (language) {
                const translate = (text, category) => TranslationModule.escapeHTML(TranslationModule.translator.translate(text, language, category).translation);

                handle_cell_tooltip = function handle_cell_tooltip(ev) {
                    var map_cell = map_knowledge.get(ev.cell.x, ev.cell.y);

                    var text = ""
                    // don't show a tooltip unless there's a monster in the square. It might
                    // be good to expand this (local tiles does), but there are a number
                    // of issues. First, I found the tooltips pretty disruptive in my
                    // testing, most of the time you don't care. Second, there are some
                    // challenges in filling tooltip info outside of a narrow slice of
                    // cases where the info is neatly packaged for webtiles. E.g. a tooltip
                    // that tells you whether you can move to a square is very hard to
                    // construct on the client side (see tilerg-dgn.cc:tile_dungeon_tip for
                    // the logic that would be necessary.)
                    // minimal extensions: tooltips for interesting features, like statues,
                    // doors, stairs, altars.

                    if (!map_cell.mon)
                        return;

                    // `game` force-set in game.js because of circular reference issues
                    if (game.can_target() && map_knowledge.visible(map_cell)) {
                        // XX just looking case has weird behavior
                        text += translate("Left click: select target", 'interface@mouse.text');
                    }
                    // XX a good left click tooltip for click travel is very hard to
                    // construct on the client side...
                    // see tilerg-dgn.cc:tile_dungeon_tip for the logic that would be
                    // necessary.

                    if (game.can_describe()) {
                        // only show right-click desc if there's something else in the
                        // tooltip, it's too disruptive otherwise
                        if (text)
                            text += "<br>"; // XX something better than <br>s
                        text += translate("Right click: describe", 'interface@mouse.text');
                    }

                    if (text)
                        text = "<br><br>" + text;
                    text = map_cell.mon.name + text;
                    show_tooltip(text, ev.pageX + 10, ev.pageY + 10);
                }
            }
        }

        const mouseControlMapper = SMR.getSourceMapper('BeforeReturnInjection', `!${mouseControlInjector.toString()}()`);
        SMR.add('./mouse_control', mouseControlMapper);

        function actionPanelInjector() {
            const {TranslationModule} = DWEM.Modules;
            const language = TranslationModule.config.translationLanguage;
            if (language) {
                const translate = (text, category) => TranslationModule.escapeHTML(TranslationModule.translator.translate(text, language, category).translation);

                show_tooltip = function show_tooltip(x, y, slot) {
                    if (slot >= filtered_inv.length) {
                        hide_tooltip();
                        return;
                    }
                    $tooltip.css({
                        top: y + 10 + "px",
                        left: x + 10 + "px"
                    });
                    if (slot == -2) {
                        $tooltip.html(`<span>${translate("Left click: minimize", 'interface@action_panel.text')}</span><br />`
                            + `<span>${translate("Right click: open settings", 'interface@action_panel.text')}</span>`);
                    } else if (slot == -1 && game.get_input_mode() == enums.mouse_mode.COMMAND)
                        $tooltip.html(`<span>${translate("Left click: show main menu", 'interface@action_panel.text')}</span>`);
                    else {
                        var item = filtered_inv[slot];
                        $tooltip.empty().text(player.index_to_letter(item.slot) + " - ");
                        $tooltip.append(player.inventory_item_desc(item.slot));
                        if (game.get_input_mode() == enums.mouse_mode.COMMAND) {
                            if (item.action_verb)
                                $tooltip.append(`<br /><span>${translate("Left click: " + item.action_verb.toLowerCase(), 'interface@action_panel.text')}`
                                    + "</span>");
                            $tooltip.append(`<br /><span>${translate("Right click: describe", 'interface@action_panel.text')}</span>`);
                        }
                    }
                    $tooltip.show();
                }
            }
        }

        const actionPanelMapper = SMR.getSourceMapper('BeforeReturnInjection', `!${actionPanelInjector.toString()}()`);
        SMR.add('./action_panel', actionPanelMapper);


        // const adder = DataManager.makeAdder(s => typeof s === 'string');
        RCManager.addHandlers('translation-handler', {
            onGameInitialize: async (rcfile) => {
                try {
                    this.config = this.#getTranslationConfig(rcfile);
                    if (this.config.translationLanguage) {
                        if (this.config.useTranslationFont){
                            this.loadTranslationFont(this.config.translationLanguage);
                        }
                        const controller = new AbortController();
                        const timeoutId = setTimeout(() => controller.abort(), 5_000); // 10초 후 abort
                        const {
                            matchers,
                            time,
                            messages
                        } = await fetch(this.config.translationFile, {
                            cache: "no-store",
                            signal: controller.signal
                        }).then((r) => r.json());

                        clearTimeout(timeoutId);

                        this.matchers = matchers;
                        if (this.config.translationDebug) {
                            console.log('[TranslationModule] Config:', this.config);
                            console.log('[TranslationModule] Build time:', new Date(time));
                            console.log('[TranslationModule] Messages:', messages);
                            console.log(`[TranslationModule] Matchers file loaded (${this.matchers.length}):`, this.matchers);
                        }
                        this.translator = new Translator(this.matchers, DataManager.functions, this.config.translationDebug);
                        if (this.config.translationLanguage === 'ko') {
                            document.head.appendChild(koreanStatsStyle);
                        }
                        let plan = DataManager.translationPlan(this.translator.categories, this.config.translationDebug);
                        IOHook.handle_message.before.addHandler('translation-handler', data => {
                            const debug = this.config.translationDebug && typeof data?.msg === 'string' && !privateServerMessages.has(data.msg);
                            if (debug) {
                                console.info('[TranslationModule] data received:', DataManager.clone(data));
                            }
                            DataManager.translatePacket(data, plan, this.translator, this.config.translationLanguage, debug);
                        });
                        IOHook.handle_message.after.removeHandler('translation-client-labels');
                        if (this.config.translationLanguage === 'ko' && this.translator.categories['interface@popup.text']) {
                            IOHook.handle_message.after.addHandler('translation-client-labels', queueClientLabels);
                            queueClientLabels({msg: 'game_client'});
                        }
                        this.sendMessage(`<cyan>[TranslationModule]</cyan> ${matchers.length} matcher data loaded successfully. (${new Date(time).toLocaleString()}) / Thanks to ${messages[0]}`)
                        if (this.config.language && this.config.language !== 'en') {
                            this.sendMessage(`<cyan>[TranslationModule]</cyan> <red>Do not use the "language = ${this.config.language}" option together with the translation_language option, as this may result in incorrect translation.</red>`)
                        }

                        if (this.config.translationDebug) {
                            let stamp = null;
                            const runChangeDetector = async () => {
                                const res = await fetch(this.config.translationFile, {
                                    method: "HEAD",
                                    mode: "cors",
                                    cache: "no-store",
                                });
                                const lm = res.headers.get("last-modified") ?? "";
                                const cl = res.headers.get("content-length") ?? "";
                                const newStamp = `${lm}|${cl}`;
                                if (stamp && newStamp !== stamp) {
                                    const {
                                        matchers,
                                        time,
                                        messages
                                    } = await fetch(this.config.translationFile, {
                                        cache: "no-store",
                                        signal: controller.signal
                                    }).then((r) => r.json());
                                    this.matchers = matchers;
                                    this.translator = new Translator(this.matchers, DataManager.functions, this.config.translationDebug);
                                    plan = DataManager.translationPlan(this.translator.categories, true);
                                    this.sendMessage(`<cyan>[TranslationModule]</cyan> DebugAutoReload: ${matchers.length} matcher data loaded successfully. (${new Date(time).toLocaleString()})`);
                                    if (this.debugAutoReloadCallback) {
                                        try {
                                            this.debugAutoReloadCallback();
                                        } catch (e) {

                                        }
                                    }
                                }
                                stamp = newStamp;
                            }
                            runChangeDetector();
                            setInterval(runChangeDetector, 1000);
                        }
                    }
                } catch (e) {
                    this.translator = {translate: (text) => ({translation: text})};
                    console.error(e);
                }
            }, onGameEnd: () => {
                cancelAnimationFrame(labelFrame);
                labelFrame = 0;
                tooltipObserver?.disconnect();
                tooltipElement = undefined;
                statsObserver?.disconnect();
                statsElement = undefined;
                IOHook.handle_message.after.removeHandler('translation-client-labels');
                koreanStatsStyle.remove();
                this.unloadTranslationFont();
                IOHook.handle_message.before.removeHandler('translation-handler');
            }
        });
    }

}
