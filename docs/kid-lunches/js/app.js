// Kid Lunches: a week/month calendar like the Dinner Planner's, with a lunch box for each kid on every day, and Past days:
// one kid's lunches (or every kid's) over the last school days. Each part of the box (store.COMPARTMENTS) only takes the items listed for
// it in ✎ Box, one set of lists for every kid. Uses the same folder as Bills Etc (the browser remembers it for the whole
// site); the data lives in inputs/kid-lunches/ (js/store.js).
import * as fs from '../../shared/js/fs.js';
import { esc, toast } from '../../shared/js/util.js';
import { refreshStatus, askForFolder } from '../../shared/js/folder.js';
import * as store from './store.js';
import * as school from './school.js';

// School days only: weeks run Monday to Friday, and Saturday and Sunday aren't shown.
const WEEK_START = 1;
const SCHOOL_DAYS = 5;
const PAST_DAYS = 10; // how many school days Past days shows to start
const PAST_MAX = 200;

const state = {
    kids: [],
    items: {},
    days: {},
    view: 'week',
    cursor: new Date(),
    pastKid: null, // whose lunches Past days shows: a kid, ALL_KIDS, or the first kid when not picked
    pastCount: PAST_DAYS,
};

// ---------- utilities ----------

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const dateKey = store.localDate;
function parseKey(k) {
    const [y, m, d] = k.split('-').map(Number);
    return new Date(y, m - 1, d);
}
function addDays(d, n) {
    const r = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    r.setDate(r.getDate() + n);
    return r;
}
const startOfWeek = d => addDays(d, -((d.getDay() - WEEK_START + 7) % 7));
// On a Saturday or Sunday, the school week ahead.
const schoolWeek = d => startOfWeek(d.getDay() === 0 || d.getDay() === 6 ? addDays(d, 2) : d);
const schoolDays = start => Array.from({ length: SCHOOL_DAYS }, (_, i) => addDays(start, i));
const isSchoolDay = d => (d.getDay() - WEEK_START + 7) % 7 < SCHOOL_DAYS;
/** The last `n` school days up to today (at the weekend, up to Friday), oldest first. */
function pastDays(n) {
    const days = [];
    for (let d = addDays(new Date(), 0); days.length < n; d = addDays(d, -1)) if (isSchoolDay(d)) days.push(d);
    return days.reverse();
}
const todayKey = () => dateKey(new Date());
const fmt = (d, opts) => d.toLocaleDateString(undefined, opts);
const daysBetween = (a, b) => Math.round((parseKey(b) - parseKey(a)) / 86400000);
const kidClass = i => `k${i % 4}`; // each kid's color

/** Wrap an event handler so a failed save shows what went wrong. */
const guard = fn => async (...args) => {
    try {
        await fn(...args);
    } catch (err) {
        console.error(err);
        toast(err.message, 'bad');
    }
};

function reload() {
    ({ kids: state.kids, items: state.items, days: state.days } = store.data());
    renderCalendar();
}

// ---------- calendar ----------

/** "Dec 7 – 11, 2026", "Nov 30 – Dec 4, 2026", "Dec 29, 2026 – Jan 9, 2027". */
function rangeTitle(start, end) {
    if (dateKey(start) === dateKey(end)) return fmt(end, { month: 'short', day: 'numeric', year: 'numeric' });
    const sameYear = start.getFullYear() === end.getFullYear();
    const sameMonth = sameYear && start.getMonth() === end.getMonth();
    return `${fmt(start, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })} – `
        + `${fmt(end, sameMonth ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}, ${end.getFullYear()}`;
}

const ALL_KIDS = '*'; // Past days showing every kid's lunches
const pastKid = () => ((state.pastKid === ALL_KIDS && state.kids.length > 1) || state.kids.includes(state.pastKid) ? state.pastKid : state.kids[0]);

