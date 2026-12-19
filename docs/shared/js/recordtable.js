// Editable record table shared by the Home-page sections (Health, Vehicles): read-only with Excel-style sort and
// filter on every column until Edit is pressed; then every cell is an input, rows can be added, removed and moved up
// and down, and Save hands the rows back to be written. The rows keep the order they're saved in. ⚙ Columns moves,
// renames, adds and takes off columns (kept per table in inputs/table_columns.json: shared/js/columns.js).
import * as fs from './fs.js';
import { esc, toast, money } from './util.js';
import { dataTable, closeFilterMenu } from './datatable.js';
import { moveButtons } from './infobox.js';
import { openLightbox } from './lightbox.js';
import { MON } from './dates.js';
import { loadLayouts, saveLayout, arrange, ADDED_KINDS, KIND_NAMES, COLUMNS_PATH } from './columns.js';

const NEW_CHOICE = '__new__'; // a choice can't be named this, so it can't clash
const ONGOING = 'ongoing';
let tableCount = 0; // gives each table's suggestion lists their own ids (a page can have more than one table)

/** '2026-10-15' → 'Oct 15, 2026'; anything else (typed into the file by hand) shows as it is. */
export function showDate(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || '');
    return m ? `${MON[+m[2] - 1]} ${+m[3]}, ${m[1]}` : String(v ?? '');
}

/** A web address shown as its site ('homedepot.com'); isLink says whether it's safe to make a link of. */
const isLink = v => /^https?:\/\//i.test(v || '');
const linkText = v => { try { return new URL(v).hostname.replace(/^www\./, ''); } catch { return v; } };

