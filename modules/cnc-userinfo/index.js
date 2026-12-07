class UserDropdown extends HTMLDivElement {
    constructor() {
        super();
        this.attachShadow({mode: 'open'});

        this.style.position = 'fixed';
        this.style.zIndex = '99999';
        this.style.top = '0';
        this.style.left = '0';

        const container = document.createElement('div');
        container.classList.add('dropdown-container');

        container.addEventListener('click', (event) => {
            event.stopPropagation();
            let target = event.target;
            if (target.tagName === 'A') {
                dropdownContent.style.display = 'none';
                return;
            }
            while (target !== container) {
                if (target.firstElementChild && target.firstElementChild.tagName === 'A') {
                    event.preventDefault();
                    target.firstElementChild.click();
                    break;
                }
                target = target.parentElement;
            }
        });

        const dropdownContent = document.createElement('div');
        dropdownContent.classList.add('dropdown-content');
        container.appendChild(dropdownContent);

        this.shadowRoot.append(container);

        const style = document.createElement('style');
        style.textContent = `
            .dropdown-container {
                position: absolute;
                display: inline-block;
                z-index: 9999;
            }
            .dropdown-content {
                display: none;
                background-color: rgba(0, 0, 0, 0.85);
                color: #A2A2A2;
                border: 1px solid #626262;
                min-width: 200px;
                max-height: calc(100vh - 16px);
                overflow-y: auto;
                text-align: center;
            }
            .dropdown-content > div {
                color: #A2A2A2;
                border-bottom: 1px solid #626262;
                padding: 4px 8px;
                cursor: pointer;
                font-size: 0.88em;
                white-space: nowrap;
            }
            .dropdown-content > div > a {
                text-decoration: none;
                color: #a2a2a2;
            }
            .dropdown-content > div:last-child {
                border-bottom: none;
            }
            .dropdown-content > div:hover {
                background-color: #292829;
            }
        `;
        this.shadowRoot.append(style);

        container.addEventListener('click', (event) => {
            event.stopPropagation();
        });

        document.addEventListener('click', (event) => {
            if (!this.contains(event.target)) {
                dropdownContent.style.display = 'none';
            }
        });

        this.container = container;
        this.dropdownContent = dropdownContent;
    }

    open(username, x, y) {
        this.style.visibility = 'hidden';
        this.dropdownContent.style.display = 'block';
        const normalizedUsername = DWEM.Modules.CNCUserinfo.normalizeUsername(username);
        const isAdmin = String(username || '').includes(' (admin)');
        const realUsername = normalizedUsername;
        const lowerUsername = realUsername.toLowerCase();
        const profileUrl = `https://profiles.nemelex.cards/${encodeURIComponent(realUsername)}`;
        const profile = DWEM.Modules.CNCUserinfo.getProfile(realUsername);
        const currentBanner = profile?.currentBanner;
        const titleDiv = currentBanner
            ? DWEM.Modules.CNCUserinfo.createBannerTitleDiv(currentBanner)
            : '';

        this.dropdownContent.innerHTML = `
            <div data-cnc-watch-row="true" style="font-weight: bold"><a data-cnc-user-profile-link="true" href="${DWEM.Modules.CNCUserinfo.escapeHtml(profileUrl)}" target="_blank" rel="noopener noreferrer">${DWEM.Modules.CNCUserinfo.applyStyledUsername(realUsername)}${isAdmin ? ' (ADMIN)' : ''}</a></div>
            ${titleDiv}
            <div><a href="https://crawl.akrasiac.org/scoring/players/${lowerUsername}.html" target="_blank">CAO Scoreboard</a></div>
            <div><a href="https://crawl.akrasiac.org/scoring03/players/${realUsername}.html" target="_blank"">CAO Scoreboard (Old)</a></div>
            <div><a href="https://crawl.montres.org.uk/players/${lowerUsername}.html" target="_blank">Stoat Soup Scoreboard</a></div>
            <div><a href="https://gooncrawl.montres.org.uk/players/${lowerUsername}.html" target="_blank">GoonCrawl Scoreboard</a></div>
            <div><a href="https://bcadrencrawl.montres.org.uk/players/${lowerUsername}.html" target="_blank">BcadrenCrawl Scoreboard</a></div>
            <div><a href="https://bcrawl.montres.org.uk/players/${lowerUsername}.html" target="_blank">B-Crawl Scoreboard</a></div>
            <div><a onclick="DWEM.Modules.CNCUserinfo.openTournamentPage('${lowerUsername}');" target="_blank">Latest Tournament</a></div>
            <div><a href="https://dcss-stats.vercel.app/players/${realUsername}" target="_blank"">DCSS Stats</a></div>
            <div><a href="https://archive.nemelex.cards/morgue/${realUsername}?C=M&O=D" target="_blank"">CNC - morgues</a></div>
            <div><a href="https://archive.nemelex.cards/ttyrec/${realUsername}?C=M&O=D" target="_blank"">CNC - ttyrecs</a></div>
            <div><a href="https://archive.nemelex.cards/rcfiles/?user=${realUsername}" target="_blank"">CNC - rcfiles</a></div>
        `;
        const watchRow = this.dropdownContent.querySelector('[data-cnc-watch-row]');
        watchRow?.addEventListener('contextmenu', (event) => {
            this.dropdownContent.style.display = 'none';
            DWEM.Modules.CNCUserinfo.openWatch(realUsername, event);
        });
        const rect = this.dropdownContent.getBoundingClientRect();
        this.position(x, y, rect);
        this.style.visibility = '';
        this.username = realUsername;
        this.x = x;
        this.y = y;
    }

    refresh(username) {
        if (this.dropdownContent.style.display !== 'block' || !this.username || this.username.toLowerCase() !== username.toLowerCase()) {
            return;
        }
        this.open(this.username, this.x, this.y);
    }

    position(x, y, rect = this.dropdownContent.getBoundingClientRect()) {
        const margin = 8;
        const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
        const viewportHeight = document.documentElement.clientHeight || window.innerHeight;
        const width = rect.width || 200;
        const height = rect.height || 0;
        const maxLeft = Math.max(margin, viewportWidth - width - margin);
        const maxTop = Math.max(margin, viewportHeight - height - margin);
        let left = Number.isFinite(x) ? x : margin;
        let top = Number.isFinite(y) ? y - height : margin;

        if (left + width + margin > viewportWidth) {
            left -= width;
        }
        if (top < margin) {
            top = Number.isFinite(y) ? y : margin;
        }

        this.style.left = `${Math.round(Math.max(margin, Math.min(left, maxLeft)))}px`;
        this.style.top = `${Math.round(Math.max(margin, Math.min(top, maxTop)))}px`;
    }
}

