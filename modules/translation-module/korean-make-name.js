// A Hangul syllable spells one vowel-bearing unit, optionally with a final
// consonant, or one standalone consonant/cluster. Keep these readings disjoint.
const vowels = 'aeiouy';
const regularOnsets = {
    '': '아', b: '바', c: '까', d: '다', f: '빠', g: '가', h: '하',
    j: '자', k: '카', l: '라', m: '마', n: '나', p: '파', s: '사',
    t: '타', x: '싸', z: '짜', ch: '차', th: '따',
};
const medialReadings = {
    a: '아', e: '에', i: '이', o: '오', u: '우', y: '의',
    ae: '애', eo: '어', ya: '야', ye: '예', yo: '요', yu: '유',
};
const otherOnsets = {
    q: '콰퀘퀴쿼큐쾨', v: '봐붸뷔붜뷰뵈', w: '와웨위워우외',
    sh: '샤셰쉬쇼슈셔', gh: '과궤귀궈규괴',
};
const singleReadings = {
    b: '브', c: '끄', d: '드', f: '쁘', g: '그', h: '흐', j: '즈', k: '크',
    l: '을', m: '므', n: '느', p: '프', q: '큭', r: '르', s: '스', t: '트',
    v: '븝', w: '으', x: '윽', z: '쯔', ch: '츠', sh: '슥', th: '뜨',
    sch: '슈', dgh: '득', gh: '흑', rgh: '륵', ph: '픕', rph: '릅', rch: '릇',
};
// Only ㄱ ㄴ ㄹ ㅁ ㅂ ㅅ ㅇ as batchim. Other spellings keep their own
// syllable: ac -> 악, ag -> 아그, ak -> 아크, ack -> 악크.
const finals = {c: 1, n: 4, l: 8, m: 16, p: 17, s: 19, ng: 21};
const finalSpellings = Object.fromEntries(Object.entries(finals).map(([s, n]) => [n, s]));
const stems = new Map();
const reverseStems = new Map();
const reverseSingles = new Map(Object.entries(singleReadings).map(([s, h]) => [h, s]));

// Title Case is the ordinary spelling and needs no marker. Other case forms
// echo the first syllable's vowel in a reserved reading, like a long vowel.
// Index by the 21 Hangul medials in Unicode order. Reserving only the ㅇ forms
// lets e.g. 배 still spell bae; a bare ae is written 아에.
const caseEchoes = '애애얘얘여예여예요요요요요유유유유유여예예';
const reservedEchoes = new Set(caseEchoes);
const finalIndex = code => (code - 0xAC00) % 28;
const hasVowel = ch => ch !== undefined && vowels.includes(ch);

// A final f is usually written 프 (e.g. "uf" -> 우프).
// The swap with standalone p is its own inverse.
function isolatedConsonant(spelling, afterVowel) {
    if (afterVowel && spelling === 'f') return 'p';
    if (afterVowel && spelling === 'p') return 'f';
    return spelling;
}

function addStem(spelling, syllable) {
    if (reverseStems.has(syllable) || reverseSingles.has(syllable) || reservedEchoes.has(syllable)) return;
    stems.set(spelling, syllable);
    reverseStems.set(syllable, spelling);
}

// Give the regular vowels priority. Where two plausible readings coincide
// (e.g. wu/u), the other spelling is still readable as two separate units.
for (const [onset, base] of Object.entries(regularOnsets)) {
    for (const vowel of vowels) {
        const offset = medialReadings[vowel].charCodeAt(0) - '아'.charCodeAt(0);
        addStem(onset + vowel, String.fromCharCode(base.charCodeAt(0) + offset));
    }
}
for (const [onset, row] of Object.entries(otherOnsets)) {
    [...vowels].forEach((vowel, i) => addStem(onset + vowel, row[i]));
}
for (const [onset, base] of Object.entries(regularOnsets)) {
    for (const [vowel, reading] of Object.entries(medialReadings)) {
        if (vowel.length === 1) continue;
        const offset = reading.charCodeAt(0) - '아'.charCodeAt(0);
        addStem(onset + vowel, String.fromCharCode(base.charCodeAt(0) + offset));
    }
}

function titleCase(word) {
    return word[0].toUpperCase() + word.slice(1);
}

