// Lists (#lists): the kids, the sizes (smallest first: "next size" is the one after), the types of clothing (with how
// many of each a kid should have in a size) and the places they're kept. Each box has its own ✎ Edit: rename, add,
// remove, ↑ ↓ reorder. A rename changes the clothes lines that use it; something still in use can't be removed.
import { esc, toast } from '../../../shared/js/util.js';
import { moveButtons, moveItem } from '../../../shared/js/infobox.js';
import { SETTINGS_PATH, loadSettings, saveSettings, loadClothes, saveClothes, piecesOf } from '../clothes.js';

const boxes = []; // { hasUnsavedEdits } of each box
export const hasUnsavedEdits = () => boxes.some(b => b.hasUnsavedEdits());
export const forget = () => { boxes.length = 0; };

// Each list: how its items read from and go back into the settings, their fields, and the clothes column a rename changes.
const LISTS = [
    { key: 'kids', title: 'Kids', noun: 'kid', column: null,
        hint: 'Pick the sizes each kid wears now on the What we have page.',
        fields: [{ k: 'name', label: 'Name' }],
        show: items => items.map(k => `<span class="list-chip"><strong>${esc(k.name)}</strong> ${k.sizes.length ? `wears ${esc(k.sizes.join(', '))}` : '<span class="muted">no size set</span>'}</span>`).join('') },
    { key: 'sizes', title: 'Sizes', noun: 'size', column: 'Size',
        hint: 'Smallest first: a kid’s next size is the one after the biggest size they wear now.',
        fields: [{ k: 'name', label: 'Size' }],
        show: items => items.map(z => `<span class="list-chip">${esc(z.name)}</span>`).join('<span class="arrow">→</span>') },
    { key: 'types', title: 'Types of clothing', noun: 'type', column: 'Type',
        hint: 'Want = how many of that type a kid should have in one size (e.g. Pants 7 = seven pairs of pants in each size). What we have marks a type short when a kid’s size now or next has fewer than that. 0 or blank: never marked short.',
        fields: [{ k: 'name', label: 'Type' }, { k: 'want', label: 'Want', kind: 'number' }, { k: 'notes', label: 'Notes', kind: 'note' }],
        show: items => `<div class="table-wrap"><table class="type-list"><thead><tr><th>Type</th><th class="num">Want</th><th>Notes</th></tr></thead>
            <tbody>${items.map(t => `<tr><th>${esc(t.name)}</th><td class="num">${t.want || '<span class="faint">—</span>'}</td><td class="type-notes">${esc(t.notes || '')}</td></tr>`).join('')}</tbody></table></div>` },
    { key: 'locations', title: 'Locations', noun: 'location', column: 'Location',
        fields: [{ k: 'name', label: 'Location' }],
        get: s => s.locations.map(name => ({ name })), put: (s, items) => { s.locations = items.map(i => i.name); },
        show: items => items.map(l => `<span class="list-chip">${esc(l.name)}</span>`).join('') },
];
const itemsOf = (list, s) => (list.get ? list.get(s) : s[list.key]);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