function renderCalendar() {
    const cal = $('#calendar');
    const today = todayKey();
    $$('.view-btn').forEach(b => b.classList.toggle('active', b.dataset.view === state.view));
    $$('.week-only').forEach(el => (el.hidden = state.view !== 'week'));
    $$('.past-only').forEach(el => (el.hidden = state.view !== 'past'));
    $('#cal-nav').hidden = state.view === 'past'; // Past days always ends today
    $('#no-kids').hidden = state.kids.length > 0;

    let days;
    let kids = state.kids.map((kid, i) => ({ kid, i }));
    let blanks = 0;
    if (state.view === 'past') {
        // One kid's lunches (or every kid's) on the last school days, oldest first, each weekday in its own column as in
        // Week.
        const kid = pastKid();
        const all = kid === ALL_KIDS;
        if (!all) kids = kids.filter(k => k.kid === kid);
        const kidBtn = (cls, id, label, on) => `<button type="button" class="btn past-kid ${cls}${on ? ' active' : ''}" data-past-kid="${id}" aria-pressed="${on}">${label}</button>`;
        $('#past-kids').innerHTML = state.kids.map((k, i) => kidBtn(kidClass(i), i, esc(k), k === kid)).join('')
            + (state.kids.length > 1 ? kidBtn('all', 'all', state.kids.length === 2 ? 'Both' : 'All', all) : '');
        days = pastDays(state.pastCount);
        blanks = (days[0].getDay() - WEEK_START + 7) % 7;
        $('#cal-title').textContent = rangeTitle(days[0], days.at(-1));
        cal.className = `cal-week cal-past${all ? '' : ' one-kid'}`;
    } else if (state.view === 'week') {
        const start = schoolWeek(state.cursor);
        days = schoolDays(start);
        $('#cal-title').textContent = rangeTitle(start, days.at(-1));
        cal.className = 'cal-week';
    } else {
        const first = new Date(state.cursor.getFullYear(), state.cursor.getMonth(), 1);
        const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
        days = [];
        for (let w = schoolWeek(first); w <= last; w = addDays(w, 7)) days.push(...schoolDays(w));
        $('#cal-title').textContent = fmt(first, { month: 'long', year: 'numeric' });
        cal.className = 'cal-month';
    }

    const dowHeader = state.view === 'month'
        ? days.slice(0, SCHOOL_DAYS).map(d => `<div class="cal-dow">${fmt(d, { weekday: 'short' })}</div>`).join('')
        : '';

    cal.innerHTML = dowHeader + '<div class="day-blank" aria-hidden="true"></div>'.repeat(blanks) + days.map(d => {
        const key = dateKey(d);
        const e = state.days[key] || {};
        const classes = ['day'];
        if (key === today) classes.push('today');
        if (key < today) classes.push('past');
        if (state.view === 'month' && d.getMonth() !== state.cursor.getMonth()) classes.push('other-month');

        const label = state.view === 'week' ? `${fmt(d, { weekday: 'short' })} ${d.getDate()}`
            : state.view === 'past' ? fmt(d, { weekday: 'short', month: 'short', day: 'numeric' }) : d.getDate();
        const badge = key === today ? '<span class="badge">Today</span>' : '';

        // Week (and Past days, for its kid or every kid): each kid, with a small lunch box once something's in it.
        // Month: only the kids with a lunch, as text.
        const body = kids.map(({ kid, i }) => {
            const lunch = e[kid];
            const head = `<span class="kid-lunch ${kidClass(i)}"><span class="kid">${esc(kid)}</span>`;
            if (state.view === 'month') {
                const items = lunch && store.COMPARTMENTS.flatMap(c => (lunch[c.id] || []).map(n => {
                    const e = store.eatenInfo(store.eatenOf(lunch, c.id, n));
                    return e ? `${e.mark} ${n}` : n;
                })).join(', ');
                return lunch ? `${head}<span class="lunch">${esc(items || lunch.note)}</span></span>` : '';
            }
            if (!lunch) return `${head}<span class="empty">${key < today ? '—' : '+ Add lunch'}</span></span>`;
            const box = hasItems(lunch) ? miniBox(lunch, key) : '';
            return `${head}${box}${lunch.note ? `<span class="meal-note">${esc(lunch.note)}</span>` : ''}</span>`;
        }).join('');
        // From the day itself on, a way to mark what came back eaten.
        const eaten = state.view !== 'month' && key <= today && kids.some(({ kid }) => hasItems(e[kid]))
            ? `<button type="button" class="eaten-btn" data-eaten="${key}" title="Mark what they ate of their lunch">🍽 What they ate</button>` : '';
        return `<div role="button" tabindex="0" class="${classes.join(' ')}" data-date="${key}"><span class="date"><span>${label}</span>${badge}</span>${body}${schoolLunch(key)}${eaten}</div>`;
    }).join('');
}

/** The school's lunch that day, read-only, from 🏫 School menu: in week view the first main dish and then the rest; in
 *  month view just the first. */
function schoolLunch(date, wide = false) {
    const m = school.dayMenu(date);
    if (!m) return '';
    const tag = wide ? 'div' : 'span';
    if (state.view === 'month' && !wide) {
        return `<span class="school" title="${m.closed ? 'School closed' : `School lunch: ${esc(m.items.map(i => i.name).join(', '))}`}">`
            + `<span class="school-main">🏫 ${m.closed ? 'Closed' : esc(m.items[0].name)}</span></span>`;
    }
    if (m.closed) return `<${tag} class="school"><span class="school-name">🏫 School</span><span class="school-main">Closed</span></${tag}>`;
    const [first, ...rest] = m.items;
    return `<${tag} class="school" title="From the school's menu"><span class="school-name">🏫 School lunch</span><span class="school-main">${esc(first.name)}</span>`
        + `${rest.length ? `<span class="school-rest">${rest.map(i => esc(i.name)).join(' · ')}</span>` : ''}</${tag}>`;
}

/** A kid's lunch as markup, `part(c)` giving each part's: the main entree on its own, above the box's tray. */
const boxHtml = (part, cls = '', tag = 'div') => `<${tag} class="box ${cls}">${store.COMPARTMENTS.filter(c => !c.tray).map(part).join('')}`
    + `<${tag} class="tray">${store.COMPARTMENTS.filter(c => c.tray).map(part).join('')}</${tag}></${tag}>`;