// Write medial l as in 홀릭. Swapping the silent onset and ㄹ after a
// ㄹ batchim also keeps spellings with an extra l distinct. Neither onset
// affects the next batchim, so the reverse conversion uses the same swap.
function linkLiquid(word) {
    const onsetStride = 21 * 28;
    const liquid = 5;
    const silent = 11;
    let previousFinal = 0;
    let result = '';
    for (const syllable of word) {
        let code = syllable.charCodeAt(0);
        const medial = Math.floor((code - 0xAC00) / 28) % 21;
        if (previousFinal === finals.l && medial !== 18) { // keep epenthetic ㅡ as written
            const onset = Math.floor((code - 0xAC00) / onsetStride);
            if (onset === silent) code += (liquid - silent) * onsetStride;
            if (onset === liquid) code += (silent - liquid) * onsetStride;
        }
        result += String.fromCharCode(code);
        previousFinal = finalIndex(code);
    }
    return result;
}

function encodeWord(word) {
    const spelling = word.toLowerCase();
    const ordinary = word === titleCase(spelling);
    if (!ordinary && word !== spelling && word !== word.toUpperCase()) return word;
    let result = '';
    for (let i = 0; i < spelling.length;) {
        // Between vowels ㄹ reads like r, while a lateral l can be written
        // as the previous syllable's final. Word-initial ㄹ represents l.
        const afterVowel = hasVowel(spelling[i - 1]);
        const prefix = afterVowel && spelling[i] === 'r' ? 'l' : spelling[i];
        let stem;
        for (let length = Math.min(4, spelling.length - i); length > 0; length--) {
            if (afterVowel && spelling[i] === 'l') break;
            stem = stems.get(prefix + spelling.slice(i + 1, i + length));
            if (stem) {
                i += length;
                break;
            }
        }
        if (stem) {
            // Leave a consonant before a vowel for the following onset.
            // A medial l keeps its batchim (ala -> 알라, ara -> 아라).
            let final = 0;
            for (const length of [2, 1]) {
                const coda = spelling.slice(i, i + length);
                if (coda.length !== length || !Object.hasOwn(finals, coda)) continue;
                if (hasVowel(spelling[i + length]) && coda !== 'l') continue;
                const rest = spelling.slice(i);
                if (/^(dgh|sch|rgh|rph|rch)/.test(rest)) continue;
                if (length === 1 && /^(ch|sh|th|ph|gh)/.test(rest)) continue;
                final = finals[coda];
                i += length;
                break;
            }
            result += String.fromCharCode(stem.charCodeAt(0) + final);
        } else {
            for (let length = Math.min(3, spelling.length - i); length > 0; length--) {
                const unit = spelling.slice(i, i + length);
                if (!Object.hasOwn(singleReadings, unit)) continue;
                result += singleReadings[isolatedConsonant(unit, afterVowel)];
                i += length;
                break;
            }
        }
    }
    if (ordinary) return linkLiquid(result);
    const code = result.charCodeAt(0);
    const final = finalIndex(code);
    const echo = caseEchoes[Math.floor((code - 0xAC00) / 28) % 21];
    const open = String.fromCharCode(code - final);
    const closedEcho = String.fromCharCode(echo.charCodeAt(0) + final);
    return linkLiquid(open + (word === spelling ? echo : '') + closedEcho + result.slice(1));
}

export function toKoreanMakeName(name = '') {
    return name.replace(/[A-Za-z]+/g, encodeWord);
}

export function fromKoreanMakeName(name = '') {
    return name.replace(/[가-힣]+/g, original => {
        const word = linkLiquid(original);
        let echoes = 0;
        let final = 0;
        while (echoes + 1 < word.length) {
            const code = word.charCodeAt(echoes + 1);
            const coda = finalIndex(code);
            if (!reservedEchoes.has(String.fromCharCode(code - coda))) break;
            echoes++;
            final = coda;
        }
        if (echoes > 2) return original;
        const letters = String.fromCharCode(word.charCodeAt(0) + final) + word.slice(1 + echoes);
        let spelling = '';
        for (const syllable of letters) {
            if (reverseSingles.has(syllable)) {
                spelling += isolatedConsonant(reverseSingles.get(syllable), hasVowel(spelling.at(-1)));
                continue;
            }
            const code = syllable.charCodeAt(0);
            const final = finalIndex(code);
            let stem = reverseStems.get(String.fromCharCode(code - final));
            if (!stem || (final && !finalSpellings[final])) return original;
            if (hasVowel(spelling.at(-1)) && stem.startsWith('l')) stem = 'r' + stem.slice(1);
            spelling += stem + (finalSpellings[final] ?? '');
        }
        if (echoes === 1) return spelling.toUpperCase();
        return echoes === 2 ? spelling : titleCase(spelling);
    });
}
