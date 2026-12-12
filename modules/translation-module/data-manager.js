import {toKoreanMakeName} from "./korean-make-name.js";
import {applyListOperators, listOperators} from "./list-operators.js";

export default class DataManager {
    /* ---------- 공통 유틸 ---------- */
    /** `<tag>`를 보존하면서 텍스트 토큰화 */
    static tokenize = (str) => {
        const TAG = /<\/?[A-Za-z0-9_]+>/;              // 태그 판별용
        return str
            .split(/(<\/?[A-Za-z0-9_]+>)/)               // ① 태그 기준 자르기
            .filter(Boolean)                             // ② 빈 조각 제거
            .map(seg => TAG.test(seg)                    // ③ 태그 / ④ 텍스트 구분
                ? { type: 'tag',  content: seg }
                : { type: 'text', content: seg });
    };

    /** 깊은 복사(브라우저·노드 공통) */
    static clone = (o) => structuredClone(o);

    /** 배열을 순차 소비하는 클로저 */
    static makeNext = (arr) => () => arr.shift();

    /** 복원 시 원본‧복사 선택 */
    static target = (d, useClone = true) => (useClone ? DataManager.clone(d) : d);

    /* ---------- DSL 파서 ---------- */
    static parseSpec = (spec) => {
        const message = /^[\w-]+/.exec(spec);
        if (!message) return null;
        const msgType = message[0];
        const filters = [];
        let rest = spec.slice(msgType.length);
        while (rest.startsWith("[")) {
            const attr = /^\[([\w-]+(?:\.[\w-]+)*)\s*=\s*("(?:[^"\\]|\\.)*"|true|false|null|-?\d+(?:\.\d+)?)\]/.exec(rest);
            if (!attr) return null;
            try {
                filters.push({keys: attr[1].split("."), value: JSON.parse(attr[2])});
            } catch {
                return null;
            }
            rest = rest.slice(attr[0].length);
        }
        if (!rest.startsWith("@")) return null;
        const tail = rest.slice(1);
        if (!/^[\w-]+(?:\[(?:o)?\])?(?:\.[\w-]+(?:\[(?:o)?\])?)*(?:#[\w-]+)?(?:\|[\w-]+)*$/.test(tail)) return null;
        const [source, ...operators] = tail.split("|");
        const [pathPart, option] = source.split("#");

        const path = pathPart.split(".").map((seg) => {
            if (seg.endsWith("[]"))   // 원본 배열
                return {key: seg.slice(0, -2), isArray: true, isObjArray: false};
            if (seg.endsWith("[o]"))  // {0:…,1:…} 형태의 객체배열
                return {key: seg.slice(0, -3), isArray: true, isObjArray: true};
            return {key: seg, isArray: false, isObjArray: false};
        });

        return {msgType, filters, base: msgType + rest, path, option: option ?? null, operators};
    };

    /* ---------- 값 수집 ---------- */
    static collectValues = (obj, path, res = [], keepGaps = false) => {
        if (obj == null || typeof obj !== "object" || !Object.hasOwn(obj, path[0].key)) {
            if (keepGaps) res.push(undefined);
            return res;
        }
        const [{key, isArray, isObjArray}, ...rest] = path;

        const nodes = isArray
            ? isObjArray
                ? Object.values(obj[key] && typeof obj[key] === "object" ? obj[key] : {})
                : (Array.isArray(obj[key]) ? obj[key] : [])                        // []
            : [obj[key]];                               // 단일

        nodes.forEach((node) =>
            rest.length
                ? DataManager.collectValues(node, rest, res, keepGaps)
                : (node != null || keepGaps) && res.push(node ?? undefined)
        );
        return res;
    };

    /* ---------- 값 복원 ---------- */
    static restoreValues = (obj, path, injector) => {
        if (!obj || typeof obj !== "object" || !Object.hasOwn(obj, path[0].key)) return;
        const [{key, isArray, isObjArray}, ...rest] = path;

        // nodes: [값], keys: 각 값의 식별자(인덱스 또는 객체키)
        let nodes, keys;
        if (isArray) {
            if (isObjArray) {
                const entries = Object.entries(obj[key] && typeof obj[key] === "object" ? obj[key] : {});
                nodes = entries.map((e) => e[1]);
                keys = entries.map((e) => e[0]);
            } else {
                nodes = Array.isArray(obj[key]) ? obj[key] : [];
                keys = nodes.map((_, i) => i);
            }
        } else {
            nodes = [obj[key]];
            keys = [null];
        }

        nodes.forEach((node, idx) => {
            if (rest.length) {
                DataManager.restoreValues(node, rest, injector);
            } else {
                if (node == null) return;
                const newVal = injector(node);
                if (isArray) obj[key][keys[idx]] = newVal;
                else obj[key] = newVal;
            }
        });
    };


    /* ---------- 옵션 훅 ---------- */
    static optionHooks = {
        tokenize: {
            // 1개의 원본 문자열 → N개의 조각
            extract: (str) =>
                DataManager.tokenize(str)
                    .filter((t) => t.type === "text")
                    .map((t) => t.content),
            // 조각을 next()로 돌려받아 원래 포맷에 삽입
            restore: (original, next) => {
                const tokens = DataManager.tokenize(original);
                tokens.forEach((t) => {
                    if (t.type === "text") t.content = next();
                });
                return tokens.map((t) => t.content).join("");
            },
        },
        quote: {
            extract: (str) => {
                if (typeof str !== "string") return [];
                const re = /_{10,}\n\n<.+?>([\s\S]+?)\n<.+?>/;
                const m = str.match(re);
                return m ? [m[1]] : [];
            },

            restore: (original, next) => {
                if (typeof original !== "string") return original;
                const re = /_{10,}\n\n<.+?>([\s\S]+?)\n<.+?>/;
                const repl = next();                 // 배열의 첫 요소
                return original.replace(re, (full, g1) => full.replace(g1, repl));
            },
        },
        lines: {
            // 1개의 원본 문자열 → N개의 “줄” 조각
            extract: (str) =>
                typeof str === "string" ? str.split("\n") : [],

            // next() 로 돌려받은 조각들을 원래 줄 구조에 삽입
            restore: (original, next) => {
                if (typeof original !== "string") return original;

                return original.split("\n").map(() => next()).filter(line => line !== null).join("\n");
            },
        },
        // 추가 훅은 여기에...
    };

    static applyOperators(spec, list, data, translate) {
        const {option, operators} = DataManager.parseSpec(spec);
        // Hotkeys and headings delimit independent WebTiles menu entries.
        const menuRows = /^(?:menu|update_menu_items)@items\[\]\.text\|/.test(spec) ? data.items : null;
        return applyListOperators(operators, list, {
            translate, lineField: option === "lines",
            beginsEntry: i => menuRows?.[i]?.hotkeys?.length > 0 || menuRows?.[i]?.level < 2,
            history: data.type === "formatted-scroller" && data.tag === "" && data.start_at_end
        });
    }

    static translationPlan(categories, debug = false) {
        const groups = new Map();
        const keys = new Set([...Object.keys(DataManager.processors), ...Object.keys(categories)]);
        if (debug) {
            for (const base of ["ui-push@text#lines", "menu@items[].text", "update_menu_items@items[].text",
                "ui-push@status#lines", "ui-push@body#lines", "ui-push@desc#lines", "ui-push@prompt#lines"]) {
                keys.add(base + "|merge");
            }
        }
        for (const key of keys) {
            if (!key.includes("@") || (!debug && !Object.hasOwn(categories, key))) continue;
            const spec = DataManager.parseSpec(key);
            if (!spec || (spec.option && !Object.hasOwn(DataManager.optionHooks, spec.option)) ||
                !spec.operators.every(name => Object.hasOwn(listOperators, name))) continue;
            if (!groups.has(spec.base)) {
                groups.set(spec.base, {
                    key: spec.base,
                    processor: DataManager.processors[spec.base] ?? DataManager.makeProcessor(spec.base),
                    pipeline: spec.operators.length > 0,
                    variants: []
                });
            }
            groups.get(spec.base).variants.push({key, filters: spec.filters});
        }
        for (const {variants} of groups.values()) {
            variants.sort((a, b) => b.filters.length - a.filters.length);
        }
        // Join wrapped English text before translating the individual rows.
        return [...groups.values()].sort((a, b) => Number(b.pipeline) - Number(a.pipeline));
    }

    static matchesFilters(data, filters) {
        return filters.every(({keys, value}) => {
            let node = data;
            for (const key of keys) {
                if (node === null || typeof node !== "object" || !Object.hasOwn(node, key)) return false;
                node = node[key];
            }
            return node === value;
        });
    }

    static translatePacket(data, plan, translator, language, debug = false) {
        // Select on the incoming packet, even if another rule translates a filter property.
        const applicable = plan.filter(({processor}) => processor.match(data)).map(group => ({
            ...group, variants: group.variants.filter(v => DataManager.matchesFilters(data, v.filters))
        }));
        for (const {key, processor, pipeline, variants} of applicable) {
            if (!variants.length) continue;
            const list = processor.extract(data);
            const translate = (text, start, end = start) => {
                if (typeof text === 'string') {
                    for (const variant of variants) {
                        const requireLanguage = pipeline || variant.filters.length > 0;
                        const result = translator.translate(text, language, variant.key, pipeline, requireLanguage);
                        if (debug) {
                            const position = start === end ? start : `${start}-${end}`;
                            const label = `${variant.key} [${position}]`;
                            const params = new URLSearchParams({category: variant.key, raw: text, priority: '0'});
                            console.log('%c<%s:ORIGINAL>%c\n%s\n%c<%s:TRANSLATED>%c\n%s\n%c<%s:RESULT>%c\n%o\n%s\n%s',
                                'font-weight: bold; color: red', label, '', text,
                                'font-weight: bold; color: blue', label, '', result.translation,
                                'font-weight: bold; color: grey', label, '', result, JSON.stringify(result, null, 4),
                                `https://translation.nemelex.cards/admin/core/matcher/add/?${params}`);
                        }
                        if (result.status === 'translated') return result;
                    }
                }
                return {status: 'untranslated', translation: text};
            };
            let values;
            if (pipeline) {
                values = list.slice();
                for (const unit of DataManager.applyOperators(key, list, data, translate)) {
                    if (!unit.values) continue;
                    for (let i = unit.start; i <= unit.end; i++) values[i] = unit.values[i - unit.start] ?? null;
                }
            } else {
                values = list.map((text, index) => translate(text, index).translation);
            }
            if (values.some((value, i) => value !== list[i])) processor.restore(data, values.filter((_, i) => list[i] !== undefined));
        }
        return data;
    }

    /* ---------- 프로세서 팩토리 ---------- */
    static makeProcessor = (spec) => {
        const {msgType, filters, path, option, operators} = DataManager.parseSpec(spec);
        const hook = DataManager.optionHooks[option] ?? null;

        return {
            match: (d) =>
                d?.msg === msgType && DataManager.matchesFilters(d, filters) &&
                DataManager.collectValues(d, path).some((v) => v != null),

            extract: (d) => {
                const vals = DataManager.collectValues(d, path, [], operators.length > 0);
                return hook ? vals.flatMap(v => typeof v === "string" ? hook.extract(v) : (operators.length ? [undefined] : [])) : vals;
            },

            restore: (d, arr, useClone = false) => {
                const out = DataManager.target(d, useClone);
                const next = DataManager.makeNext(arr);

                if (hook) {
                    const wrapperNext = () => next();
                    const inject = (node) => typeof node === "string" ? hook.restore(node, wrapperNext) : node;
                    DataManager.restoreValues(out, path, inject);
                } else {
                    DataManager.restoreValues(out, path, next);
                }
                return out;
            },
        };
    };

    /* ---------- 프로세서 등록 ---------- */
    static register = (specs) =>
        Object.fromEntries(specs.map((s) => [s, DataManager.makeProcessor(s)]));

    /* ---------- 기본 스펙 목록 ---------- */
    static processors = DataManager.register([
        "game_ended@message",
        "map@cells[].mon.name",
        "map@cells[].mon.plural",
        "menu@alt_more",
        "menu@items[].text",
        "menu@more",
        "menu@title.text",
        "msgs@messages[].text",
        "msgs@messages[].text#tokenize",
        "player@god",
        "player@inv[o].inscription",
        "player@inv[o].name",
        "player@inv[o].qty_field",
        "player@inv[o].action_verb",
        "player@place",
        "player@quiver_desc",
        "player@species",
        "player@status[].desc",
        "player@status[].light",
        "player@status[].text",
        "player@title",
        "player@unarmed_attack",
        "txt@lines[o]",
        "ui-push@actions",
        "ui-push@description",
        "ui-push@favour",
        "ui-push@name",
        "ui-push@powers",
        "ui-push@powers_list",
        "ui-push@service_fee",
        "ui-push@wrath",
        "ui-push@desc",
        "ui-push@desc#quote",
        "ui-push@desc#lines",
        "ui-push@body",
        "ui-push@body#quote",
        "ui-push@body#lines",
        "ui-push@highlight",
        "ui-push@main-items.buttons[].description",
        "ui-push@main-items.buttons[].labels[]",
        "ui-push@main-items.labels[].label",
        "ui-push@more",
        "ui-push@prompt",
        "ui-push@quote",
        "ui-push@spellset[].label",
        "ui-push@spellset[].spells[].effect",
        "ui-push@spellset[].spells[].letter",
        "ui-push@spellset[].spells[].range_string",
        "ui-push@spellset[].spells[].schools",
        "ui-push@spellset[].spells[].title",
        "ui-push@sub-items.buttons[].description",
        "ui-push@sub-items.buttons[].label",
        "ui-push@text",
        "ui-push@text#lines",
        "ui-push@text#tokenize",
        "ui-push@feats[].title",
        "ui-push@feats[].body",
        "ui-push@title",
        "ui-state@highlight",
        "ui-state@text",
        "update_menu@alt_more",
        "update_menu@more",
        "update_menu@title.text",
        "update_menu_items@items[].text",
        "init_input@prompt",
        "version@text"
    ]);

    static {
        const isHangul = cp => cp >= 0xAC00 && cp <= 0xD7A3;
        const hasBatchim = word => {
            const cp = word.charCodeAt(word.length - 1);
            return isHangul(cp) && (cp - 0xAC00) % 28 !== 0;   // 종성 0 → 받침 없음
        };
        const jongIdx = word => {
            const cp = word.charCodeAt(word.length - 1);
            return isHangul(cp) ? (cp - 0xAC00) % 28 : -1;     // -1 = 비한글
        };
        const isUnicode = cp => /[^\u0000-\u00ff]/.test(cp)

        /* ===== 헬퍼: 조사 생성 ===== */
        const josa = (withBatchim, withoutBatchim, paren = false) => (w, str = '') => {
            const last = w.charCodeAt(w.length - 1);
            if (!isHangul(last)) {
                return paren ? `${w}${str}${withBatchim}(${withoutBatchim})` : w + withoutBatchim;
            }
            return w + str + (hasBatchim(w) ? withBatchim : withoutBatchim);
        };

        /* ===== 헬퍼: 유니코드 문자 크기 고려한 padding ===== */
        const padString = (padStart, isHTMLFormatted) => (originalStr, size) => {
            size = parseInt(size);
            if (size <= 0) return originalStr;

            let strForCount = originalStr;
            if (isHTMLFormatted) {
                // Remove HTML tags in the string to retrieve actual characters displayed
                strForCount = strForCount.replace(/<.+?>/g, '');

                // Considering HTML special character expression
                strForCount = strForCount.replace(/&amp;/g, '&')
                                         .replace(/&lt;/g, '<')
                                         .replace(/&gt;/g, '>')
                                         .replace(/&quot;/g, '"');
            }

            let currentSize = 0;

            for (let i = 0; i < strForCount.length; i++) {
                currentSize += (isUnicode(strForCount[i]) ? 2 : 1);
            }

            let result = originalStr;
            for (let i = 0; i < size - currentSize; i++) {
                if (padStart) {
                    result = ' ' + result;
                } else {
                    result += ' ';
                }
            }

            return result;
        }

        const toKoreanRune = (rune) => {
            const lines = Array.isArray(rune) ? rune : String(rune).split(/\r?\n/);

            /* ---------- Mappings ---------- */
            const MAP = {
                A: 'ㅏ', B: 'ㅂ', C: 'ㅋ', D: 'ㄷ', E: 'ㅔ', F: 'ㅍ',
                G: 'ㄱ', H: 'ㅎ', I: 'ㅣ', J: 'ㅈ', K: 'ㅋ', L: 'ㄹ',
                M: 'ㅁ', N: 'ㄴ', O: 'ㅗ', P: 'ㅍ', Q: 'ㅋ', R: 'ㄹ',
                S: 'ㅅ', T: 'ㅌ', U: 'ㅜ', V: 'ㅂ', W: 'ㅈ', X: 'ㅅ',
                Y: 'ㅡ', Z: 'ㅈ',
            };
            const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
            const JUNG = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅘ', 'ㅙ', 'ㅚ', 'ㅛ', 'ㅜ', 'ㅝ', 'ㅞ', 'ㅟ', 'ㅠ', 'ㅡ', 'ㅢ', 'ㅣ'];
            const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
            // 허용 종성 인덱스: '', ㄱ(1), ㄴ(4), ㄹ(8), ㅁ(16), ㅂ(17), ㅅ(19), ㅇ(21)
            const ALLOWED_JONG_IDX = new Set([0, 1, 4, 8, 16, 17, 19, 21]);

            /* ---------- Helpers ---------- */
            const runeCharToJamo = (ch) => {
                const upper = ch.toUpperCase();
                return MAP[upper] || ch; // keep spaces & punctuation
            };

            function composeSegment(seg) {
                let out = '';
                for (let i = 0; i < seg.length - 1;) {
                    const ci = CHO.indexOf(seg[i]);
                    const vi = JUNG.indexOf(seg[i + 1]);
                    if (ci !== -1 && vi !== -1) {
                        let ti = 0;
                        const candIdx = JONG.indexOf(seg[i + 2]);
                        if (candIdx !== -1 && ALLOWED_JONG_IDX.has(candIdx)) {
                            ti = candIdx;
                            i++; // consume jong
                        }
                        out += String.fromCharCode(0xac00 + (ci * 21 + vi) * 28 + ti);
                        i += 2; // consume cho+jung
                    } else {
                        i += 1;
                    }
                }
                return out;
            }

            /* ---------- Conversion ---------- */
            return lines
                .map((raw) => {
                    const line = raw.trim();
                    if (!line) return null;

                    // 룬 문자 부분 추출 ("|" 전) or 전체 라인
                    const m = line.match(/-\s*[^A-Za-z]*([A-Za-z\s]+?)\|/);
                    const rune = (m ? m[1] : line).replace(/["',]/g, '');

                    // 1) 문자 단위 매핑 → 자모 문자열 (공백 유지)
                    const jamoLine = Array.from(rune).map(runeCharToJamo).join('');

                    // 2) 단어별 조합(공백 delimiter 유지)
                    const words = jamoLine.split(/(\s+)/); // split + keep spaces
                    const converted = words
                        .map(w => (/\s/.test(w) ? w : composeSegment(w)))
                        .join('');

                    // 3) 여러 공백 → 한 칸 공백
                    const normalized = converted.replace(/\s{2,}/g, ' ');
                    return normalized;
                })
                .filter(Boolean)
                .join('\n');
        }

        /* ===== this.functions ===== */
        this.functions = {
            /* 주제·보조 */
            '은': josa('은', '는', true),
            '는': josa('은', '는', true),

            /* 주격 */
            '이': josa('이', '가', true),
            '가': josa('이', '가', true),

            /* 목적격 */
            '을': josa('을', '를', true),
            '를': josa('을', '를', true),

            /* 대등·동반 */
            '과': josa('과', '와'),
            '와': josa('과', '와'),
            '이랑': josa('이랑', '랑'),
            '랑': josa('이랑', '랑'),

            /* 선택·비교·양보 */
            '이나': josa('이나', '나'),
            '나': josa('이나', '나'),
            '이라도': josa('이라도', '라도'),
            '라도': josa('이라도', '라도'),
            '이든': josa('이든', '든'),
            '든': josa('이든', '든'),
            '이든지': josa('이든지', '든지'),
            '든지': josa('이든지', '든지'),

            /* 인용 */
            '이라고': josa('이라고', '라고'),
            '라고': josa('이라고', '라고'),

            /* 조건·원인 */
            '이라면': josa('이라면', '라면'),
            '라면': josa('이라면', '라면'),
            '이라서': josa('이라서', '라서'),
            '라서': josa('이라서', '라서'),

            /* 병렬 */
            '이며': josa('이며', '며'),
            '며': josa('이며', '며'),
            '이고': josa('이고', '고'),
            '고': josa('이고', '고'),

            /* 의문·강조 */
            '이냐': josa('이냐', '냐'),
            '냐': josa('이냐', '냐'),
            '이니': josa('이니', '니'),
            '니': josa('이니', '니'),

            /* 호격 */
            '아': josa('아', '야'),
            '야': josa('아', '야'),

            /* 방향·수단 : 특수 규칙 */
            '으로': w => {
                const j = jongIdx(w);
                return w + ((j === 0 || j === 8 || j === -1) ? '로' : '으로');
            },
            '로': w => {
                const j = jongIdx(w);
                return w + ((j === 0 || j === 8 || j === -1) ? '로' : '으로');
            },
            /* 문자열 길이 정렬 */
            'PAD_END': padString(false, false),
            'PAD_START': padString(true, false),
            'PAD_END_HTML': padString(false, true),
            'PAD_START_HTML': padString(true, true),
            'TO_KOREAN_RUNE': toKoreanRune,
            'TO_KOREAN_MAKE_NAME': toKoreanMakeName
        };
    }
}