customElements.define('user-dropdown', UserDropdown, {extends: 'div'});
export default class CNCUserinfo {
    static name = 'CNCUserinfo';
    static version = '0.1';
    static author = 'refracta';
    static dependencies = ['IOHook'];
    static description = '(Beta) This module provides advanced CNC user information.';

    // PROJECT_A: Nemelex colors from CNCBanner, sorted
    static NEMELEX_COLORS = ['#008cc0', '#009800', '#8000ff', '#cad700', '#ff4000'];
    static PROFILE_API_BASE = 'https://profiles.nemelex.cards';
    static PROFILE_ACTIVE_FETCH_MS = 250;
    static PROFILE_IDLE_FETCH_MS = 30000;

    open(username, event) {
        const cleanUsername = this.normalizeUsername(username);
        if (!cleanUsername) return;

        const x = Number.isFinite(event?.clientX) ? event.clientX : (Number.isFinite(event?.pageX) ? event.pageX - window.scrollX : 0);
        const y = Number.isFinite(event?.clientY) ? event.clientY : (Number.isFinite(event?.pageY) ? event.pageY - window.scrollY : 0);
        this.trackProfileUsername(cleanUsername);
        this.userDropdown.open(cleanUsername, x, y);
        event?.preventDefault?.();
        event?.stopPropagation?.();
    }

    openFromElement(element, event) {
        const username = this.getUsernameFromElement(element || event?.currentTarget || event?.target);
        this.open(username, event);
    }

    openWatch(username, event) {
        const cleanUsername = this.normalizeUsername(username);
        if (!cleanUsername) return;

        const watchUrl = new URL(window.location.href);
        watchUrl.hash = `watch-${cleanUsername}`;
        window.open(watchUrl.toString(), '_blank', 'noopener');
        event?.preventDefault?.();
        event?.stopPropagation?.();
    }

    bindLobbyUserContextMenu() {
        if (this.lobbyUserContextMenuBound) {
            return;
        }
        this.lobbyUserContextMenuBound = true;

        document.addEventListener('contextmenu', (event) => {
            const target = event.target?.nodeType === 1 ? event.target : event.target?.parentElement;
            const anchor = target?.closest?.('#player_list .username a');
            if (!anchor) {
                return;
            }

            const username = this.getUsernameFromElement(anchor);
            if (!username) {
                return;
            }

            this.open(username, event);
            event.stopImmediatePropagation?.();
        }, {capture: true, passive: false});
    }

    getUsernameFromElement(element) {
        if (!element) return '';

        const profileElement = element.querySelector?.('[data-cnc-profile-username]') ||
            element.closest?.('[data-cnc-profile-username]');
        return this.normalizeUsername(
            element.getAttribute?.('data-cnc-username') ||
            profileElement?.getAttribute('data-cnc-profile-username') ||
            element.textContent
        );
    }

    async openTournamentPage(username) {
        try {
            localStorage.LATE_TOURNAMENT_VERSION = (await fetch('https://api.github.com/repos/crawl/dcss_tourney/branches?per_page=100').then(r => r.json())).filter(e => e.name.includes('-tourney')).pop().name.replace('-tourney', '');
        } catch (e) {
        }
        const tournamentUsername = this.normalizeUsername(username).toLocaleLowerCase('en-US');
        window.open(`https://crawl.develz.org/tournament/${localStorage.LATE_TOURNAMENT_VERSION}/players/${tournamentUsername}.html`, '_blank');
    }