// A main entree every kid can pick, instead of a packed one: they eat what the school serves that day.
const SCHOOL_LUNCH = 'School lunch';
const isSchoolLunch = name => store.sameName(name, SCHOOL_LUNCH);

/** Whether a kid's lunch has anything in the box (not just a note). */
const hasItems = lunch => !!lunch && store.COMPARTMENTS.some(c => lunch[c.id]);

/** A kid's lunch drawn as the box, each item in its part with what they ate of it (✓ ½ ✗); School lunch says what the
 *  school is serving. */
const miniBox = (lunch, date) => boxHtml(c => `<span class="comp ${c.id}" title="${esc(c.name)}">${(lunch[c.id] || []).map(n => {
    const e = store.eatenInfo(store.eatenOf(lunch, c.id, n));
    const mark = e ? `<span class="mark ${e.id}" title="${esc(e.label)}">${e.mark}</span>` : '';
    let label = esc(n);
    if (isSchoolLunch(n)) {
        const dish = school.dayMenu(date)?.items?.[0]?.name;
        label = `🏫 ${esc(SCHOOL_LUNCH)}${dish ? `<span class="school-dish">${esc(dish)}</span>` : ''}`;
    }
    return `<span class="item${e ? ` ate-${e.id}` : ''}">${mark}${label}</span>`;
}).join('')}</span>`, 'mini', 'span');

function shiftCursor(dir) {
    const c = state.cursor;
    state.cursor = state.view === 'week' ? addDays(c, 7 * dir) : new Date(c.getFullYear(), c.getMonth() + dir, 1);
    renderCalendar();
}

// ---------- day dialog ----------

const itemChip = (name, on, isNew = false) => `<button type="button" class="chip ${on ? 'active' : ''}${isSchoolLunch(name) ? ' school-pick' : ''}"`
    + ` data-item="${esc(name)}" aria-pressed="${on}"${isNew ? ' data-new' : ''}>${isSchoolLunch(name) ? '🏫 ' : ''}${esc(name)}</button>`;

/** A kid's lunch box to build: each part offers the items listed for it in ✎ Box (plus any saved on this day that have
 *  since left the list) as chips to click on or off, and takes a new item typed below them. The main entree also offers
 *  School lunch first, unless the school is closed that day. */
function buildBox(lunch, date) {
    lunch ||= {};
    return boxHtml(c => {
        const list = state.items[c.id];
        const picked = lunch[c.id] || [];
        let names = [...list, ...picked.filter(p => !list.some(n => store.sameName(n, p)))];
        if (c.id === 'main') {
            const schoolPicked = picked.some(isSchoolLunch);
            names = names.filter(n => !isSchoolLunch(n));
            if (schoolPicked || !school.dayMenu(date)?.closed) names.unshift(SCHOOL_LUNCH);
        }
        return `<div class="comp ${c.id}" data-comp="${c.id}">
            <span class="comp-name">${esc(c.name)}</span>
            <span class="comp-items">${names.map(n => itemChip(n, picked.some(p => store.sameName(p, n)))).join('')}</span>
            <input class="new-item" maxlength="60" placeholder="+ New…" aria-label="New item for the ${esc(c.name.toLowerCase())}">
        </div>`;
    });
}

