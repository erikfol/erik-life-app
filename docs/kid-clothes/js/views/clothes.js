// Clothes (#clothes): every line of what we have — size, type, how many, where — in the shared record table.
import { esc } from '../../../shared/js/util.js';
import { recordTable } from '../../../shared/js/recordtable.js';
import { CLOTHES_PATH, CLOTHES_COLUMNS, loadSettings, saveSettings, loadClothes, saveClothes, countUp } from '../clothes.js';

let table = null;
export const hasUnsavedEdits = () => !!table?.hasUnsavedEdits();
export const forget = () => { table = null; };

export async function renderClothes(el) {
    el.innerHTML = '<p class="muted">Loading…</p>';
    const [settings, rows] = await Promise.all([loadSettings(), loadClothes()]);
    el.innerHTML = `
        <h1 class="page">Clothes</h1>
        <p class="lead">One line for each type of clothing in a size and a place, like <em>7 · Shorts · 4 · Attic</em>
            (a blank How many counts as 1). Kept in <code>${esc(CLOTHES_PATH)}</code>.</p>
        <section><div id="clothes"></div><p class="note" id="total"></p></section>`;
    const showTotal = r => { el.querySelector('#total').textContent = `${countUp(r).total} pieces in all.`; };
    showTotal(rows);
    // "＋ New …" in a dropdown adds to that list (the Lists page can rename, reorder or remove).
    const addTo = (key, make) => async name => {
        const s = await loadSettings();
        s[key].push(make(name));
        await saveSettings(s);
    };
    table = recordTable(el.querySelector('#clothes'), {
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