    patchUpdateSpectators(data) {
        if (data.msg === 'update_spectators') {
            const container = document.createElement('div');
            container.innerHTML = data.names;
            const anchors = container.querySelectorAll('a');
            for (const anchor of anchors) {
                const username = this.getUsernameFromElement(anchor);
                anchor.href = 'javascript:void(0);';
                anchor.setAttribute('data-cnc-username', username);
                anchor.setAttribute('onclick', 'DWEM.Modules.CNCUserinfo.openFromElement(this, event);');
                anchor.setAttribute('oncontextmenu', 'DWEM.Modules.CNCUserinfo.openFromElement(this, event);');
                anchor.textContent = username;
                anchor.removeAttribute('target');
                anchor.innerHTML = this.applyStyledUsername(username);
            }
            data.names = container.innerHTML;
        }
    }

    /**
     * Creates a span element with Nemelex color animation
     * @param {string} text - Text to colorize
     * @param {string[]} colorArray - Array of colors to use
     * @param {number} split - Length of each color segment (1 = each character gets different color)
     * @param {number} time - Animation interval in seconds (negative for left roll, positive for right roll)
     * @returns {string} HTML string with colored spans
     */
    createNemelexSpan(text, colorArray, split, time) {
        if (!text || !colorArray || colorArray.length === 0 || split <= 0) {
            return text;
        }

        const N = colorArray.length;
        const currentTime = Date.now();
        const intervalMs = Math.abs(time) * 1000;
        const offset = intervalMs > 0 ? Math.floor(currentTime / intervalMs) % N : 0;

        // Determine roll direction
        const rollOffset = time < 0 ? offset : (N - offset) % N;

        // Create rotated color array
        const rotatedColors = [];
        for (let i = 0; i < N; i++) {
            rotatedColors.push(colorArray[(i + rollOffset) % N]);
        }

        // Split text into segments of 'split' length
        const parts = [];
        for (let i = 0; i < text.length; i += split) {
            parts.push(text.substring(i, Math.min(i + split, text.length)));
        }

        // Apply colors to parts
        const coloredParts = parts.map((part, index) => {
            const color = rotatedColors[index % rotatedColors.length];
            return `<span style="color: ${color}">${this.escapeHtml(part)}</span>`;
        });

        return coloredParts.join('');
    }

    applyStyledUsername(username) {
        if (!username) return '';

        const cleanUsername = this.normalizeUsername(username);
        const profile = this.getProfile(cleanUsername);
        const key = this.getProfileKey(cleanUsername);
        this.trackProfileUsername(cleanUsername);

        const styledUsername = this.renderUsernameStyle(cleanUsername, profile?.currentBanner?.usernameStyle);
        return `<span data-cnc-profile-username="${this.escapeHtml(cleanUsername)}" data-cnc-profile-key="${this.escapeHtml(key)}" style="white-space: nowrap;">${styledUsername}</span>`;
    }

    renderUsernameStyle(username, usernameStyle) {
        if (!usernameStyle) {
            return this.escapeHtml(username);
        }

        if (usernameStyle.id === 'nemelex') {
            const data = usernameStyle.data || {};
            return this.createNemelexSpan(
                username,
                this.getNemelexColors(data.colors),
                data.split || 1,
                data.time || 60
            );
        }

        if (usernameStyle.id === 'image-prefix') {
            const data = usernameStyle.data || {};
            return `${this.createUsernameImagePrefixSpan(data.iconUrl, {pixelated: data.pixelated})}${this.escapeHtml(username)}`;
        }

        if (usernameStyle.id === 'donor') {
            return `<span style="${this.styleObjectToString(this.getDonorStyle(usernameStyle.data?.donation))}">${this.escapeHtml(username)}</span>`;
        }

        if (usernameStyle.id === 'donor-recent') {
            return `${this.createUsernameImagePrefixSpan(usernameStyle.data?.iconUrl)}${this.escapeHtml(username)}`;
        }

        if (usernameStyle.id === 'translator') {
            return `<span style="${this.styleObjectToString(this.getTranslatorStyle(usernameStyle.data?.intensity))}">${this.escapeHtml(username)}</span>`;
        }

        if (usernameStyle.id === 'bot') {
            return `${this.createUsernamePrefixSpan(usernameStyle.data?.prefix || '🤖')}${this.escapeHtml(username)}`;
        }

        if (usernameStyle.id === 'status-help') {
            return `${this.createStatusHelpBadgeSpan(usernameStyle.data?.label)}${this.escapeHtml(username)}`;
        }

        if (usernameStyle.id === 'ranking') {
            return `${this.createUsernamePrefixSpan(usernameStyle.data?.badge || this.getRankingBadge(usernameStyle.data?.rank))}${this.escapeHtml(username)}`;
        }

        if (usernameStyle.id === 'fastest-win') {
            return `${this.createUsernamePrefixSpan(usernameStyle.data?.badge || this.getFastestWinBadge(usernameStyle.data?.rank))}${this.escapeHtml(username)}`;
        }

        if (usernameStyle.id === 'dcss-contributor') {
            return `${this.createUsernamePrefixSpan(usernameStyle.data?.badge || '🛠️')}${this.escapeHtml(username)}`;
        }

        if (usernameStyle.id === 'osp-contributor') {
            return this.createOspContributorSpan(username);
        }

        if (usernameStyle.id === 'win-streak') {
            return `${this.createWinStreakBadgeSpan(usernameStyle.data?.streak)}${this.escapeHtml(username)}`;
        }

        if (usernameStyle.id === 'current-win-streak') {
            return `${this.createCurrentWinStreakBadgeSpan(usernameStyle.data?.streak)}${this.escapeHtml(username)}`;
        }

        if (usernameStyle.id === 'latest-tournament') {
            return `${this.createUsernamePrefixSpan(usernameStyle.data?.badge || '🏁')}${this.escapeHtml(username)}`;
        }

        return this.escapeHtml(username);
    }

