// Kid Clothes data, all in inputs/kid-clothes/ (kept out of git, so the kids' names live only there):
//   settings.json  the lists: kids (with the clothing and shoe sizes each wears now: one, or more when between sizes),
//                  clothing sizes and shoe sizes (smallest first, each with its selling status), types of clothing and
//                  of shoes (with how many of each a kid should have in a size, and notes) and locations (shared)
//   clothes.csv    what we have: one line per type of clothing in a size and a place (7 · Shorts · 4 · Attic)
//   shoes.csv      the same for shoes (13C · Sneakers · 1 · Closet)
//   sold.csv       the sizes that were sold, and what was in them
// Clothes and shoes are two kinds with their own sizes and types; forKind() gives a kind's view of the settings, which
// every counting function below takes.
import * as fs from '../../shared/js/fs.js';
import { tableRows, tableCSV } from '../../shared/js/csv.js';
import { readTracked, writeTracked } from '../../shared/js/fileguard.js';

export const DIR = 'inputs/kid-clothes';
export const SETTINGS_PATH = `${DIR}/settings.json`;
export const CLOTHES_PATH = `${DIR}/clothes.csv`;
export const SHOES_PATH = `${DIR}/shoes.csv`;
export const SOLD_PATH = `${DIR}/sold.csv`;

/** A size's selling status: the Selling page sets it; Sold takes the size away. */
export const STATUSES = ['Keeping', 'To sell', 'Listed for sale'];

// What a new folder starts with (no kids: they're added on the Lists page). Every list can be changed there.
const STARTING = {
    kids: [],
    sizes: ['4T', '5T', '6', '7', '8', 'Sm', 'Med', 'Lg'],
    types: [['Pants', 7], ['Shorts', 7], ['T-shirts', 10], ['Long shirts', 7], ['Sweatshirts', 3], ['Pajamas', 5],
        ['Underwear', 10], ['Socks', 10], ['Jackets', 1], ['Swimsuits', 2]],
    locations: ['Dresser', 'Closet', 'Attic'],
    // Shoes: C = little kids' sizes, Y = big kids' (youth)
    shoeSizes: ['8C', '9C', '10C', '11C', '12C', '13C', '1Y', '2Y', '3Y', '4Y', '5Y', '6Y'],
    shoeTypes: [['Sneakers', 2], ['Winter boots', 1], ['Rain boots', 1], ['Sandals', 1], ['Water shoes', 1], ['Slippers', 1],
        ['Dress shoes', 0], ['Cleats', 0]],
};

/** The two kinds: where each keeps its lines, and its sizes, types and each kid's sizes in the settings. */
export const KINDS = {
    clothes: { id: 'clothes', title: 'Clothes', path: CLOTHES_PATH, sizes: 'sizes', types: 'types', kid: 'sizes', piece: 'piece', what: 'clothes' },
    shoes: { id: 'shoes', title: 'Shoes', path: SHOES_PATH, sizes: 'shoeSizes', types: 'shoeTypes', kid: 'shoeSizes', piece: 'pair', what: 'shoes' },
};

/** The settings as one kind sees them: its sizes, types and each kid's sizes in that kind (the kids are copies). */
export function forKind(settings, kind) {
    const K = KINDS[kind];
    return { ...settings, sizes: settings[K.sizes], types: settings[K.types], kids: settings.kids.map(k => ({ ...k, sizes: k[K.kid] })) };
}

/**
 * Any shape of settings (an older or hand-edited file) → { kids: [{ name, sizes: [size], shoeSizes: [size] }],
 * sizes / shoeSizes: [{ name, status }], types / shoeTypes: [{ name, want, notes }], locations: [name] }. A file from
 * before shoes gets the starting shoe sizes and types.
 */
export function cleanSettings(s = {}) {
    const text = v => String(v ?? '').trim();
    const sizeList = list => [...new Set((Array.isArray(list) ? list : []).map(text).filter(Boolean))];
    const size = z => ({ name: text(z.name), status: STATUSES.includes(z.status) ? z.status : STATUSES[0] });
    const type = t => ({ name: text(t.name), want: wantOf(t.want), notes: text(t.notes) }); // notes: what the type means
    const named = (list, fn) => (Array.isArray(list) ? list : []).map(x => fn(typeof x === 'string' ? { name: x } : (Array.isArray(x) ? { name: x[0], want: x[1] } : x || {})))
        .filter(x => x.name);
    return {
        // sizes: the ones the kid wears now (a file from before several were allowed has one, as size)
        kids: named(s.kids, k => ({ name: text(k.name), sizes: sizeList(Array.isArray(k.sizes) ? k.sizes : [k.size]), shoeSizes: sizeList(k.shoeSizes) })),
        sizes: named(s.sizes, size),
        types: named(s.types, type),
        locations: named(s.locations, l => ({ name: text(l.name) })).map(l => l.name),
        shoeSizes: named(s.shoeSizes ?? STARTING.shoeSizes, size),
        shoeTypes: named(s.shoeTypes ?? STARTING.shoeTypes, type),
    };
}
const wantOf = v => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };

/** track: false for read-only use (the save guard keeps the version this page is editing). */
export async function loadSettings(track = true) {
    const text = track ? await readTracked(SETTINGS_PATH) : await fs.readText(SETTINGS_PATH);
    return cleanSettings(text === null ? STARTING : JSON.parse(text));
}

export async function saveSettings(s) {
    await writeTracked(SETTINGS_PATH, JSON.stringify(cleanSettings(s), null, 2) + '\n');
}

export const CLOTHES_COLUMNS = [
    { name: 'Size', kind: 'choice' },
    { name: 'Type', kind: 'choice' },
    { name: 'How many', kind: 'number' },
    { name: 'Location', kind: 'choice' },
    { name: 'Notes', kind: 'text' },
];

/** A kind's lines (clothes.csv or shoes.csv; the same columns). */
export async function loadLines(kind, track = true) {
    const path = KINDS[kind].path;
    const text = track ? await readTracked(path) : await fs.readText(path);
    return text === null ? [] : tableRows(text, CLOTHES_COLUMNS.map(c => c.name));
}

export async function saveLines(kind, rows) {
    await writeTracked(KINDS[kind].path, tableCSV(CLOTHES_COLUMNS.map(c => c.name), rows));
}


export const SOLD_COLUMNS = [
    { name: 'Date', kind: 'date' },
    { name: 'Size', kind: 'suggest' },
    { name: 'Sold to', kind: 'suggest' },
    { name: 'Amount', kind: 'money' },
    { name: 'What was in it', kind: 'text', wide: true },
    { name: 'Notes', kind: 'text' },
];

export async function loadSold(track = true) {
    const text = track ? await readTracked(SOLD_PATH) : await fs.readText(SOLD_PATH);
    return text === null ? [] : tableRows(text, SOLD_COLUMNS.map(c => c.name));
}

export async function saveSold(rows) {
    await writeTracked(SOLD_PATH, tableCSV(SOLD_COLUMNS.map(c => c.name), rows));
}

/**
 * The clothes lines in their place: by size, then type, then location, each in the Lists page's order (one not on its
 * list after the listed ones, A–Z; blank last). Lines alike in all three keep their order.
 */
export function sortClothes(settings, rows) {
    const rank = list => {
        const at = new Map(list.map((v, i) => [v, i]));
        return v => (v === '' ? [2, ''] : at.has(v) ? [0, at.get(v)] : [1, v]);
    };
    const keys = [['Size', rank(settings.sizes.map(z => z.name))], ['Type', rank(settings.types.map(t => t.name))], ['Location', rank(settings.locations)]];
    const cmp = (a, b) => (a[0] - b[0]) || (typeof a[1] === 'number' ? a[1] - b[1] : String(a[1]).localeCompare(String(b[1]), undefined, { numeric: true }));
    return rows.map((r, i) => ({ r, i })).sort((x, y) => {
        for (const [k, f] of keys) { const c = cmp(f((x.r[k] || '').trim()), f((y.r[k] || '').trim())); if (c) return c; }
        return x.i - y.i;
    }).map(x => x.r);
}

/** The same thing in the same place: size, type and location alike (spaces around them don't count). */
const samePlace = (a, b) => ['Size', 'Type', 'Location'].every(k => (a[k] || '').trim() === (b[k] || '').trim());

/**
 * Move `n` pieces of line `i` to location `to`: they come off that line (gone when none are left) and go onto the
 * line with the same size and type already there (its notes gain this line's, if different), or onto a new line
 * like it. Returns the new rows (the ones passed in are left alone).
 */
export function moveClothes(rows, i, n, to) {
    const from = rows[i], have = piecesOf(from);
    if (!from || !(n >= 1) || n > have || !to.trim()) throw new Error('Nothing to move');
    const out = rows.map(r => ({ ...r }));
    const dest = { ...from, Location: to.trim() };
    const j = out.findIndex((r, k) => k !== i && samePlace(r, dest));
    if (j >= 0) {
        const t = out[j], notes = [t.Notes, from.Notes].map(x => (x || '').trim()).filter(Boolean);
        t['How many'] = String(piecesOf(t) + n);
        t.Notes = [...new Set(notes)].join('; ');
    }
    if (n === have) {
        if (j >= 0) out.splice(i, 1);
        else out[i] = { ...dest, 'How many': String(n) };
    } else {
        out[i]['How many'] = String(have - n);
        if (j < 0) out.splice(i + 1, 0, { ...dest, 'How many': String(n) });
    }
    return out;
}

/**
 * Lines for the same size, type and location made into one (How many added up), as long as the rest agrees: their
 * notes (and any column added with ⚙ Columns) are the same, or blank on one of them, so two lines kept apart on purpose
 * ('2 · plain white', '3 · with logos') stay apart. Returns { rows, combined: how many lines were folded into another }.
 */