function listBox(el, list, settings, redraw) {
    let draft = null; // { start, read } while editing
    const show = () => {
        draft = null;
        const items = itemsOf(list, settings);
        el.innerHTML = `
            <div class="row table-tools"><button type="button" class="small" data-edit>✎ Edit</button>
                ${list.hint ? `<span class="muted edit-hint">${esc(list.hint)}</span>` : ''}</div>
            <div class="list-chips">${items.length ? list.show(items) : `<span class="muted">No ${esc(list.noun)}s yet. Press ✎ Edit to add some.</span>`}</div>`;
        el.querySelector('[data-edit]').onclick = edit;
    };
    const input = (f, v) => (`<input type="text" data-f="${f.k}"${f.kind === 'number' ? ' inputmode="numeric" class="num-input"' : f.kind === 'note' ? ' class="note-input" placeholder="What it is, e.g. basically a thicker long shirt"' : ''} value="${esc(v ?? '')}" aria-label="${esc(f.label)}">`);
    const itemRow = (item, i) => `<tr data-orig="${i ?? ''}"><td class="move">${moveButtons()}</td>
        ${list.fields.map(f => `<td>${input(f, item[f.k] === 0 ? '' : item[f.k])}</td>`).join('')}
        <td class="remove"><button type="button" class="danger" data-remove title="Remove" aria-label="Remove">✕</button></td></tr>`;

    const edit = () => {
        const items = itemsOf(list, settings);
        el.innerHTML = `
            <div class="row table-tools"><span class="muted edit-hint">Editing — ↑ ↓ move one. Nothing is written until you press Save.</span></div>
            <div class="table-wrap"><table class="info-edit list-edit">
                <thead><tr><th></th>${list.fields.map(f => `<th>${esc(f.label)}</th>`).join('')}<th></th></tr></thead>
                <tbody>${items.map(itemRow).join('')}</tbody>
            </table></div>
            <div class="row" style="margin-top:14px">
                <button type="button" data-add>＋ Add ${esc(list.noun)}</button><span class="spacer"></span>
                <button type="button" data-cancel>Cancel</button><button type="button" class="primary" data-save>Save</button>
            </div>`;
        const body = el.querySelector('tbody');
        // The rows as typed: orig = the index of the item it was (blank for a new one).
        const rows = () => [...body.rows].map(tr => ({ orig: tr.dataset.orig,
            ...Object.fromEntries(list.fields.map(f => [f.k, tr.querySelector(`[data-f="${f.k}"]`).value.trim()])) }));
        const read = () => JSON.stringify(rows());
        draft = { start: read(), read };
        body.addEventListener('click', e => {
            if (moveItem(e, 'tr')) return;
            if (e.target.closest('[data-remove]')) e.target.closest('tr').remove();
        });
        el.querySelector('[data-add]').onclick = () => {
            body.insertAdjacentHTML('beforeend', itemRow(Object.fromEntries(list.fields.map(f => [f.k, ''])), null));
            body.lastElementChild.querySelector('input').focus();
        };
        el.querySelector('[data-cancel]').onclick = () => {
            if (draft.read() !== draft.start && !confirm('Discard your changes?')) return;
            show();
        };
        el.querySelector('[data-save]').onclick = () => save(rows().filter(r => list.fields.some(f => r[f.k])));
    };

    const save = async typed => {
        if (typed.some(r => !r.name)) return toast(`Every ${list.noun} needs a name — fill it in or remove the row, then Save.`, 'bad');
        const dup = typed.find((r, i) => typed.findIndex(x => same(x.name, r.name)) !== i);
        if (dup) return toast(`“${dup.name}” is in the list twice`, 'bad');
        const bad = list.fields.find(f => f.kind === 'number' && typed.some(r => r[f.k] && !/^\d+$/.test(r[f.k])));
        if (bad) return toast(`${bad.label} must be a whole number`, 'bad');
        try {
            // Fresh copies, so a change made elsewhere since this page loaded isn't undone.
            const s = await loadSettings();
            const before = itemsOf(list, settings); // what the rows' orig points at
            const renames = new Map(), kept = new Set();
            for (const r of typed) {
                if (r.orig === '') continue;
                const was = before[+r.orig]?.name;
                if (was == null) continue;
                kept.add(was);
                if (was !== r.name) renames.set(was, r.name);
            }
            const removed = before.map(x => x.name).filter(n => !kept.has(n));
            let clothes = null;
            if (list.column) {
                clothes = await loadClothes();
                const inUse = removed.map(n => [n, clothes.filter(c => (c[list.column] || '').trim() === n).reduce((t, c) => t + piecesOf(c), 0)]).filter(([, n]) => n);
                if (inUse.length) {
                    return toast(`Can't remove ${inUse.map(([n, k]) => `“${n}” (${k} piece${k === 1 ? '' : 's'})`).join(', ')}: change those clothes on the Clothes page first${list.key === 'sizes' ? ', or sell the size on Selling' : ''}.`, 'bad');
                }
            }
            // The new list, keeping what the box doesn't show (a size's selling status).
            const items = typed.map(r => {
                const old = r.orig === '' ? {} : before[+r.orig] || {};
                return { ...old, ...Object.fromEntries(list.fields.map(f => [f.k, f.kind === 'number' ? Number(r[f.k]) || 0 : r[f.k]])) };
            });
            if (list.put) list.put(s, items); else s[list.key] = items;
            if (list.key === 'sizes') s.kids.forEach(k => { k.sizes = k.sizes.filter(z => !removed.includes(z)).map(z => renames.get(z) ?? z); });
            if (clothes && renames.size) {
                let changed = 0;
                for (const c of clothes) {
                    const v = (c[list.column] || '').trim();
                    if (renames.has(v)) { c[list.column] = renames.get(v); changed++; }
                }
                if (changed) await saveClothes(clothes);
            }
            draft = null;
            await saveSettings(s);
            toast('Saved', 'ok');
            redraw();
        } catch (err) { toast(`Couldn't save: ${err.message}`, 'bad'); }
    };

    show();
    return { hasUnsavedEdits: () => !!draft && draft.read() !== draft.start };
}

export async function renderLists(el) {
    el.innerHTML = '<p class="muted">Loading…</p>';
    const settings = await loadSettings();
    forget();
    el.innerHTML = `
        <h1 class="page">Lists</h1>
        <p class="lead">The choices the other pages use. Kept in <code>${esc(SETTINGS_PATH)}</code>.</p>
        ${LISTS.map(l => `<section><h2>${esc(l.title)}</h2><div data-list="${l.key}"></div></section>`).join('')}`;
    const redraw = () => renderLists(el);
    for (const l of LISTS) boxes.push(listBox(el.querySelector(`[data-list="${l.key}"]`), l, settings, redraw));
}
