import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import test from 'node:test';
import BannerTemplate from './banner-template.js';

const december = new Date(2026, 11, 1);

test('December 2026 replaces the login-only NetHack link for all visitors', () => {
    const banner = new BannerTemplate();
    for (const user of [null, 'player']) {
        for (const date of [december, new Date(2026, 11, 31, 23, 59, 59)]) {
            const html = banner.getBannerHeader('ko', user, date);
            assert.match(html, /CNC 2nd Anniversary Tournament 결과 보기[\s\S]*>\[돌 미제라블\] No.3 - 한 턴 반씩/);
            assert.doesNotMatch(html, /webtiles\.nethack\.live/);
        }
        for (const date of [new Date(2026, 10, 30, 23, 59, 59), new Date(2027, 0, 1), new Date(2027, 11, 1)]) {
            const html = banner.getBannerHeader('en', user, date);
            assert.match(html, /CNC 2nd Anniversary Tournament Results/);
            assert.doesNotMatch(html, /1op0y8MZAMg|dol-miserables/);
            assert.equal(html.includes('webtiles.nethack.live'), Boolean(user));
        }
    }
});

test('login and locale changes keep the selected scene', t => {
    const banner = new BannerTemplate();
    const random = t.mock.method(Math, 'random', () => 0);
    const guest = banner.getBannerHeader('ko', null, december);
    random.mock.mockImplementation(() => 0.99);
    const loggedIn = banner.getBannerHeader('en', 'player', december);
    assert.match(loggedIn, />\[Dol Misérables\] No.3 - A Turn and a Half/);
    assert.equal(guest.match(/\/ko\/(\d+)\.webp/)[1], loggedIn.match(/\/en\/(\d+)\.webp/)[1]);
});

test('each localized thumbnail and title link to the corresponding scene on YouTube', t => {
    const count = 22;
    let index;
    t.mock.method(Math, 'random', () => (index + 0.5) / count);
    for (const locale of ['ko', 'en']) {
        const files = new Set(readdirSync(new URL('./images/dol-miserables/' + locale + '/', import.meta.url)));
        assert.equal(files.size, count);
        for (index = 0; index < count; index++) {
            const html = new BannerTemplate().getBannerHeader(locale, null, december);
            const [, language, start] = html.match(/\/dol-miserables\/(\w+)\/(\d+)\.webp/);
            assert.equal(language, locale);
            assert.ok(files.delete(start + '.webp'));
            const link = 'href="https://www.youtube.com/watch?v=1op0y8MZAMg&amp;t=' + start + 's"';
            assert.equal(html.split(link).length - 1, 2);
        }
    }
});