export function combineClothes(rows) {
    const out = [];
    let combined = 0;
    const rest = r => Object.keys(r).filter(k => !['Size', 'Type', 'Location', 'How many'].includes(k) && !k.startsWith('_'));
    const agree = (a, b) => [...new Set([...rest(a), ...rest(b)])].every(k => !(a[k] || '').trim() || !(b[k] || '').trim() || a[k].trim() === b[k].trim());
    for (const r of rows) {
        const into = out.find(x => samePlace(x, r) && agree(x, r));
        if (!into) { out.push({ ...r }); continue; }
        into['How many'] = String(piecesOf(into) + piecesOf(r));
        for (const k of rest(r)) if (!(into[k] || '').trim()) into[k] = r[k];
        combined++;
    }
    return { rows: out, combined };
}

/** How many pieces a line is: its How many, or 1 when that's blank (a line is at least one thing). */
export function piecesOf(row) {
    const s = String(row['How many'] ?? '').trim();
    if (s === '') return 1;
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? n : 1;
}

/**
 * Everything counted: { total, size: { [size]: { total, type: { [type]: { n, where: { [location]: n } } }, where: { [location]: n } } } }.
 * A blank size, type or location counts under ''.
 */
export function countUp(rows) {
    const out = { total: 0, size: {} };
    for (const r of rows) {
        const n = piecesOf(r), size = (r.Size || '').trim(), type = (r.Type || '').trim(), loc = (r.Location || '').trim();
        const s = out.size[size] ??= { total: 0, type: {}, where: {} };
        const t = s.type[type] ??= { n: 0, where: {} };
        out.total += n; s.total += n; t.n += n;
        t.where[loc] = (t.where[loc] || 0) + n;
        s.where[loc] = (s.where[loc] || 0) + n;
    }
    return out;
}

/** The size after `size` in the sizes list ('' at the end, or when it isn't in the list). */
export function nextSize(settings, size) {
    const i = settings.sizes.findIndex(z => z.name === size);
    return i >= 0 ? settings.sizes[i + 1]?.name || '' : '';
}

/** A kid's sizes now in the sizes list's order (smallest first; any not on the list last). */
export function kidSizes(settings, kid) {
    const at = z => { const i = settings.sizes.findIndex(x => x.name === z); return i < 0 ? Infinity : i; };
    return [...kid.sizes].sort((a, b) => at(a) - at(b));
}

/** A kid's next size: the one after the biggest size they wear now ('' when none). */
export function kidNext(settings, kid) {
    const listed = kidSizes(settings, kid).filter(z => settings.sizes.some(x => x.name === z));
    return listed.length ? nextSize(settings, listed.at(-1)) : '';
}

/** Pieces of each type in `sizes` (one size, or several counted together). */
const piecesIn = (counts, sizes, type) => [].concat(sizes).reduce((n, z) => n + (counts.size[z]?.type[type]?.n || 0), 0);
export const totalIn = (counts, sizes) => [].concat(sizes).reduce((n, z) => n + (counts.size[z]?.total || 0), 0);

/**
 * Per type wanted, in `sizes` (one size, or a kid's sizes now counted together): [{ type, have, want }] for the ones
 * with fewer than wanted (none at all first).
 */
export function shortOf(settings, counts, sizes) {
    return settings.types.filter(t => t.want > 0).map(t => ({ type: t.name, have: piecesIn(counts, sizes, t.name), want: t.want }))
        .filter(x => x.have < x.want)
        .sort((a, b) => (b.have === 0) - (a.have === 0)); // stable: otherwise in the list's order
}

/** The sizes to show, in order: the list's, then any used on a line but not in the list (typed into the file by hand). */
export function sizesShown(settings, counts) {
    const listed = settings.sizes.map(z => z.name);
    return [...listed, ...Object.keys(counts.size).filter(z => z && !listed.includes(z)), ...(counts.size[''] ? [''] : [])];
}

/** The same for types and locations. */
export function typesShown(settings, counts) {
    const listed = settings.types.map(t => t.name);
    const used = new Set(Object.values(counts.size).flatMap(s => Object.keys(s.type)));
    return [...listed, ...[...used].filter(t => t && !listed.includes(t)), ...(used.has('') ? [''] : [])];
}
export function locationsShown(settings, counts) {
    const used = new Set(Object.values(counts.size).flatMap(s => Object.keys(s.where)));
    return [...settings.locations, ...[...used].filter(l => l && !settings.locations.includes(l)), ...(used.has('') ? [''] : [])];
}

/** '6 pieces: 4 Pants, 2 Shorts (Attic 5, Dresser 1)': what a size's lines add up to, for the sold record. */
export function sizeSummary(settings, counts, size, pieces = 'pieces') {
    const s = counts.size[size];
    if (!s) return 'nothing listed';
    const types = typesShown(settings, counts).filter(t => s.type[t]?.n).map(t => `${s.type[t].n} ${t || '(no type)'}`);
    const where = Object.entries(s.where).map(([l, n]) => `${l || 'no location'} ${n}`);
    return `${s.total} ${pieces}: ${types.join(', ')}${where.length ? ` (${where.join(', ')})` : ''}`;
}
