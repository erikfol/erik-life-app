// Clothes (#clothes): every line of what we have — size, type, how many, where — in the shared record table.
import { esc } from '../../../shared/js/util.js';
import { recordTable } from '../../../shared/js/recordtable.js';
import { CLOTHES_PATH, CLOTHES_COLUMNS, loadSettings, saveSettings, loadClothes, saveClothes, countUp, sortClothes } from '../clothes.js';

let table = null;
export const hasUnsavedEdits = () => !!table?.hasUnsavedEdits();
export const forget = () => { table = null; };

export async function renderClothes(el) {
    el.innerHTML = '<p class="muted">Loading…</p>';
    const [settings, rows] = await Promise.all([loadSettings(), loadClothes()]);
    el.innerHTML = `
        <h1 class="page">Clothes</h1>
        <p class="lead">One line for each type of clothing in a size and a place, like <em>7 · Shorts · 4 · Attic</em>
            (a blank How many counts as 1). The lines keep themselves together by size, then type, then location, in the
            order of the <a href="#lists">Lists</a> page: change the order there to change it here. Kept in <code>${esc(CLOTHES_PATH)}</code>.</p>
        <section><div id="clothes"></div><p class="note" id="total"></p></section>`;
    const showTotal = r => { el.querySelector('#total').textContent = `${countUp(r).total} pieces in all.`; };
    showTotal(rows);
    // "＋ New …" in a dropdown adds to that list (the Lists page can rename, reorder or remove).
    const addTo = (key, make) => async name => {
        const s = await loadSettings();
        s[key].push(make(name));
        await saveSettings(s);
        Object.assign(settings, s); // the order follows the new list
    };
    // Every other size is shaded, so each size reads as a group. Sizes added since the page opened follow the lists.
    let band = new Map();
    const bands = r => { band = new Map([...new Set(r.map(x => (x.Size || '').trim()))].map((z, i) => [z, i % 2])); };
    const order = r => { const out = sortClothes(settings, r); bands(out); return out; };
    table = recordTable(el.querySelector('#clothes'), {
        order, orderText: 'by size, then type, then location, as on the Lists page',
        rowClass: r => (band.get((r.Size || '').trim()) ? 'size-band' : ''),
        columns: CLOTHES_COLUMNS,
        columnsId: 'kid-clothes/clothes',
        rows,
        choices: {
            Size: { list: settings.sizes.map(z => z.name), noun: 'size', add: addTo('sizes', name => ({ name, status: 'Keeping' })) },
            Type: { list: settings.types.map(t => t.name), noun: 'type', add: addTo('types', name => ({ name, want: 0 })) },
            Location: { list: settings.locations, noun: 'location', add: addTo('locations', name => name) },
        },
        save: async r => { await saveClothes(r); showTotal(r); },
    });
}