function openDay(date) {
    if (!state.kids.length) return openKids();
    const e = state.days[date] || {};
    const form = $('#day-form');
    form.dataset.date = date;
    $('#day-dialog-title').textContent = fmt(parseKey(date), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    $('#day-school').innerHTML = schoolLunch(date, true);
    $('#day-eaten').hidden = date > todayKey(); // what they ate, from the day itself on
    $('#kid-fields').innerHTML = state.kids.map((kid, i) => `<fieldset class="kid-field ${kidClass(i)}" data-kid="${i}">
            <legend>${esc(kid)}</legend>
            ${buildBox(e[kid], date)}
            <input class="kid-note" maxlength="200" aria-label="${esc(kid)}'s note" placeholder="Note (e.g. buying lunch, field trip)">
        </fieldset>`).join('');
    state.kids.forEach((kid, i) => { $(`.kid-field[data-kid="${i}"] .kid-note`, form).value = e[kid]?.note || ''; });
    $('#day-dialog').showModal();
}

/** The parts of the box an item already belongs to: on its list in ✎ Box, or typed in as new in this dialog (for any
 *  kid). */
function homesOf(name) {
    return store.COMPARTMENTS.filter(c => state.items[c.id].some(n => store.sameName(n, name))
        || $$(`#kid-fields [data-comp="${c.id}"] .chip[data-new]`).some(b => store.sameName(b.dataset.item, name)));
}

/** Put the item typed below a part into it. False (with a message) when it belongs in a different part. */
function addTyped(input) {
    const name = input.value.trim();
    if (!name) return true;
    const comp = input.closest('[data-comp]');
    const existing = $$('.chip', comp).find(b => store.sameName(b.dataset.item, name));
    if (existing) {
        pickChip(existing, true);
    } else {
        const homes = isSchoolLunch(name) ? store.COMPARTMENTS.filter(c => c.id === 'main' && c.id !== comp.dataset.comp)
            : homesOf(name).filter(c => c.id !== comp.dataset.comp);
        if (homes.length) {
            const listed = state.items[homes[0].id].find(n => store.sameName(n, name)) || name;
            toast(`${listed} goes in the ${homes.map(c => c.name.toLowerCase()).join(' or the ')} of the box. To change that, use ✎ Box.`, 'bad');
            input.select();
            return false;
        }
        // A new item for this part of the box (it joins the box's list when the day is saved).
        $('.comp-items', comp).insertAdjacentHTML('beforeend', itemChip(name, true, true));
    }
    input.value = '';
    return true;
}

/** Pick an item on or off. Suggested picks are marked so ✨ Suggest can swap them; anything picked by hand stays. */
function setChip(chip, on, suggested = false) {
    chip.classList.toggle('active', on);
    chip.setAttribute('aria-pressed', on);
    chip.toggleAttribute('data-suggested', on && suggested);
}

/** Pick an item on or off by hand. In the main entree, School lunch takes the place of a packed entree and the other
 *  way round. */
function pickChip(chip, on) {
    setChip(chip, on);
    const main = chip.closest('[data-comp="main"]');
    if (!on || !main) return;
    const buying = isSchoolLunch(chip.dataset.item);
    $$('.chip.active', main).filter(b => b !== chip && (buying || isSchoolLunch(b.dataset.item))).forEach(b => setChip(b, false));
}

// ---------- suggestions ----------

/** How many days this kid has had an item (in any part), and how far the nearest of those days is from `date`. */
function itemHistory(kid, item, date) {
    let count = 0;
    let near = null;
    for (const [d, e] of Object.entries(state.days)) {
        const lunch = e[kid];
        if (d === date || !lunch || !store.COMPARTMENTS.some(c => (lunch[c.id] || []).some(n => store.sameName(n, item)))) continue;
        count++;
        const gap = Math.abs(daysBetween(d, date));
        if (near === null || gap < near) near = gap;
    }
    return { count, near };
}

const MAX_COMBOS = 20000; // more ways to fill a box than this and the parts are picked one at a time instead

/** A random pick from [{ w, … }], each as likely as its weight. */
function weightedPick(list) {
    let x = Math.random() * list.reduce((s, o) => s + o.w, 0);
    for (const o of list) if ((x -= o.w) <= 0) return o;
    return list.at(-1);
}

/** Picks for some parts of one kid's box, { part id: item }. Each of `parts` is { id, options, previous }; `taken` is
 *  what's already in the box's other parts, since the same item never goes in two parts of one box. Each item weighs
 *  mostly by how long it's been since the kid had it (days around this one, planned days count too), a little more for
 *  what they've had a lot, and much less for the part's previous pick, so pressing again gives something else. */
function pickParts(kid, date, parts, taken = []) {
    const base = new Map();
    const weight = (p, name) => {
        const key = name.toLowerCase();
        if (!base.has(key)) {
            const { count, near } = itemHistory(kid, name, date);
            base.set(key, (near === null ? 1 : Math.max(0.02, Math.min(1, near / 7) ** 2)) * (1 + Math.min(count, 10) / 10));
        }
        return base.get(key) * (p.options.length > 1 && (p.previous || []).some(n => store.sameName(n, name)) ? 0.05 : 1);
    };
    // Every way to fill the parts without repeating an item, weighted by its items, then one picked at random. Picking
    // the whole box at once matters when parts share items (Strawberry in two parts): one at a time, the first part
    // would keep taking the shared item and leave the other part the same leftover every day.
    let combos = [{ picks: {}, used: new Set(taken.map(n => n.toLowerCase())), w: 1 }];
    for (const p of parts) {
        const next = [];
        for (const combo of combos) {
            const options = p.options.filter(n => !combo.used.has(n.toLowerCase()));
            if (!options.length) next.push(combo);
            for (const n of options) {
                next.push({ picks: { ...combo.picks, [p.id]: n }, used: new Set([...combo.used, n.toLowerCase()]), w: combo.w * weight(p, n) });
            }
        }
        combos = next;
        if (combos.length > MAX_COMBOS) return pickPartsOneByOne(parts, taken, weight);
    }
    const most = Math.max(...combos.map(c => Object.keys(c.picks).length)); // fill every part that can be filled
    return weightedPick(combos.filter(c => Object.keys(c.picks).length === most)).picks;
}

/** The same, one part at a time (fewest choices first), for boxes with very long lists. */
function pickPartsOneByOne(parts, taken, weight) {
    const used = new Set(taken.map(n => n.toLowerCase()));
    const picks = {};
    for (const p of [...parts].sort((a, b) => a.options.length - b.options.length)) {
        const options = p.options.filter(n => !used.has(n.toLowerCase()));
        if (!options.length) continue;
        picks[p.id] = weightedPick(options.map(name => ({ name, w: weight(p, name) }))).name;
        used.add(picks[p.id].toLowerCase());
    }
    return picks;
}

/** ✨ Suggest: one item in every part of each kid's box that wasn't picked by hand (if every part was, all of them get
 *  new picks). */
function suggestDay() {
    const form = $('#day-form');
    const date = form.dataset.date;
    let filled = 0;
    for (const field of $$('.kid-field', form)) {
        const kid = state.kids[field.dataset.kid];
        const parts = store.COMPARTMENTS.map(c => {
            const chips = $$(`[data-comp="${c.id}"] .chip`, field);
            const active = chips.filter(b => b.classList.contains('active'));
            return {
                id: c.id,
                chips,
                byHand: active.some(b => !b.hasAttribute('data-suggested')),
                schoolLunch: active.some(b => isSchoolLunch(b.dataset.item)), // only ever picked by hand, and it stays
                previous: active.map(b => b.dataset.item),
                // the part's list in ✎ Box, plus anything typed in as new while this dialog is open
                options: chips.filter(b => !isSchoolLunch(b.dataset.item)
                    && (b.hasAttribute('data-new') || state.items[c.id].some(n => store.sameName(n, b.dataset.item)))).map(b => b.dataset.item),
            };
        });
        let open = parts.filter(p => !p.byHand && p.options.length);
        if (!open.length) open = parts.filter(p => p.options.length && !p.schoolLunch);
        const picks = pickParts(kid, date, open, parts.filter(p => !open.includes(p)).flatMap(p => p.previous));
        for (const p of open) {
            p.chips.forEach(b => setChip(b, false));
            if (picks[p.id]) setChip(p.chips.find(b => b.dataset.item === picks[p.id]), true, true);
        }
        filled += Object.keys(picks).length;
    }
    if (!filled) toast('Nothing to suggest yet. Add what can go in each part with ✎ Box.');
}

/** ✨ Fill empty days: a suggested lunch for every kid without one on the days left in the week shown (not on days the
 *  school menu says the school is closed). */
async function fillWeek() {
    const today = todayKey();
    const parts = store.COMPARTMENTS.map(c => ({ id: c.id, options: state.items[c.id].filter(n => !isSchoolLunch(n)) }));
    let count = 0;
    try {
        for (const d of schoolDays(schoolWeek(state.cursor))) {
            const date = dateKey(d);
            if (date < today || school.dayMenu(date)?.closed) continue; // no school, no lunch to pack
            const day = { ...state.days[date] };
            let packed = 0;
            for (const kid of state.kids) {
                if (day[kid]) continue; // anything there already (even just a note) stays as it is
                const picks = pickParts(kid, date, parts);
                if (!Object.keys(picks).length) continue;
                day[kid] = Object.fromEntries(Object.entries(picks).map(([id, item]) => [id, [item]]));
                packed++;
            }
            if (!packed) continue;
            await store.setDay(date, day); // state.days is the store's, so later days see it
            count += packed;
        }
    } finally {
        reload();
    }
    if (count) toast(`Packed ${count} lunch${count > 1 ? 'es' : ''}`);
    else toast(state.kids.length && store.COMPARTMENTS.some(c => state.items[c.id].length)
        ? 'Every day left this week already has a lunch for each kid'
        : 'Nothing to pack yet. Add the kids and what goes in each part (✎ Kids, ✎ Box).');
}

/** Save the day dialog; false when an item typed in can't go where it was typed. What they ate stays marked for the
 *  items still in the lunch. */
async function saveDayForm() {
    const form = $('#day-form');
    if (!$$('.new-item', form).every(addTyped)) return false; // typed but not added with Enter yet
    const saved = state.days[form.dataset.date] || {};
    const lunches = {};
    const newItems = {};
    for (const field of $$('.kid-field', form)) {
        const kid = state.kids[field.dataset.kid];
        const chips = (c, sel) => $$(`[data-comp="${c.id}"] .chip${sel}`, field).map(b => b.dataset.item);
        lunches[kid] = { note: $('.kid-note', field).value, ate: saved[kid]?.ate };
        for (const c of store.COMPARTMENTS) {
            lunches[kid][c.id] = chips(c, '.active');
            (newItems[c.id] ||= []).push(...chips(c, '[data-new]'));
        }
    }
    await store.setDay(form.dataset.date, lunches, newItems);
    $('#day-dialog').close();
    reload();
    return true;
}

async function saveDay(ev) {
    ev.preventDefault();
    await saveDayForm();
}

/** 🍽 What they ate, from the day dialog: saves the lunch as it is, then marks it. */
async function eatenFromDay() {
    const date = $('#day-form').dataset.date;
    if (await saveDayForm()) openEaten(date);
}

async function clearDay() {
    await store.setDay($('#day-form').dataset.date, {});
    $('#day-dialog').close();
    reload();
}

// ---------- what they ate ----------

/** One item of a kid's lunch with its marks: ✓ ate it, ½ some, ✗ didn't eat. */
function eatRow(lunch, c, item) {
    const now = store.eatenOf(lunch, c.id, item);
    return `<div class="eat-row" data-part="${c.id}" data-item="${esc(item)}">
        <span class="eat-item"><span class="eat-part">${esc(c.name)}</span>${isSchoolLunch(item) ? '🏫 ' : ''}${esc(item)}</span>
        <span class="btn-group">${store.EATEN.map(e => `<button type="button" class="btn small eat-mark ${e.id}${now === e.id ? ' active' : ''}"`
            + ` data-mark="${e.id}" aria-pressed="${now === e.id}">${e.mark} ${esc(e.label)}</button>`).join('')}</span>
    </div>`;
}

/** Mark what each kid ate of that day's lunch, item by item. */
function openEaten(date) {
    const e = state.days[date] || {};
    const kids = state.kids.map((kid, i) => ({ kid, i, lunch: e[kid] })).filter(k => hasItems(k.lunch));
    if (!kids.length) return toast('Nothing was packed that day.');
    const form = $('#eaten-form');
    form.dataset.date = date;
    $('#eaten-title').textContent = `What they ate · ${fmt(parseKey(date), { weekday: 'long', month: 'long', day: 'numeric' })}`;
    $('#eaten-kids').innerHTML = kids.map(({ kid, i, lunch }) => `<fieldset class="kid-field ${kidClass(i)}" data-kid="${i}">
            <legend>${esc(kid)}</legend>
            <div><button type="button" class="btn small" data-all-ate>✓ Ate it all</button></div>
            ${store.COMPARTMENTS.flatMap(c => (lunch[c.id] || []).map(item => eatRow(lunch, c, item))).join('')}
            ${lunch.note ? `<p class="hint">Note: ${esc(lunch.note)}</p>` : ''}
        </fieldset>`).join('');
    $('#eaten-dialog').showModal();
}

/** Mark an item (or clear it, `mark` null). */
function setMark(row, mark) {
    for (const b of $$('.eat-mark', row)) {
        const on = b.dataset.mark === mark;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', on);
    }
}

async function saveEaten(ev) {
    ev.preventDefault();
    const form = $('#eaten-form');
    const ate = {};
    for (const field of $$('.kid-field', form)) {
        const marks = ate[state.kids[field.dataset.kid]] = {};
        for (const row of $$('.eat-row', field)) {
            const on = $('.eat-mark.active', row);
            if (on) (marks[row.dataset.part] ||= {})[row.dataset.item] = on.dataset.mark;
        }
    }
    await store.setEaten(form.dataset.date, ate);
    $('#eaten-dialog').close();
    reload();
}

/** 📊 What they eat: for each kid, everything marked at least once, from what they eat most to least. ½ Some counts as
 *  half eaten. */
function openEats() {
    if (!state.kids.length) return openKids();
    const today = todayKey();
    $('#eats-kids').innerHTML = state.kids.map((kid, i) => {
        const tally = new Map();
        let packed = 0;
        let marked = 0;
        for (const [date, e] of Object.entries(state.days)) {
            const lunch = e[kid];
            if (date > today || !hasItems(lunch)) continue;
            packed++;
            if (lunch.ate) marked++;
            for (const c of store.COMPARTMENTS) {
                for (const item of lunch[c.id] || []) {
                    const mark = store.eatenOf(lunch, c.id, item);
                    if (!mark) continue;
                    const key = item.toLowerCase();
                    if (!tally.has(key)) tally.set(key, { item, yes: 0, some: 0, no: 0 });
                    tally.get(key)[mark]++;
                }
            }
        }
        const rows = [...tally.values()]
            .map(t => ({ ...t, n: t.yes + t.some + t.no }))
            .map(t => ({ ...t, eaten: (t.yes + t.some / 2) / t.n }))
            .sort((a, b) => b.eaten - a.eaten || b.n - a.n || a.item.localeCompare(b.item));
        const level = x => (x >= 0.75 ? 'good' : x >= 0.4 ? 'mid' : 'bad');
        const count = (n, id) => `<td class="count">${n ? `<span class="ate-${id}">${n}</span>` : '<span class="muted">–</span>'}</td>`;
        const table = rows.length ? `<div class="table-wrap"><table class="eats">
                <thead><tr><th>Item</th>${store.EATEN.map(e => `<th class="count" title="${esc(e.label)}">${e.mark}<span class="word"> ${esc(e.short)}</span></th>`).join('')}<th>Eaten</th></tr></thead>
                <tbody>${rows.map(r => `<tr>
                    <td>${isSchoolLunch(r.item) ? '🏫 ' : ''}${esc(r.item)}</td>
                    ${store.EATEN.map(e => count(r[e.id], e.id)).join('')}
                    <td class="eaten-cell"><span class="eaten-bar ${level(r.eaten)}"><span style="width:${Math.round(r.eaten * 100)}%"></span></span>${Math.round(r.eaten * 100)}%</td>
                </tr>`).join('')}</tbody>
            </table></div>`
            : '<p class="hint">Nothing marked yet.</p>';
        return `<fieldset class="kid-field ${kidClass(i)}">
            <legend>${esc(kid)}</legend>
            <p class="hint">Marked ${marked} of ${packed} lunch${packed === 1 ? '' : 'es'} so far.</p>
            ${table}
        </fieldset>`;
    }).join('');
    $('#eats-dialog').showModal();
}

// ---------- box dialog ----------

/** The one box every kid's lunch is built in: what can go in each part, one item per line. */
function openBox() {
    $('#box-items').innerHTML = boxHtml(c => `<label class="comp ${c.id}">
            <span class="comp-name">${esc(c.name)}</span>
            <textarea rows="${Math.min(12, Math.max(c.tray ? 4 : 3, state.items[c.id].length + 1))}" data-comp="${c.id}"
                aria-label="What goes in the ${esc(c.name.toLowerCase())}, one per line"></textarea>
        </label>`);
    for (const c of store.COMPARTMENTS) $(`#box-items textarea[data-comp="${c.id}"]`).value = state.items[c.id].join('\n');
    $('#box-dialog').showModal();
}

async function saveBox(ev) {
    ev.preventDefault();
    await store.setItems(Object.fromEntries($$('#box-items textarea').map(t => [t.dataset.comp, t.value.split('\n')])));
    $('#box-dialog').close();
    reload();
}

// ---------- school menu dialog ----------

function renderSchoolMonths() {
    const months = Object.entries(school.months()).sort(([a], [b]) => b.localeCompare(a));
    $('#school-months').innerHTML = months.length
        ? months.map(([ym, m]) => {
            const days = Object.values(m.days);
            const closed = days.filter(d => d.closed).length;
            return `<div class="backup-row">
                <span class="name"><span class="when">${esc(school.monthLabel(ym))}</span>
                    <span class="kind">· ${days.length - closed} school days${closed ? `, ${closed} closed` : ''} · loaded ${esc(new Date(m.loaded).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))}</span></span>
                <button type="button" class="btn small" data-school-reload="${ym}" title="Load this month again, in case the school changed its menu">↻ Reload</button>
                <button type="button" class="btn small danger" data-school-remove="${ym}">Remove</button>
            </div>`;
        }).join('')
        : '<p class="hint">No months loaded yet.</p>';
}

const monthOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** The months to pick from (3 back to 6 ahead of today, plus `want` if it's outside that), with `want` picked. */
function fillSchoolMonths(want) {
    const now = new Date();
    const yms = new Set(Array.from({ length: 10 }, (_, i) => monthOf(new Date(now.getFullYear(), now.getMonth() - 3 + i, 1))));
    yms.add(want);
    $('#school-month').innerHTML = [...yms].sort().map(ym => `<option value="${ym}"${ym === want ? ' selected' : ''}>${esc(school.monthLabel(ym))}</option>`).join('');
}

function openSchool() {
    renderSchoolMonths();
    fillSchoolMonths(monthOf(state.cursor)); // the month the calendar is showing
    $('#school-dialog').showModal();
    $('#school-url').focus();
}

/** Load a month from a pasted link, or load a loaded month again (its saved link and month). */
async function loadSchoolMonth(link, ym) {
    const btn = $('#school-go');
    btn.disabled = true;
    btn.textContent = 'Loading…';
    try {
        const { ym: loaded, days } = await school.loadMonth(link, ym);
        toast(`Loaded the school menu for ${school.monthLabel(loaded)}: ${days} school days`, 'ok');
        $('#school-url').value = '';
        renderSchoolMonths();
        renderCalendar();
    } finally {
        btn.disabled = false;
        btn.textContent = 'Load';
    }
}

// ---------- kids dialog ----------

/** One kid in the Kids dialog; `from` is the index of an existing kid (so renaming keeps their lunches), '' for a new one. */
function addKidRow(name = '', from = '') {
    const row = document.createElement('div');
    row.className = 'kid-row';
    row.dataset.from = from;
    row.innerHTML = `<input maxlength="40" aria-label="Name" placeholder="Name"><button type="button" class="btn small" aria-label="Remove" title="Remove this kid">✕</button>`;
    row.querySelector('input').value = name;
    row.querySelector('button').onclick = () => row.remove();
    $('#kid-rows').append(row);
    return row;
}

function openKids() {
    $('#kid-rows').innerHTML = '';
    state.kids.forEach((kid, i) => addKidRow(kid, String(i)));
    if (!state.kids.length) addKidRow();
    $('#kids-dialog').showModal();
}

async function saveKids(ev) {
    ev.preventDefault();
    const list = $$('#kid-rows .kid-row')
        .map(r => ({ from: r.dataset.from === '' ? null : state.kids[r.dataset.from], name: r.querySelector('input').value.trim() }))
        .filter(k => k.name);
    const kept = new Set(list.map(k => k.from));
    const losing = state.kids.filter(k => !kept.has(k) && Object.values(state.days).some(e => e[k]));
    if (losing.length && !confirm(`Remove ${losing.join(' and ')}? Their lunches are deleted too.`)) return;
    await store.setKids(list);
    $('#kids-dialog').close();
    reload();
}

// ---------- wiring ----------

function wire() {
    $('#cal-prev').onclick = () => shiftCursor(-1);
    $('#cal-next').onclick = () => shiftCursor(1);
    $('#cal-today').onclick = () => { state.cursor = new Date(); renderCalendar(); };
    $$('.view-btn').forEach(b => (b.onclick = () => {
        state.view = b.dataset.view;
        try { localStorage.setItem('kid-lunches-view', state.view); } catch { /* storage blocked */ }
        renderCalendar();
    }));
    $('#past-kids').onclick = ev => {
        const b = ev.target.closest('[data-past-kid]');
        if (!b) return;
        state.pastKid = b.dataset.pastKid === 'all' ? ALL_KIDS : state.kids[b.dataset.pastKid];
        try { localStorage.setItem('kid-lunches-past-kid', state.pastKid); } catch { /* storage blocked */ }
        renderCalendar();
    };
    $('#past-count').oninput = ev => {
        const n = Math.round(Number(ev.target.value));
        if (!(n >= 1)) return; // still typing
        state.pastCount = Math.min(n, PAST_MAX);
        renderCalendar();
    };
    $('#past-count').onchange = ev => { ev.target.value = state.pastCount; }; // the number of days shown
    $('#calendar').onclick = ev => {
        const eaten = ev.target.closest('[data-eaten]');
        if (eaten) return openEaten(eaten.dataset.eaten);
        const day = ev.target.closest('.day');
        if (day) openDay(day.dataset.date);
    };
    $('#calendar').onkeydown = ev => {
        if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.classList.contains('day')) {
            ev.preventDefault();
            openDay(ev.target.dataset.date);
        }
    };
    $('#day-form').onsubmit = guard(saveDay);
    $('#day-clear').onclick = guard(clearDay);
    $('#kid-fields').onclick = ev => {
        const chip = ev.target.closest('.chip');
        if (!chip) return;
        pickChip(chip, !chip.classList.contains('active'));
    };
    $('#day-suggest').onclick = suggestDay;
    $('#day-eaten').onclick = guard(eatenFromDay);
    $('#eaten-kids').onclick = ev => {
        const mark = ev.target.closest('.eat-mark');
        if (mark) return setMark(mark.closest('.eat-row'), mark.classList.contains('active') ? null : mark.dataset.mark);
        const all = ev.target.closest('[data-all-ate]');
        if (all) $$('.eat-row', all.closest('.kid-field')).forEach(row => setMark(row, 'yes'));
    };
    $('#eaten-form').onsubmit = guard(saveEaten);
    $('#open-eats').onclick = openEats;
    $('#fill-week').onclick = guard(fillWeek);
    $('#kid-fields').onkeydown = ev => {
        if (ev.key === 'Enter' && ev.target.classList.contains('new-item')) {
            ev.preventDefault(); // Enter adds the item instead of saving the day
            addTyped(ev.target);
        }
    };
    $('#open-box').onclick = openBox;
    $('#open-school').onclick = openSchool;
    $('#school-form').onsubmit = guard(async ev => {
        ev.preventDefault();
        if (!$('#school-url').value.trim()) return toast('Paste the link to the school menu first.', 'bad');
        await loadSchoolMonth($('#school-url').value, $('#school-month').value);
    });
    // A printout link says its month: show that one picked, since it's the one that loads.
    $('#school-url').oninput = () => {
        const ym = school.linkMonth($('#school-url').value);
        if (ym) fillSchoolMonths(ym);
    };
    $('#school-months').onclick = guard(async ev => {
        const reload = ev.target.closest('[data-school-reload]');
        if (reload) return loadSchoolMonth(school.months()[reload.dataset.schoolReload].url, reload.dataset.schoolReload);
        const remove = ev.target.closest('[data-school-remove]');
        if (!remove) return;
        await school.removeMonth(remove.dataset.schoolRemove);
        renderSchoolMonths();
        renderCalendar();
    });
    $('#box-form').onsubmit = guard(saveBox);
    $$('[data-open-kids]').forEach(b => (b.onclick = openKids));
    $('#add-kid').onclick = () => addKidRow().querySelector('input').focus();
    $('#kids-form').onsubmit = guard(saveKids);
    $('#app').addEventListener('click', ev => {
        if (ev.target.closest('[data-close]')) ev.target.closest('dialog').close();
    });
}

async function start() {
    const viewEl = $('#view');
    if (!fs.folder()) {
        $('#app').hidden = true;
        return askForFolder(viewEl, { what: 'Kid lunches', where: `${store.DIR}/`, onConnected: start });
    }
    viewEl.innerHTML = '<p class="muted">Loading…</p>';
    try {
        await Promise.all([store.load(), school.load()]);
    } catch (e) {
        console.error(e);
        viewEl.innerHTML = `<div class="banner red"><strong>Something went wrong:</strong> ${esc(e.message)}</div>`;
        return;
    }
    try {
        state.view = localStorage.getItem('kid-lunches-view') || 'week';
        state.pastKid = localStorage.getItem('kid-lunches-past-kid');
    } catch { /* storage blocked */ }
    $('#past-count').value = state.pastCount;
    viewEl.innerHTML = '';
    $('#app').hidden = false;
    wire();
    reload();
}

(async () => {
    if (fs.isSupported()) await fs.rememberedFolder().catch(() => null);
    refreshStatus();
    start();
})();
