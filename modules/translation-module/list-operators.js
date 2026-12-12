// Crawl colour tags take no columns. A doubled less-than sign is a literal glyph.
const colourOrEscape = /<<|<\/?[\w-]*>/g;
const visible = text => text.replace(colourOrEscape, token => token === '<<' ? '<' : '');

function width(text) {
    let columns = 0;
    for (const ch of text) {
        if (!/[\p{M}\p{Cf}\p{Cc}]/u.test(ch)) {
            columns += /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff01-\uff60\p{Emoji_Presentation}]/u.test(ch) ? 2 : 1;
        }
    }
    return columns;
}

function readLine(text, history) {
    if (typeof text !== 'string') return null;
    const plain = visible(text);
    // Ctrl+P sends a turn marker and colour reset on every display row.
    const frame = history && /^(<lightgrey>[ _]<lightgrey>)(.*)(<lightgrey>)$/s.exec(text);
    const body = frame ? frame[2] : text;
    const word = visible(body).trimStart().match(/^\S+/u);
    return {
        body, columns: width(plain), firstWord: word ? width(word[0]) : 0,
        indent: body.match(/^ */)[0], prefix: frame ? frame[1] : '', suffix: frame ? frame[3] : ''
    };
}

function* mergeCandidates(lines, start) {
    const first = lines[start];
    if (!first?.firstWord) return;
    let text = first.body;
    for (let end = start + 1; end < lines.length; end++) {
        const prev = lines[end - 1], next = lines[end];
        if (next?.beginsEntry || !next?.firstWord || prev.columns + 1 + next.firstWord < 80 || prev.prefix.includes('_')) break;
        let part = next.body.trimStart();
        if (next.prefix) {
            const colour = part.match(/^<\w+>/)?.[0];
            if (colour && colour === text.match(/<\/?\w+>/g)?.at(-1)) part = part.slice(colour.length);
        }
        text = text.trimEnd() + ' ' + part;
        yield {end, text};
    }
}

// Keep each menu entry in its original slot. A text field can shrink or grow in rows.
function distribute(translation, rows, lineField) {
    const pieces = [];
    let row = '', used = 0;
    function finish() {
        pieces.push(row);
        row = rows[Math.min(pieces.length, rows.length - 1)].indent;
        used = width(row);
    }
    for (const part of translation.split(/(\n| +)/)) {
        if (part === '\n') { finish(); continue; }
        const size = width(visible(part));
        const frame = rows[Math.min(pieces.length, rows.length - 1)];
        if (part.trim() && row.trim() && used + size + width(visible(frame.prefix)) > 80) {
            row = row.trimEnd();
            finish();
        }
        row += part;
        used += size;
    }
    pieces.push(row);
    const last = rows.at(-1);
    // Menu entries and history frames each start a new colour context in WebTiles.
    if (!lineField || last.prefix) {
        const colours = [];
        for (let i = 0; i < pieces.length; i++) {
            const text = pieces[i];
            if (i && colours.length) pieces[i] = colours.join('') + text;
            for (const [tag] of text.matchAll(colourOrEscape)) {
                if (tag === '<<') continue;
                if (tag.startsWith('</')) colours.pop();
                else colours.push(tag);
            }
        }
    }
    if (lineField) {
        return pieces.map((piece, i) => {
            const prefix = i === pieces.length - 1 ? last.prefix : rows[0].prefix;
            return prefix + piece + last.suffix;
        }).join('\n');
    }
    return rows.map((_, i) => i === rows.length - 1 ? pieces.slice(i).join(' ') : pieces[i] ?? '');
}

export const listOperators = {
    merge(units, context) {
        const lines = units.map(unit => {
            const line = readLine(unit.text, context.history);
            if (line) line.beginsEntry = context.beginsEntry(unit.start);
            return line;
        });
        const output = [];
        for (let start = 0; start < units.length; start++) {
            let best;
            for (const {end, text} of mergeCandidates(lines, start)) {
                const result = context.translate(text, units[start].start, units[end].end);
                if (result.status === 'translated' && result.translation !== text) best = {end, result};
            }
            if (!best) {
                output.push(units[start]);
                continue;
            }
            output.push({text: best.result.translation, start: units[start].start, end: units[best.end].end});
            start = best.end;
        }
        return output;
    }
};

export function applyListOperators(operators, list, context) {
    let units = list.map((text, i) => ({text, start: i, end: i}));
    for (const name of operators) units = listOperators[name](units, context);
    return units.map(unit => {
        if (unit.start === unit.end) return unit;
        const rows = list.slice(unit.start, unit.end + 1).map(text => readLine(text, context.history));
        const translated = distribute(unit.text, rows, context.lineField);
        return {...unit, values: context.lineField ? [translated] : translated};
    });
}