/** A 'files' cell's file names ('a.jpg; b.pdf' → ['a.jpg', 'b.pdf']). */
const fileNames = v => String(v ?? '').split(';').map(x => x.trim()).filter(Boolean);
/** A name for a new file in a folder whose names (lower case) are `taken`: '2026-10-29 invoice.jpg', '… (2).jpg' if used. */
function newFileName(file, date, taken) {
    const clean = file.name.replace(/[;\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'file';
    const base = /^\d{4}-\d{2}-\d{2}$/.test(date || '') && !clean.startsWith(date) ? `${date} ${clean}` : clean;
    const dot = base.lastIndexOf('.'), stem = dot > 0 ? base.slice(0, dot) : base, ext = dot > 0 ? base.slice(dot) : '';
    let name = base;
    for (let k = 2; taken.has(name.toLowerCase()); k++) name = `${stem} (${k})${ext}`;
    taken.add(name.toLowerCase());
    return name;
}

const numberOf = v => {
    const s = String(v ?? '').replace(/[$,]/g, '').trim();
    return s === '' ? '' : Number(s);
};

/**
 * Render into `container` (which it owns). Options:
 *   columns: [{ name, kind }] — kind: 'date' (YYYY-MM-DD), 'end' (date; blank = ongoing), 'number',
 *            'money' (stored as a plain number, shown as $1,234.56; a Total line sums the rows shown),
 *            'choice' (dropdown, see choices; c.href(value) → a link for it in the read-only view, or null),
 *            'suggest' (free text offering values already used + c.suggestions), 'text' (multi-line),
 *            'link' (a web address, shown as a link to it),
 *            'files' (images or PDFs kept in a folder — c.dir, else the table's filesDir — e.g. invoices: the cell lists
 *            their names, 'a.jpg; b.pdf'; shown as 📎 2, which opens them large; in Edit each can be taken off the entry
 *            (the file stays in the folder) and ＋ adds more, copied into the folder when Save is pressed; c.noun names
 *            one, default 'file');
 *            c.calc(row) → a worked-out value: shown in the read-only view (and in a money Total), never edited or saved;
 *            c.total: false leaves a money column out of the Total line; c.default: what a new entry starts with (a
 *            string, or a function giving one); c.badge(value) → a class: shown as a coloured badge (e.g. a status);
 *            c.wide: a text column given more room (true for any named …Notes; wide: false turns it off)
 *   rows:    [{ [name]: string }]
 *   save:    async rows => void (rows already trimmed and without blank entries)
 *   choices: { [name]: { list: string[], noun: 'location', add: async name => void } } for 'choice' columns
 *            (without add the list is fixed: no "＋ New …" option)
 *   filesDir: the folder for 'files' columns without their own dir
 *   rowActions: [{ label, title, run: async row => void, show?: row => bool }] — a button for each entry in the read-only
 *            view (e.g. move an appointment to the records); run gets the entry as saved; show leaves it off entries it's false for
 *   columnsId: the table's id for its ⚙ Columns (e.g. 'pets/records'; one id for a table repeated on several pages);
 *            without it there's no ⚙ Columns. sharedBy: where else those columns show (e.g. "every pet's Records").
 *            Rows passed in and handed to save keep every column, even ones the page doesn't know (added with
 *            ⚙ Columns, or by hand), so the page's load and save must keep them too (shared/js/csv.js tableRows/tableCSV).
 *   order:   rows => rows in the order they belong (e.g. Kid Clothes: by size): the table keeps itself in that order — shown
 *            that way, and saved that way (a new entry drops into its place on Save) — and has no ↑ ↓. orderText says
 *            what the order is ('by size, then type').
 *   rowClass: row => a class for its row in the read-only view (e.g. to band groups of rows)
 * Every table looks like Health → Dental → Records: it scrolls inside a box about a screen tall (column names on top,
 * Total at the bottom and the first column on the left stay in view), and each text is cut to a few lines until it's
 * clicked. Rows are shown in the order they're saved in. Editing starts in the order the read-only view shows (so a
 * column sort can be kept), ↑ ↓ move a row, and a new entry goes at the top of a table with dates (the bottom of one
 * without).
 * Returns { hasUnsavedEdits() }.
 */
export function recordTable(container, { columns: base, rows: initial, save, choices = {}, filesDir = '', rowActions = [], columnsId = '', sharedBy = '',
    order = null, orderText = '', rowClass }) {
    const tableNo = ++tableCount;
    // cols: every column, in the table's saved order, the ones taken off marked hidden; editCols: the typed-in ones (all
    // saved, taken off or not); onTable: the ones on the table. title: the name a column shows.
    let cols, editCols, onTable;
    const setColumns = layout => { cols = arrange(base, layout); editCols = cols.filter(c => !c.calc); onTable = cols.filter(c => !c.hidden); };
    setColumns(null);
    const title = c => c.label || c.name;
    const valueOf = (c, r) => (c.calc ? c.calc(r) : r[c.name]);
    // shown: the rows in the read-only view's order; colDraft: the columns while ⚙ Columns is open
    const state = { rows: order ? order(initial) : initial, draft: null, original: null, shown: null, colDraft: null, colOriginal: null };
    const dlId = c => `dl-${tableNo}-${cols.indexOf(c)}`;
    const dirOf = c => c.dir || filesDir;
    const nounOf = c => c.noun || 'file';
    const pending = r => Object.values(r._pending || {}).some(l => l.length); // files picked, not saved yet
    container.innerHTML = `
        <div class="row table-tools" data-tools></div>
        <div class="record-table" data-read></div>
        <div class="table-wrap" data-edit-wrap hidden><table class="record-table editing"></table></div>
        <div data-cols-edit hidden></div>
        <div class="row" data-actions style="margin-top:14px" hidden>
            <button type="button" data-add>＋ Add entry</button>
            <span class="spacer"></span>
            <button type="button" data-cancel>Cancel</button>
            <button type="button" class="primary" data-save>Save</button>
        </div>
        <input type="file" accept="image/*,application/pdf" multiple hidden data-file-picker>`;
    const tbl = container.querySelector('table');
    const readEl = container.querySelector('[data-read]');
    const editWrap = container.querySelector('[data-edit-wrap]');
    const tools = container.querySelector('[data-tools]');
    const actions = container.querySelector('[data-actions]');
    const colsEl = container.querySelector('[data-cols-edit]');
    const hasUnsavedEdits = () => (!!state.draft && (JSON.stringify(state.draft) !== state.original || state.draft.some(pending)))
        || (!!state.colDraft && JSON.stringify(state.colDraft) !== state.colOriginal);
    const picker = container.querySelector('[data-file-picker]');
    let pickFor = null; // { i, k }: the entry and column the picked files are for

    // Read-only view: Excel-style sort and filter on every column (the Finance Table's menu).
    const column = c => {
        const get = r => valueOf(c, r) ?? '';
        const head = { id: c.name, label: title(c) };
        if (c.kind === 'date') return {
            ...head, value: get, text: showDate, tdClass: () => 'date',
            sortLabels: ['Oldest → Newest', 'Newest → Oldest'],
        };
        if (c.kind === 'end') return { // blank = ongoing: its own filter value, sorted after every end date
            ...head, value: r => get(r) || ONGOING,
            text: v => (v === ONGOING ? 'ongoing' : showDate(v)),
            cell: r => (get(r) ? esc(showDate(get(r))) : '<span class="ongoing">ongoing</span>'),
            sortKey: v => (v === ONGOING ? '9999' : v), tdClass: () => 'date',
            sortLabels: ['Oldest → Newest (ongoing last)', 'Ongoing, then Newest → Oldest'],
        };
        if (c.kind === 'number') return { // a value that isn't a number (typed into the file by hand) shows as it is
            ...head, num: true,
            value: r => { const n = numberOf(get(r)); return Number.isNaN(n) ? get(r) : n; },
            text: v => (typeof v === 'number' ? v.toLocaleString('en-US') : String(v)),
        };
        if (c.kind === 'money') return {
            ...head, num: true,
            value: r => { const n = numberOf(get(r)); return Number.isNaN(n) ? get(r) : n; },
            text: v => (typeof v === 'number' ? money(v) : String(v)),
        };
        if (c.kind === 'choice') return {
            ...head, value: get,
            cell: r => {
                const v = get(r), href = v && c.href?.(v), cls = `cat-badge${v && c.badge ? ` ${esc(c.badge(v))}` : ''}`; // c.badge: its colour
                return !v ? '' : href ? `<a class="${cls}" href="${esc(href)}">${esc(v)}</a>` : `<span class="${cls}">${esc(v)}</span>`;
            },
        };
        if (c.kind === 'link') return {
            ...head, value: get, text: v => (isLink(v) ? linkText(v) : String(v)),
            cell: r => { const v = get(r); return isLink(v) ? `<a href="${esc(v)}" target="_blank" rel="noopener" title="${esc(v)}">${esc(linkText(v))} ↗</a>` : esc(v); },
        };
        if (c.kind === 'files') return { // 📎 2: click to see them large
            ...head, value: r => fileNames(get(r)).length || '',
            text: v => (v ? `${v} ${nounOf(c)}${v === 1 ? '' : 's'}` : ''),
            cell: r => {
                const names = fileNames(get(r));
                return names.length ? `<button type="button" class="small files-open" data-files-col="${cols.indexOf(c)}" data-files="${esc(names.join(';'))}"
                    title="${esc(`${names.length} ${nounOf(c)}${names.length === 1 ? '' : 's'}: ${names.join(', ')}`)}">📎 ${names.length}</button>` : '';
            },
        };
        if (c.badge) return {
            ...head, value: get,
            cell: r => { const v = get(r); return v ? `<span class="cat-badge ${esc(c.badge(v))}">${esc(v)}</span>` : ''; },
        };
        const wide = c.wide ?? /notes$/i.test(c.name); // notes get more room
        return { // cut to a few lines (…); a click shows it all
            ...head, value: get, tdClass: () => (wide ? 'text wide' : 'text'),
            cell: r => { const v = get(r); return v ? `<div class="clip" title="Click to show it all">${esc(v)}</div>` : ''; },
        };
    };
    const firstDate = base.find(c => c.kind === 'date' && !c.calc); // the page's first typed-in date (not a worked-out one, like REC payments' Paid By)

    // An entry's button (rowActions).
    readEl.addEventListener('click', async e => {
        const b = e.target.closest('[data-row-action]');
        if (!b) return;
        const row = state.rows[+b.dataset.row];
        if (!row) return;
        b.disabled = true;
        try { await rowActions[+b.dataset.rowAction].run(row); } finally { b.disabled = false; }
    });

    // A click on a text that's cut short shows it all, and another click cuts it again (not while selecting it).
    container.classList.add('scroll-table');
    readEl.addEventListener('click', e => {
        const clip = e.target.closest('.clip');
        if (!clip || String(getSelection()).trim()) return;
        clip.title = clip.classList.toggle('open') ? 'Click to show less' : 'Click to show it all';
    });

    // A 'files' cell's files, large (images, and PDFs in a frame).
    readEl.addEventListener('click', async e => {
        const b = e.target.closest('[data-files]');
        if (!b) return;
        const c = cols[+b.dataset.filesCol], dir = dirOf(c), names = fileNames(b.dataset.files);
        b.disabled = true;
        const files = await Promise.all(names.map(n => fs.readFile(`${dir}/${n}`).catch(() => null)));
        b.disabled = false;
        const items = files.map((f, i) => f && { name: names[i], url: URL.createObjectURL(f), pdf: /\.pdf$/i.test(names[i]) }).filter(Boolean);
        if (!items.length) return toast(`Couldn't find ${names.length === 1 ? 'it' : 'them'} in ${dir}/`, 'bad');
        if (items.length < names.length) toast(`${names.length - items.length} of them ${names.length - items.length === 1 ? "isn't" : "aren't"} in ${dir}/ any more`, 'bad');
        openLightbox(items, 0, { onClose: () => items.forEach(x => URL.revokeObjectURL(x.url)) });
    });
    const startValue = c => String((typeof c.default === 'function' ? c.default() : c.default) ?? '');

    const showRead = () => {
        state.draft = null;
        state.colDraft = null;
        actions.hidden = true;
        editWrap.hidden = true;
        colsEl.hidden = true;
        colsEl.innerHTML = '';
        tbl.innerHTML = '';
        readEl.hidden = false;
        tools.innerHTML = `<button type="button" class="small" data-edit>✎ Edit</button>
            ${columnsId ? '<button type="button" class="small" data-columns title="Move, rename, add or remove columns">⚙ Columns</button>' : ''}
            <span class="muted edit-hint">Click a column name to sort, or ▾ to sort and filter. ${order
                ? `Turn on editing to add, change or remove entries. The entries keep themselves in order (${esc(orderText || 'their own order')}).`
                : 'Turn on editing to add, change, remove or reorder entries — it starts in the order shown, and Save keeps that order.'}${columnsId
                ? ' ⚙ Columns moves, renames, adds or removes columns.' : ''}</span>`;
        tools.querySelector('[data-edit]').onclick = startEdit;
        if (columnsId) tools.querySelector('[data-columns]').onclick = startColumns;
        // a last column with each entry's buttons (rowActions)
        const actionCol = rowActions.length ? [{ id: '_actions', label: '', plain: true, value: () => '', tdClass: () => 'row-actions',
            cell: r => rowActions.map((a, k) => (a.show && !a.show(r) ? '' : `<button type="button" class="small" data-row-action="${k}" data-row="${state.rows.indexOf(r)}"
                title="${esc(a.title || '')}">${esc(a.label)}</button>`)).join(' ') }] : [];
        dataTable(readEl, {
            columns: [...onTable.map(column), ...actionCol],
            rows: state.rows,
            empty: state.rows.length ? 'No entries match the filters' : 'No entries yet. Press Edit to add one.',
            footer: onTable.some(c => c.kind === 'money' && c.total !== false) ? totalRow : undefined,
            onChange: visible => { state.shown = visible; },
            rowClass,
        });
    };

    // Under a table with money columns: their totals over the rows currently shown (so filtering by Action or a year
    // gives what that cost).
    const totalRow = visible => !visible.length ? '' : `<tr class="total-row">${onTable.map((c, i) => {
        if (c.kind !== 'money' || c.total === false) return `<td>${i === 0 ? `<strong>Total</strong> <span class="muted">(${visible.length} shown)</span>` : ''}</td>`;
        const total = visible.reduce((t, r) => { const n = numberOf(valueOf(c, r)); return t + (typeof n === 'number' && !Number.isNaN(n) ? n : 0); }, 0);
        return `<td class="amt"><strong>${esc(money(total))}</strong></td>`;
    }).join('')}</tr>`;

    const choiceOptions = (c, v) => {
        const all = choices[c.name].list;
        const list = !v || all.includes(v) ? all : [v, ...all];
        return `<option value=""${v ? '' : ' selected'}>—</option>`
            + list.map(l => `<option${l === v ? ' selected' : ''}>${esc(l)}</option>`).join('')
            + (choices[c.name].add ? `<option value="${NEW_CHOICE}">＋ New ${esc(choices[c.name].noun)}…</option>` : '');
    };
    // Values offered by a 'suggest' column: what's been used before, most-used first, then its suggestions.
    const suggestions = c => {
        const counts = new Map();
        for (const r of state.rows) { const v = (r[c.name] || '').trim(); if (v) counts.set(v, (counts.get(v) || 0) + 1); }
        const used = [...counts].sort((a, b) => b[1] - a[1]).map(([v]) => v);
        const seen = new Set(used.map(v => v.toLowerCase()));
        return [...used, ...(c.suggestions || []).filter(v => !seen.has(v.toLowerCase()))];
    };

    const drawEdit = () => {
        const typed = onTable.filter(c => !c.calc);
        const input = (c, i, v) => {
            v ??= '';
            const attrs = `data-i="${i}" data-k="${esc(c.name)}" aria-label="${esc(title(c))}"`;
            if (c.kind === 'date' || c.kind === 'end') return `<input type="date" ${attrs} value="${esc(v)}">`;
            if (c.kind === 'number' || c.kind === 'money') return `<input type="text" inputmode="decimal" class="num-input" ${attrs} value="${esc(v)}">`;
            if (c.kind === 'choice') return `<select ${attrs}>${choiceOptions(c, v)}</select>`;
            if (c.kind === 'suggest') return `<input type="text" list="${dlId(c)}" ${attrs} value="${esc(v)}">`;
            if (c.kind === 'link') return `<input type="url" placeholder="https://…" ${attrs} value="${esc(v)}">`;
            if (c.kind === 'files') { // its files (✕ takes one off the entry), the ones picked but not saved yet, ＋ to pick more
                const waiting = state.draft[i]._pending?.[c.name] || [];
                return `<div class="files-edit" data-files-i="${i}" data-files-k="${esc(c.name)}">${fileNames(v).map(n => `<span class="file-chip" title="${esc(n)}">📄 ${esc(n)}
                    <button type="button" data-file-drop="${esc(n)}" title="Take it off this entry (the file stays in the folder)" aria-label="Take ${esc(n)} off">✕</button></span>`).join('')}${
                    waiting.map((f, j) => `<span class="file-chip new" title="${esc(f.name)}: added when you press Save">＋ ${esc(f.name)}
                    <button type="button" data-pending-drop="${j}" title="Don't add it" aria-label="Don't add ${esc(f.name)}">✕</button></span>`).join('')}
                    <button type="button" class="small" data-file-add>＋ ${esc(nounOf(c)[0].toUpperCase() + nounOf(c).slice(1))}</button></div>`;
            }
            return `<textarea ${attrs} rows="1">${esc(v)}</textarea>`;
        };
        const lists = typed.filter(c => c.kind === 'suggest').map(c =>
            `<datalist id="${dlId(c)}">${suggestions(c).map(v => `<option value="${esc(v)}">`).join('')}</datalist>`).join('');
        tbl.innerHTML = `<thead><tr><th></th>${typed.map(c => `<th>${esc(title(c))}${c.kind === 'end' ? ' <span class="muted">(blank = ongoing)</span>' : ''}</th>`).join('')}<th>${lists}</th></tr></thead>
            <tbody>${state.draft.map((r, i) => `<tr><td class="move">${order ? '' : moveButtons()}</td>${typed.map(c => `<td>${input(c, i, r[c.name])}</td>`).join('')}
                <td class="remove"><button type="button" class="danger" data-remove="${i}" title="Remove this entry" aria-label="Remove this entry">✕</button></td></tr>`).join('')
                || `<tr><td colspan="${typed.length + 2}" class="muted">No entries. Press ＋ Add entry.</td></tr>`}</tbody>`;
        markChanged();
    };

    // Highlight cells that differ from what's saved (new rows count as changed).
    const markChanged = () => {
        tbl.querySelectorAll('[data-k]').forEach(inp => {
            const r = state.draft[+inp.dataset.i];
            const was = r._from == null ? '' : state.rows[r._from][inp.dataset.k] ?? '';
            inp.classList.toggle('changed', r._from == null ? inp.value !== '' : inp.value !== was);
        });
        tbl.querySelectorAll('[data-files-i]').forEach(box => {
            const r = state.draft[+box.dataset.filesI], k = box.dataset.filesK;
            const was = r._from == null ? '' : state.rows[r._from][k] || '';
            box.classList.toggle('changed', (r[k] || '') !== was || !!r._pending?.[k]?.length);
        });
    };

    function startEdit() {
        // Start as the read-only view showed it (sorted by a column, say), entries filtered out last.
        const order = state.shown ? [...state.shown, ...state.rows.filter(r => !state.shown.includes(r))] : state.rows;
        const blankRow = Object.fromEntries(editCols.map(c => [c.name, ''])); // a column added since has no value yet
        state.draft = order.map(r => ({ ...blankRow, ...r, _from: state.rows.indexOf(r) }));
        state.original = JSON.stringify(state.draft);
        closeFilterMenu();
        readEl.hidden = true;
        readEl.innerHTML = '';
        editWrap.hidden = false;
        tools.innerHTML = `<span class="muted edit-hint">Editing — changed cells are highlighted. ${order ? `A new entry goes to its place (${esc(orderText || 'in order')}) when you press Save.` : '↑ ↓ move an entry.'} Nothing is written until you press Save.</span>`;
        actions.hidden = false;
        drawEdit();
    }

    tbl.addEventListener('input', e => {
        const t = e.target;
        if (!t.dataset.k || t.value === NEW_CHOICE) return;
        state.draft[+t.dataset.i][t.dataset.k] = t.value;
        markChanged();
    });
    tbl.addEventListener('change', async e => {
        const t = e.target;
        if (t.value !== NEW_CHOICE) return;
        const r = state.draft[+t.dataset.i], ch = choices[t.dataset.k];
        const name = prompt(`Name of the new ${ch.noun}:`)?.trim();
        if (name) {
            const existing = ch.list.find(l => l.toLowerCase() === name.toLowerCase());
            if (existing) r[t.dataset.k] = existing;
            else {
                try {
                    await ch.add(name);
                    ch.list = [...ch.list, name];
                    r[t.dataset.k] = name;
                    toast(`Added ${ch.noun} “${name}”`, 'ok');
                } catch (err) { toast(err.message, 'bad'); }
            }
        }
        // Offer the new choice in every dropdown of that column.
        tbl.querySelectorAll(`select[data-k="${CSS.escape(t.dataset.k)}"]`).forEach(sel => {
            sel.innerHTML = choiceOptions(cols.find(c => c.name === t.dataset.k), state.draft[+sel.dataset.i][t.dataset.k]);
        });
        markChanged();
    });
    tbl.addEventListener('click', e => {
        const box = e.target.closest('[data-files-i]');
        if (box) { // a 'files' cell: ＋ picks files; ✕ takes one off the entry, or drops one picked but not saved
            const r = state.draft[+box.dataset.filesI], k = box.dataset.filesK;
            if (e.target.closest('[data-file-add]')) { pickFor = { r, k }; picker.value = ''; picker.click(); return; }
            const drop = e.target.closest('[data-file-drop]'), undo = e.target.closest('[data-pending-drop]');
            if (drop) r[k] = fileNames(r[k]).filter(n => n !== drop.dataset.fileDrop).join('; ');
            else if (undo) r._pending[k].splice(+undo.dataset.pendingDrop, 1);
            else return;
            drawEdit();
            return;
        }
        const m = e.target.closest('[data-move]');
        if (m) { // ↑ / ↓: swap with the entry above or below, keeping the button focused so clicks can repeat
            const i = [...tbl.tBodies[0].rows].indexOf(m.closest('tr')), j = i + Number(m.dataset.move);
            if (j < 0 || j >= state.draft.length) return;
            [state.draft[i], state.draft[j]] = [state.draft[j], state.draft[i]];
            drawEdit();
            tbl.tBodies[0].rows[j].querySelector(`[data-move="${m.dataset.move}"]`).focus();
            return;
        }
        const b = e.target.closest('[data-remove]');
        if (!b) return;
        state.draft.splice(+b.dataset.remove, 1);
        drawEdit();
    });

    picker.onchange = () => {
        if (!pickFor || !picker.files.length) return;
        const { r, k } = pickFor;
        r._pending = { ...r._pending, [k]: [...(r._pending?.[k] || []), ...picker.files] };
        drawEdit();
    };

    // The files picked for 'files' cells: copied into their folders (never over another file), their names onto the entries.
    const writePending = async () => {
        for (const c of editCols.filter(x => x.kind === 'files')) {
            const todo = state.draft.filter(r => r._pending?.[c.name]?.length);
            if (!todo.length) continue;
            const dir = dirOf(c);
            if (!dir) throw new Error(`no folder for ${c.name}`);
            const taken = new Set((await fs.listFiles(dir, '')).map(n => n.toLowerCase()));
            for (const r of todo) {
                const added = [];
                for (const f of r._pending[c.name]) {
                    const name = newFileName(f, firstDate ? r[firstDate.name] : '', taken);
                    await fs.writeText(`${dir}/${name}`, f);
                    added.push(name);
                }
                r[c.name] = [...fileNames(r[c.name]), ...added].join('; ');
                delete r._pending[c.name];
            }
        }
    };

    container.querySelector('[data-add]').onclick = () => {
        const row = { ...Object.fromEntries(editCols.map(c => [c.name, startValue(c)])), _from: null };
        if (firstDate) state.draft.unshift(row); else state.draft.push(row); // dated tables keep the newest at the top
        drawEdit();
        (firstDate ? tbl.tBodies[0].firstElementChild : tbl.tBodies[0].lastElementChild).querySelector('[data-k]')?.focus();
    };
    container.querySelector('[data-cancel]').onclick = () => {
        if (hasUnsavedEdits() && !confirm('Discard your changes?')) return;
        showRead();
    };
    container.querySelector('[data-save]').onclick = async () => {
        if (state.draft.some(pending)) {
            const btn = container.querySelector('[data-save]');
            btn.disabled = true;
            try { await writePending(); } catch (err) { btn.disabled = false; return toast(`Couldn't add the files: ${err.message}`, 'bad'); }
            btn.disabled = false;
        }
        // An entry left as it started (blank, or just its starting values) isn't saved.
        const blank = r => editCols.every(c => !String(r[c.name] ?? '').trim() || (c.default != null && r[c.name] === startValue(c)));
        const rows = state.draft.filter(r => !blank(r)).map(r => Object.fromEntries(Object.entries(r)
            .filter(([k]) => !k.startsWith('_')).map(([k, v]) => [k, String(v ?? '').trim()])));
        const label = r => `“${r.Description || r.Action || r.Gift || 'An entry'}”`;
        const start = firstDate?.name, end = base.find(c => c.kind === 'end')?.name;
        const backwards = end && rows.find(r => r[start] && r[end] && r[end] < r[start]);
        if (backwards) return toast(`${label(backwards)} ends before it starts — fix the dates, then Save.`, 'bad');
        for (const c of editCols.filter(c => !c.hidden && (c.kind === 'number' || c.kind === 'money'))) {
            const bad = rows.find(r => Number.isNaN(numberOf(r[c.name])));
            if (bad) return toast(`${label(bad)}: ${title(c)} “${bad[c.name]}” isn't a number — fix it, then Save.`, 'bad');
            for (const r of rows) r[c.name] = String(numberOf(r[c.name])); // '52,340' is stored as 52340, '$1,250' as 1250
        }
        if (order) rows.splice(0, rows.length, ...order(rows));
        const btn = container.querySelector('[data-save]');
        btn.disabled = true;
        try {
            await save(rows);
            state.rows = rows;
            toast('Saved', 'ok');
            showRead();
        } catch (err) {
            toast(`Couldn't save: ${err.message}`, 'bad');
        } finally {
            btn.disabled = false;
        }
    };

    // ⚙ Columns: the table's columns in order, each with ↑ ↓, its name (typed over to rename it) and ✕ to take it off
    // the table; the ones taken off below, each with ＋ Put back; ＋ Add column. Nothing changes until Save columns.
    function startColumns() {
        closeFilterMenu();
        state.colDraft = cols.map(c => ({ name: c.name, label: title(c), kind: c.kind, calc: !!c.calc, added: !!c.added, hidden: !!c.hidden }));
        state.colOriginal = JSON.stringify(state.colDraft);
        readEl.hidden = true;
        readEl.innerHTML = '';
        colsEl.hidden = false;
        tools.innerHTML = `<span class="muted edit-hint">Changing the columns${sharedBy ? ` of ${esc(sharedBy)}` : ''}. ↑ ↓ move a column
            (the top one is the table's first). Type over a name to rename it. ✕ takes a column off the table: what's typed in it
            stays in the file, so ＋ Put back brings it all back. Nothing changes until you press Save columns.</span>`;
        drawColumns();
    }

    const kindText = c => (c.calc ? 'Worked out from the others' : KIND_NAMES[c.kind] || 'Text');
    function drawColumns() {
        const on = state.colDraft.filter(c => !c.hidden), off = state.colDraft.filter(c => c.hidden);
        colsEl.innerHTML = `
            <div class="table-wrap"><table class="record-table editing columns-edit">
                <thead><tr><th></th><th>Column</th><th>Kind</th><th></th></tr></thead>
                <tbody>${on.map(c => `<tr data-col="${state.colDraft.indexOf(c)}">
                    <td class="move">${moveButtons()}</td>
                    <td><input type="text" data-col-name value="${esc(c.label)}" aria-label="Column name" placeholder="Name of the column"></td>
                    <td>${c.added ? `<select data-col-kind aria-label="Kind of column">${Object.entries(ADDED_KINDS).map(([k, text]) =>
                        `<option value="${k}"${k === c.kind ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select>`
                        : `<span class="muted">${esc(kindText(c))}</span>`}</td>
                    <td class="remove"><button type="button" class="danger" data-col-remove title="Take it off the table (what's typed in it stays in the file)" aria-label="Remove ${esc(c.label)}">✕</button></td>
                </tr>`).join('')}</tbody>
            </table></div>
            ${off.length ? `<div class="cols-off"><span class="muted">Taken off the table:</span> ${off.map(c => `<span class="file-chip">${esc(c.label)}
                <button type="button" data-col-back="${state.colDraft.indexOf(c)}" title="Put it back on the table">＋ Put back</button></span>`).join(' ')}</div>` : ''}
            <div class="row" style="margin-top:14px">
                <button type="button" data-col-add>＋ Add column</button>
                <span class="spacer"></span>
                <button type="button" data-col-cancel>Cancel</button>
                <button type="button" class="primary" data-col-save>Save columns</button>
            </div>`;
    }

    colsEl.addEventListener('input', e => {
        const i = +e.target.closest('[data-col]')?.dataset.col;
        if (Number.isNaN(i)) return;
        if (e.target.matches('[data-col-name]')) state.colDraft[i].label = e.target.value;
        if (e.target.matches('[data-col-kind]')) state.colDraft[i].kind = e.target.value;
    });
    colsEl.addEventListener('click', async e => {
        const d = state.colDraft;
        if (!d) return;
        const row = e.target.closest('[data-col]'), i = row ? +row.dataset.col : -1;
        const m = e.target.closest('[data-move]');
        if (m && row) { // swap with the column above or below on the table (ones taken off stay where they were)
            const on = d.map((c, k) => (c.hidden ? -1 : k)).filter(k => k >= 0), to = on[on.indexOf(i) + Number(m.dataset.move)];
            if (to == null) return;
            [d[i], d[to]] = [d[to], d[i]];
            drawColumns();
            colsEl.querySelector(`[data-col="${to}"] [data-move="${m.dataset.move}"]`)?.focus();
            return;
        }
        if (e.target.closest('[data-col-remove]') && row) {
            if (d[i].fresh) d.splice(i, 1); else d[i].hidden = true; // one just added goes; one saved is taken off
            return drawColumns();
        }
        const back = e.target.closest('[data-col-back]');
        if (back) { d[+back.dataset.colBack].hidden = false; return drawColumns(); }
        if (e.target.closest('[data-col-add]')) {
            d.push({ name: '', label: '', kind: 'text', calc: false, added: true, hidden: false, fresh: true });
            drawColumns();
            colsEl.querySelector(`[data-col="${d.length - 1}"] [data-col-name]`)?.focus();
            return;
        }
        if (e.target.closest('[data-col-cancel]')) {
            if (hasUnsavedEdits() && !confirm('Discard your changes to the columns?')) return;
            return showRead();
        }
        if (e.target.closest('[data-col-save]')) await saveColumns(e.target.closest('[data-col-save]'));
    });

    async function saveColumns(btn) {
        const d = state.colDraft.map(c => ({ ...c, label: c.label.trim() }));
        const on = d.filter(c => !c.hidden), lower = s => s.toLowerCase();
        if (!on.length) return toast('Keep at least one column on the table.', 'bad');
        if (on.some(c => !c.label)) return toast('Give every column a name (or ✕ to remove it).', 'bad');
        const twice = on.find((c, k) => on.findIndex(x => lower(x.label) === lower(c.label)) !== k);
        if (twice) return toast(`Two columns are named “${twice.label}” — rename one.`, 'bad');
        for (const c of d.filter(x => x.fresh)) { // a new column's name is also its name in the file
            if (c.label.startsWith('_')) return toast(`A column's name can't start with _ (“${c.label}”).`, 'bad');
            const off = d.find(x => x.hidden && lower(x.label) === lower(c.label));
            if (off) return toast(`“${c.label}” was taken off the table: use its ＋ Put back to bring it back with what's in it.`, 'bad');
            const used = d.find(x => x !== c && lower(x.name) === lower(c.label));
            if (used) return toast(`“${c.label}” is already the file's name for the column shown as “${used.label}” — pick another name.`, 'bad');
            c.name = c.label;
        }
        const layout = { columns: d.map(c => ({
            name: c.name,
            ...(c.label !== c.name ? { label: c.label } : {}),
            ...(c.hidden ? { hidden: true } : {}),
            ...(c.added ? { added: true, kind: c.kind } : {}),
        })) };
        btn.disabled = true;
        try {
            await saveLayout(columnsId, layout);
        } catch (err) {
            btn.disabled = false;
            return toast(`Couldn't save the columns: ${err.message}`, 'bad');
        }
        setColumns(layout);
        toast('Columns saved', 'ok');
        showRead();
    }

    // The table's own columns (saved with ⚙ Columns) are read before it's first drawn.
    if (!columnsId) showRead();
    else {
        readEl.innerHTML = '<p class="muted">Loading…</p>';
        loadLayouts()
            .then(all => setColumns(all[columnsId]), err => toast(`Couldn't read the column settings in ${COLUMNS_PATH}: ${err.message}`, 'bad'))
            .finally(() => { if (!state.draft && !state.colDraft) showRead(); });
    }
    return { hasUnsavedEdits };
}

export { closeFilterMenu };