    createUsernamePrefixSpan(prefix) {
        return `<span style="display: inline-block; text-decoration: none;">${this.escapeHtml(prefix)}</span>`;
    }

    createStatusHelpBadgeSpan(label) {
        const text = String(label || 'HELP').trim() || 'HELP';
        return `<span style="display: inline-block; margin-right: 0.28em; padding: 0.08em 0.3em; border: 1px solid #ff646b; border-radius: 1px; background: #c91f2c; color: #fff; font-size: 0.72em; font-weight: 800; line-height: 1.15; vertical-align: 0.1em; text-decoration: none;">${this.escapeHtml(text)}</span>`;
    }

    createUsernameImagePrefixSpan(url, {pixelated = false} = {}) {
        const safeUrl = String(url || '').trim();
        if (!/^https:\/\//i.test(safeUrl)) return '';

        const imageRendering = pixelated ? ' image-rendering: pixelated;' : '';
        const borderRadius = pixelated ? '0' : '3px';
        return `<span style="display: inline-flex; align-items: center; width: 1.16em; height: 1.16em; margin-right: 0.16em; vertical-align: -0.18em; text-decoration: none;"><img src="${this.escapeHtml(safeUrl)}" alt="" style="display: block; width: 100%; height: 100%; object-fit: contain; border-radius: ${borderRadius};${imageRendering}"></span>`;
    }

    createBannerTitleDiv(banner) {
        const title = this.escapeHtml(banner.title);
        const url = this.escapeHtml(banner.url);
        const isCompactStatBanner = banner.id === 'ranking' || banner.id === 'fastest-win';
        const fontSize = isCompactStatBanner ? '0.82em' : '0.9em';
        const lineHeight = isCompactStatBanner ? '1.15' : 'normal';
        const titleStyle = isCompactStatBanner ? ' style="white-space: nowrap;"' : ' style="white-space: pre-line;"';
        const detail = this.getBannerDetailLines(banner.detail)
            .map((line, index) => {
                const color = isCompactStatBanner && index === 0 ? 'inherit' : '#d6c895';
                return `<span style="display: block; color: ${color}; white-space: nowrap;">${this.escapeHtml(line)}</span>`;
            })
            .join('');

        if (banner.id === 'goonkemon-hunter' && banner.url) {
            return `<div style="font-style: italic; font-size: ${fontSize}; line-height: ${lineHeight}; margin-top: -4px; margin-bottom: 4px;"><a href="${url}" target="_blank" rel="noopener noreferrer" style="display: block; text-decoration: none; white-space: pre-line;">${title}${detail}</a></div>`;
        }

        const titleElement = banner.url
            ? `<a href="${url}" target="_blank" rel="noopener noreferrer"${titleStyle}>${title}</a>`
            : `<span${titleStyle}>${title}</span>`;
        return `<div style="font-style: italic; font-size: ${fontSize}; line-height: ${lineHeight}; margin-top: -4px; margin-bottom: 4px;">${titleElement}${detail}</div>`;
    }

    getBannerDetailLines(detail) {
        if (!detail?.value) return [];

        const lines = [
            `${detail.label ? `${detail.label}: ` : ''}${detail.value}`
        ];
        if (detail.subvalue) {
            lines.push(String(detail.subvalue));
        }
        if (Array.isArray(detail.lines)) {
            lines.push(...detail.lines.map((line) => String(line)));
        }
        return lines;
    }

    getRankingBadge(rank) {
        const safeRank = Math.max(1, Math.floor(Number(rank) || 1));
        if (safeRank === 1) return '👑';
        if (safeRank <= 3) return '🏆';
        if (safeRank <= 10) return '🥇';
        if (safeRank <= 25) return '💎';
        if (safeRank <= 50) return '🌟';
        if (safeRank <= 100) return '⭐';
        return '';
    }

    getFastestWinBadge(rank) {
        const safeRank = Math.max(1, Math.floor(Number(rank) || 1));
        if (safeRank === 1) return '⚡';
        if (safeRank <= 3) return '🚀';
        if (safeRank <= 5) return '🏎️';
        if (safeRank <= 10) return '💨';
        return '';
    }

    createWinStreakBadgeSpan(streak) {
        const safeStreak = Math.max(1, Math.floor(Number(streak) || 1));
        return `<span aria-label="${safeStreak} win streak" title="${safeStreak} win streak" style="${this.styleObjectToString(this.getWinStreakBadgeStyle(safeStreak))}">${safeStreak.toLocaleString('en-US')}</span>`;
    }

    createCurrentWinStreakBadgeSpan(streak) {
        const safeStreak = Math.max(1, Math.floor(Number(streak) || 1));
        return `<span aria-label="${safeStreak} current win streak" title="${safeStreak} current win streak" style="${this.styleObjectToString(this.getCurrentWinStreakBadgeStyle(safeStreak))}">${safeStreak.toLocaleString('en-US')}</span>`;
    }

    getWinStreakBadgeStyle(streak) {
        const t = Math.max(0, Math.min(1, ((Number(streak) || 2) - 2) / 48));
        const heat = Math.pow(t, 0.72);
        const glow = 4 + heat * 14;
        const rim = this.mixColor('#ffbf63', '#fff1a8', heat);
        const top = this.mixColor('#ff9830', '#fff27a', heat);
        const middle = this.mixColor('#e84a1a', '#ff3214', heat);
        const bottom = this.mixColor('#93200d', '#5c0300', heat);
        const text = this.mixColor('#fff0c2', '#ffffff', heat);
        const highlightStop = 16 + heat * 12;
        const fadeStop = 38 - heat * 12;
        const middleStop = 58 - heat * 18;
        return {
            display: 'inline-flex',
            'align-items': 'center',
            'justify-content': 'center',
            'min-width': '1.7em',
            height: '1.25em',
            padding: '0 0.34em',
            'margin-right': '0.18em',
            'border-radius': '999px 999px 760px 760px',
            color: text,
            'font-size': '0.78em',
            'font-weight': '900',
            'line-height': '1',
            'letter-spacing': '0',
            'vertical-align': '0.08em',
            border: `1px solid ${rim}`,
            'background-image': `radial-gradient(circle at 50% 8%, ${top} 0%, #ffd35b ${highlightStop}%, transparent ${fadeStop}%), linear-gradient(180deg, ${top} 0%, ${middle} ${middleStop}%, ${bottom} 100%)`,
            'box-shadow': `0 -1px ${3 + heat * 6}px rgba(255, 235, 106, ${0.34 + heat * 0.56}), 0 0 ${glow}px rgba(255, 57, 18, ${0.28 + heat * 0.6}), inset 0 1px 0 rgba(255, 255, 255, ${0.24 + heat * 0.28})`,
            filter: `saturate(${1 + heat * 0.65}) brightness(${1 + heat * 0.12})`,
            'text-shadow': '0 1px 1px rgba(68, 12, 0, 0.85)'
        };
    }

    getCurrentWinStreakBadgeStyle(streak) {
        const t = Math.max(0, Math.min(1, ((Number(streak) || 2) - 2) / 48));
        const charge = Math.pow(t, 0.7);
        const glow = 4 + charge * 14;
        const rim = this.mixColor('#7fd7ff', '#dff7ff', charge);
        const top = this.mixColor('#71d2ff', '#e4fbff', charge);
        const middle = this.mixColor('#268cff', '#0f6eff', charge);
        const bottom = this.mixColor('#134a9c', '#052464', charge);
        const text = this.mixColor('#e6f8ff', '#ffffff', charge);
        const highlightStop = 16 + charge * 12;
        const fadeStop = 40 - charge * 12;
        const middleStop = 58 - charge * 18;
        return {
            display: 'inline-flex',
            'align-items': 'center',
            'justify-content': 'center',
            'min-width': '1.7em',
            height: '1.25em',
            padding: '0 0.34em',
            'margin-right': '0.18em',
            'border-radius': '999px',
            color: text,
            'font-size': '0.78em',
            'font-weight': '900',
            'line-height': '1',
            'letter-spacing': '0',
            'vertical-align': '0.08em',
            border: `1px solid ${rim}`,
            'background-image': `radial-gradient(circle at 50% 10%, ${top} 0%, #b8efff ${highlightStop}%, transparent ${fadeStop}%), linear-gradient(180deg, ${top} 0%, ${middle} ${middleStop}%, ${bottom} 100%)`,
            'box-shadow': `0 -1px ${3 + charge * 6}px rgba(184, 239, 255, ${0.36 + charge * 0.5}), 0 0 ${glow}px rgba(27, 126, 255, ${0.26 + charge * 0.58}), inset 0 1px 0 rgba(255, 255, 255, ${0.26 + charge * 0.28})`,
            filter: `saturate(${1 + charge * 0.6}) brightness(${1 + charge * 0.12})`,
            'text-shadow': '0 1px 1px rgba(3, 20, 58, 0.85)'
        };
    }

    createOspContributorSpan(username) {
        const chars = Array.from(String(username || ''));
        if (chars.length === 0) return '';

        const lastIndex = chars.length - 1;
        return chars.map((char, index) => {
            const isLast = index === lastIndex;
            const color = isLast ? '#ff3b30' : '#a8ff3e';
            const shadow = isLast
                ? '0 0 4px rgba(255, 59, 48, 0.55)'
                : '0 0 3px rgba(168, 255, 62, 0.45)';
            return `<span style="color: ${color}; font-weight: 800; text-shadow: ${shadow};">${this.escapeHtml(char)}</span>`;
        }).join('');
    }

    getNemelexColors(colors) {
        const safeColors = Array.isArray(colors)
            ? colors
                .map((color) => String(color || '').trim())
                .filter((color) => /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(color))
            : [];
        return safeColors.length > 0 ? safeColors : CNCUserinfo.NEMELEX_COLORS;
    }

    getDonorStyle(amount) {
        const maxAmount = 500000;
        const clamped = Math.max(0, Math.min(maxAmount, Number(amount) || 0));
        const progress = clamped / maxAmount;
        const color = this.mixGoldColor(Math.pow(progress, 0.72));
        const glowSize = 5 + progress * 18;
        const style = {
            color,
            'font-weight': '800',
            'text-shadow': `0 0 ${glowSize}px rgba(255, 216, 94, ${0.18 + progress * 0.5}), 0 1px 0 rgba(70, 42, 0, ${progress * 0.25})`,
            filter: `drop-shadow(0 0 ${glowSize}px rgba(255, 211, 72, ${0.08 + progress * 0.25}))`
        };

        if (progress >= 0.18) {
            style['background-image'] = `linear-gradient(115deg, ${color} 0%, #fff8d8 ${28 + progress * 18}%, ${color} ${60 + progress * 12}%, #8f6400 100%)`;
            style['-webkit-background-clip'] = 'text';
            style['background-clip'] = 'text';
            style['-webkit-text-fill-color'] = 'transparent';
        }

        return style;
    }

    getTranslatorStyle(intensity) {
        const t = Math.max(0, Math.min(1, Number(intensity) || 0));
        const chroma = Math.pow(t, 1.6);
        const red = this.mixColor('#607088', '#d61f3c', chroma);
        const paper = this.mixColor('#dce5ee', '#f8fbff', t);
        const blue = this.mixColor('#4d6681', '#1457b8', Math.pow(t, 1.1));
        const navy = this.mixColor('#3b526d', '#0b2f73', t);
        const redStop = 2 + t * 22;
        const whiteStop = 56 - t * 28;
        const blueStop = 76 - t * 18;
        return {
            color: '#4d6681',
            'font-weight': '800',
            'background-image': `linear-gradient(${108 + t * 24}deg, ${red} 0%, ${red} ${redStop}%, ${paper} ${whiteStop}%, ${blue} ${blueStop}%, ${navy} 100%)`,
            '-webkit-background-clip': 'text',
            'background-clip': 'text',
            '-webkit-text-fill-color': 'transparent',
            'text-shadow': `0 0 ${2 + t * 10}px rgba(214, 31, 60, ${t * 0.32}), 0 0 ${3 + t * 12}px rgba(20, 87, 184, ${0.08 + t * 0.34})`
        };
    }

    mixGoldColor(t) {
        const stops = [
            { at: 0, color: '#ffffff' },
            { at: 0.08, color: '#fff9e8' },
            { at: 0.18, color: '#ffefbd' },
            { at: 0.38, color: '#ffd95f' },
            { at: 0.68, color: '#efb72e' },
            { at: 1, color: '#b8860b' }
        ];
        let left = stops[0];
        let right = stops[stops.length - 1];

        for (let i = 0; i < stops.length - 1; i++) {
            if (t >= stops[i].at && t <= stops[i + 1].at) {
                left = stops[i];
                right = stops[i + 1];
                break;
            }
        }

        const localT = right.at === left.at ? 0 : (t - left.at) / (right.at - left.at);
        return this.mixColor(left.color, right.color, localT);
    }

    mixColor(from, to, t) {
        const a = this.hexToRgb(from);
        const b = this.hexToRgb(to);
        return this.rgbToHex({
            r: a.r + (b.r - a.r) * t,
            g: a.g + (b.g - a.g) * t,
            b: a.b + (b.b - a.b) * t
        });
    }

    hexToRgb(hex) {
        const value = Number.parseInt(hex.replace('#', ''), 16);
        return {
            r: (value >> 16) & 255,
            g: (value >> 8) & 255,
            b: value & 255
        };
    }

    rgbToHex({r, g, b}) {
        const toHex = (value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0');
        return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
    }

    styleObjectToString(style) {
        return Object.entries(style).map(([key, value]) => `${key}: ${value}`).join('; ');
    }

    escapeHtml(value) {
        return String(value)
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')
            .replaceAll('"', '&quot;')
            .replaceAll("'", '&#39;');
    }

    normalizeUsername(username) {
        return String(username || '')
            .replaceAll(' (admin)', '')
            .trim()
            .replace(/^(?:🤖|👑|🏆|🥇|💎|🌟|⭐|⚡|🚀|🏎️?|💨|🛠️?|🏁|[0-9]\uFE0F?\u20E3)+/u, '')
            .trim();
    }

    getProfileKey(username) {
        return this.normalizeUsername(username).toLowerCase();
    }

    getProfile(username) {
        const entry = this.profileCache?.get(this.getProfileKey(username));
        return entry?.profile || null;
    }

    trackProfileUsername(username) {
        const cleanUsername = this.normalizeUsername(username);
        const key = this.getProfileKey(cleanUsername);
        if (!key) return;

        const isNewTrackedUsername = !this.trackedProfileUsernames.has(key);
        this.trackedProfileUsernames.set(key, cleanUsername);
        if (isNewTrackedUsername || !this.profileCache.has(key)) {
            this.scheduleProfileFetch(CNCUserinfo.PROFILE_ACTIVE_FETCH_MS);
        }
    }

    async fetchTrackedProfiles() {
        if (this.profileFetchPromise || !this.trackedProfileUsernames.size) {
            return;
        }

        const profiles = Array.from(this.trackedProfileUsernames.entries()).map(([key, username]) => ({
            username,
            lastUpdatedAt: this.profileCache.get(key)?.profile?.lastUpdatedAt
        }));

        await this.fetchProfileBatch(profiles);
    }

    async preloadProfiles(usernames) {
        const profiles = [];
        const seen = new Set();

        for (const username of usernames || []) {
            const cleanUsername = this.normalizeUsername(username);
            const key = this.getProfileKey(cleanUsername);
            if (!key || seen.has(key)) continue;

            seen.add(key);
            this.trackProfileUsername(cleanUsername);
            profiles.push({
                username: cleanUsername,
                lastUpdatedAt: this.profileCache.get(key)?.profile?.lastUpdatedAt
            });
        }

        if (!profiles.length) {
            return;
        }

        if (this.profileFetchPromise) {
            await this.profileFetchPromise;
        }

        await this.fetchProfileBatch(profiles);
    }

    async fetchProfileBatch(profiles) {
        if (!profiles.length) {
            return;
        }

        this.clearProfileFetchTimer();
        const fetchPromise = this.requestProfileBatch(profiles);
        this.profileFetchPromise = fetchPromise;
        this.profileFetchInFlight = true;

        try {
            await fetchPromise;
        } finally {
            if (this.profileFetchPromise === fetchPromise) {
                this.profileFetchPromise = null;
                this.profileFetchInFlight = false;
            }
            this.scheduleNextProfileFetch();
        }
    }

    async requestProfileBatch(profiles) {
        try {
            const response = await fetch(`${this.getProfilesApiBase()}/api/profiles/batch`, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({profiles})
            });

            if (!response.ok) {
                return;
            }

            const data = await response.json();
            const checkedAt = data.generatedAt || new Date().toISOString();
            const requestedUsernames = new Map();
            for (const item of profiles) {
                const key = this.getProfileKey(item.username);
                if (key) {
                    requestedUsernames.set(key, item.username);
                }
            }

            for (const profile of data.profiles || []) {
                const key = this.getProfileKey(profile.username);
                this.profileCache.set(key, {
                    profile,
                    username: profile.username,
                    checkedAt,
                    missing: false
                });
                this.refreshStyledUsername(profile.username);
                this.userDropdown.refresh(profile.username);
            }

            for (const username of data.missing || []) {
                const key = this.getProfileKey(username);
                if (!key) {
                    continue;
                }

                const previous = this.profileCache.get(key);
                const cacheUsername = requestedUsernames.get(key) || previous?.username || username;
                this.profileCache.set(key, {
                    profile: null,
                    username: cacheUsername,
                    checkedAt,
                    missing: true
                });

                if (previous?.profile) {
                    this.refreshStyledUsername(cacheUsername);
                    this.userDropdown.refresh(cacheUsername);
                }
            }

            for (const username of data.unchanged || []) {
                const key = this.getProfileKey(username);
                const previous = this.profileCache.get(key);
                if (!key || !previous) {
                    continue;
                }

                this.profileCache.set(key, {
                    ...previous,
                    checkedAt,
                    missing: !previous.profile
                });
            }
        } catch (e) {
            if (localStorage.DWEM_DEBUG) {
                console.warn('Failed to fetch CNC profiles', e);
            }
        }
    }

    scheduleNextProfileFetch() {
        if (!this.trackedProfileUsernames?.size) {
            return;
        }

        const hasUncheckedProfile = Array.from(this.trackedProfileUsernames.keys())
            .some((key) => !this.profileCache.has(key));
        this.scheduleProfileFetch(hasUncheckedProfile
            ? CNCUserinfo.PROFILE_ACTIVE_FETCH_MS
            : CNCUserinfo.PROFILE_IDLE_FETCH_MS);
    }

    scheduleProfileFetch(delay) {
        if (!this.trackedProfileUsernames?.size) {
            return;
        }

        const safeDelay = Math.max(0, Number(delay) || 0);
        const nextAt = Date.now() + safeDelay;
        if (this.profileFetchTimer && this.profileFetchNextAt && this.profileFetchNextAt <= nextAt) {
            return;
        }

        this.clearProfileFetchTimer();
        this.profileFetchNextAt = nextAt;
        this.profileFetchTimer = setTimeout(() => {
            this.profileFetchTimer = null;
            this.profileFetchNextAt = 0;
            this.fetchTrackedProfiles();
        }, safeDelay);
    }

    clearProfileFetchTimer() {
        if (!this.profileFetchTimer) {
            return;
        }

        clearTimeout(this.profileFetchTimer);
        this.profileFetchTimer = null;
        this.profileFetchNextAt = 0;
    }

    refreshStyledUsername(username) {
        const key = this.getProfileKey(username);
        for (const element of document.querySelectorAll('[data-cnc-profile-key]')) {
            if (element.dataset.cncProfileKey !== key) continue;
            const elementUsername = element.dataset.cncProfileUsername || username;
            element.innerHTML = this.renderUsernameStyle(elementUsername, this.getProfile(elementUsername)?.currentBanner?.usernameStyle);
        }
    }

    getProfilesApiBase() {
        return localStorage.CNC_PROFILES_API || CNCUserinfo.PROFILE_API_BASE;
    }

    onLoad() {
        this.profileCache = new Map();
        this.trackedProfileUsernames = new Map();
        this.profileFetchInFlight = false;
        this.profileFetchPromise = null;
        this.profileFetchTimer = null;
        this.profileFetchNextAt = 0;

        this.userDropdown = new UserDropdown();
        document.body.appendChild(this.userDropdown);
        this.bindLobbyUserContextMenu();
        const {SourceMapperRegistry: SMR} = DWEM;
        const {IOHook} = DWEM.Modules;

        IOHook.handle_message.before.addHandler('cnc-userinfo', (data) => {
            this.patchUpdateSpectators(data);
        });

        function lobbyEntryInjector() {
            function lobby_entry(data) {
                var single = false;
                if (new_list == null) {
                    single = true;
                    new_list = $("#player_list").clone();
                }

                var id = "game-" + data.id;
                var entry = new_list.find("#" + id);
                if (entry.length == 0) {
                    entry = $("#game_entry_template").clone();
                    entry.attr("id", id);
                    new_list.append(entry);
                }

                function set(key, value) {
                    const cell = entry.find("." + key).empty(); // 내용 비우기
                    cell.append(value);
                }

                var username_entry = $(make_watch_link(data));
                username_entry.text(data.username);
                username_entry.attr("data-cnc-username", data.username);
                username_entry.html(DWEM.Modules.CNCUserinfo.applyStyledUsername(data.username));
                set("username", username_entry);
                entry.find(".username")
                    .data("sort", data.username)
                    .attr("data-sort", data.username);
                set("game_id", data.game_id);
                set("xl", data.xl);
                set("char", data.char);
                set("place", data.place);
                if (data.turn && data.dur) {
                    set("turn", data.turn);
                    set("dur", format_duration(parseInt(data.dur)));

                    new_list.removeClass("no_game_times");
                }
                set("god", data.god || "");
                set("title", data.title);
                set("idle_time", format_idle_time(data.idle_time));
                entry.find(".idle_time")
                    .data("time", data.idle_time)
                    .attr("data-time", "" + data.idle_time);
                entry.find(".idle_time")
                    .data("sort", "" + data.idle_time)
                    .attr("data-sort", "" + data.idle_time);
                set("spectator_count", data.spectator_count > 0 ? data.spectator_count : "");
                if (entry.find(".milestone").text() !== data.milestone) {
                    if (single)
                        roll_in_new_milestone(entry, data.milestone);
                    else
                        set("milestone", data.milestone);
                }

                if (single)
                    lobby_complete();
            }

            comm.register_handlers({lobby_entry: lobby_entry});
            $(document).on('contextmenu', '#player_list .username a', function (e) {
                e.preventDefault();
                DWEM.Modules.CNCUserinfo.openFromElement(this, e);
            });
        }

        const lobbyEntryMapper = SMR.getSourceMapper('BeforeReturnInjection', `!${lobbyEntryInjector.toString()}()`);
        SMR.add('client', lobbyEntryMapper);

        CNCUserinfo.open = this.open.bind(this);
        CNCUserinfo.openFromElement = this.openFromElement.bind(this);
        CNCUserinfo.openWatch = this.openWatch.bind(this);

        // Make instance methods available as static methods for other modules
        CNCUserinfo.createNemelexSpan = this.createNemelexSpan.bind(this);
        CNCUserinfo.applyStyledUsername = this.applyStyledUsername.bind(this);
        CNCUserinfo.preloadProfiles = this.preloadProfiles.bind(this);
        CNCUserinfo.getProfile = this.getProfile.bind(this);
        CNCUserinfo.escapeHtml = this.escapeHtml.bind(this);
        CNCUserinfo.normalizeUsername = this.normalizeUsername.bind(this);
        CNCUserinfo.createBannerTitleDiv = this.createBannerTitleDiv.bind(this);
    }
}
