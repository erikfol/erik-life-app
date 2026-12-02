// The school's lunch menu, shown read-only on the calendar for reference. Each month is loaded from a link to the
// school's FD MealPlanner menu: the calendar page (fdmealplanner.com/pages/calendar/?tenantId=…&mealPeriodId=2, month
// picked in the dialog) or a month's printout (pages/menuPrintout/?…&monthId=10&year=2026). Those pages fill themselves
// in from FD MealPlanner's menu API, which this calls directly (no sign-in needed); only each day's dish names are kept,
// in inputs/kid-lunches/school-menu.json.
import { readTracked, writeTracked } from '../../shared/js/fileguard.js';
import { DIR } from './store.js';

export const PATH = `${DIR}/school-menu.json`;
const API = 'https://apiservicelocatorstenant.fdmealplanner.com/api/v1/data-locator-webapi';

let menu = { months: {} }; // { months: { 'YYYY-MM': { url, loaded, days: { date: { closed } | { items: [{ name, main }] } } } } }

export const months = () => menu.months;

/** The school's menu for a day: { closed: true }, { items: [{ name, main }] }, or null if no month covers it. */
export const dayMenu = date => menu.months[date.slice(0, 7)]?.days[date] || null;

export async function load() {
    const text = await readTracked(PATH);
    menu = text ? JSON.parse(text) : { months: {} };
    menu.months ||= {};
}

async function save() {
    await writeTracked(PATH, JSON.stringify(menu, null, 2));
}

const pad = n => String(n).padStart(2, '0');
export const monthLabel = ym => new Date(+ym.slice(0, 4), +ym.slice(5) - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

/** The menu link's settings, or an error saying what's wrong with it. Either FD MealPlanner page works: the calendar
 *  (no month in the link; `ym` comes from the dialog) or the menu printout (the month is in the link). */
function readLink(link) {
    let url;
    try {
        url = new URL(link.trim());
    } catch {
        throw new Error("That doesn't look like a link. Copy the whole address of the menu page and paste it here.");
    }
    if (!/(^|\.)fdmealplanner\.com$/.test(url.hostname)) throw new Error('That link is not an FD MealPlanner menu (fdmealplanner.com).');
    const p = url.searchParams;
    const need = ['tenantId', 'accountId', 'locationId', 'mealPeriodId'];
    const missing = need.filter(k => !/^\d+$/.test(p.get(k) || ''));
    if (missing.length) throw new Error(missing.length === 1 && missing[0] === 'mealPeriodId'
        ? 'That link doesn\'t say which meal it is. On the menu site, pick Lunch first, then copy the link.'
        : `That link is missing part of what says which menu it is (${missing.join(', ')}). Copy the link of the menu calendar page.`);
    let ym = null;
    if (/^\d+$/.test(p.get('monthId') || '') && /^\d{4}$/.test(p.get('year') || '')) {
        const month = +p.get('monthId');
        if (month < 1 || month > 12) throw new Error('That link has a month that doesn\'t exist.');
        ym = `${p.get('year')}-${pad(month)}`;
    }
    return { p, ym };
}

/** The month a menu link is for ('YYYY-MM'), or null if it doesn't say (the calendar page) or isn't a menu link. */
export function linkMonth(link) {
    try {
        return readLink(link).ym;
    } catch {
        return null;
    }
}

/** A day's dishes as the printout lists them: main dishes first, then the sides, each in menu order. The menu site used
 *  to send them in menuRecipiesData; since late 2026 that's empty and they're in allMenuRecipes (with the dishes not on
 *  the menu that day marked isShowOnMenu 0). */
function dishes(day) {
    const old = day.menuRecipiesData || [];
    const list = old.length
        ? old.map(r => ({ r, name: r.componentEnglishName, main: String(r.isEntreeType) === '1', seq: +r.sequenceNumber || 0 }))
        : (day.allMenuRecipes || []).map((r, i) => ({ r, name: r.englishAlternateName, main: r.category === 'Entree', seq: i }));
    return list
        .filter(({ r }) => String(r.isShowOnMenu) === '1')
        .map(({ r, name, main, seq }) => ({ name: String(name || r.componentName || '').trim(), main, seq }))
        .filter(r => r.name)
        .sort((a, b) => (b.main - a.main) || (a.seq - b.seq))
        .map(({ name, main }) => ({ name, main }));
}

/** Load (or reload) a month of the menu. The month comes from the link if it says one, else from `pick` ('YYYY-MM').
 *  Returns { ym, days } (days = school days with a menu). */
export async function loadMonth(link, pick) {
    const { p, ym: fromLink } = readLink(link);
    const ym = fromLink || pick;
    if (!/^\d{4}-\d\d$/.test(ym || '')) throw new Error('Pick which month to load.');
    const year = +ym.slice(0, 4);
    const month = +ym.slice(5);
    const last = new Date(year, month, 0).getDate();
    const query = new URLSearchParams({
        tenantId: p.get('tenantId'),
        accountId: p.get('accountId'),
        locationId: p.get('locationId'),
        mealPeriodId: p.get('mealPeriodId'),
        menuId: /^\d+$/.test(p.get('menuId') || '') ? p.get('menuId') : '0',
        monthId: month,
        startDate: `${year}/${pad(month)}/01`,
        endDate: `${year}/${pad(month)}/${last}`,
        timeOffset: new Date().getTimezoneOffset(),
    });
    let data;
    try {
        const res = await fetch(`${API}/${p.get('tenantId')}/meals?${query}`);
        if (!res.ok) throw new Error(`the menu site answered ${res.status}`);
        data = await res.json();
    } catch (err) {
        throw new Error(`Couldn't load the menu (${err.message}). Check the internet connection and try again.`);
    }
    const days = {};
    for (const d of data.result || []) {
        const date = String(d.strMenuForDate || '').slice(0, 10);
        if (!date.startsWith(ym)) continue;
        if (d.isLocationClosed) days[date] = { closed: true };
        else {
            const items = dishes(d);
            if (items.length) days[date] = { items };
        }
    }
    if (!Object.keys(days).length) throw new Error(`The school hasn't posted a menu for ${monthLabel(ym)} yet.`);
    await change(ym, { url: link.trim(), loaded: new Date().toISOString(), days });
    return { ym, days: Object.values(days).filter(d => d.items).length };
}

export const removeMonth = ym => change(ym, null);

/** Replace (or with null remove) a month and save; if the save fails, the month goes back to how it was. */
async function change(ym, month) {
    const before = menu.months[ym];
    if (month) menu.months[ym] = month;
    else delete menu.months[ym];
    try {
        await save();
    } catch (err) {
        if (before) menu.months[ym] = before;
        else delete menu.months[ym];
        throw err;
    }
}
