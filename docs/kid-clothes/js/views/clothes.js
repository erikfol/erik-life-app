// Clothes (#clothes): every line of what we have — size, type, how many, where — in the shared record table, with
// Move… on each line to move some or all of it to another place.
import { esc, toast } from '../../../shared/js/util.js';
import { recordTable } from '../../../shared/js/recordtable.js';
import { CLOTHES_PATH, CLOTHES_COLUMNS, loadSettings, saveSettings, loadClothes, saveClothes, countUp, sortClothes, moveClothes, combineClothes, piecesOf } from '../clothes.js';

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
        <section><div id="clothes"></div><p class="note" id="total"></p></section>
        <dialog id="move-dialog" class="kc-dialog">
            <form method="dialog">
                <h2>Move</h2>
                <p data-move-what></p>
                <label class="field">How many<input type="number" name="n" min="1" step="1" required></label>
                <label class="field">To<select name="to" required></select></label>
                <p class="note">If that place already has this size and type, they're added to its line; otherwise they get a line of their own.
                    New places are added on the <a href="#lists">Lists</a> page.</p>
                <div class="row"><span class="spacer"></span><button value="cancel" formnovalidate>Cancel</button><button value="ok" class="primary">Move</button></div>
            </form>
        </dialog>`;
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
    // Move…: some or all of a line's pieces to another place (moveClothes), saved at once.
    const dlg = el.querySelector('#move-dialog'), form = dlg.querySelector('form');
    let moving = null; // the line the dialog is for
    const move = row => {
        if (hasUnsavedEdits()) return toast('Save or cancel your edits first', 'bad');
        const have = piecesOf(row), here = (row.Location || '').trim();
        moving = row;
        dlg.querySelector('[data-move-what]').innerHTML = `<strong>${esc(row.Size || '(no size)')} · ${esc(row.Type || '(no type)')}</strong>:
            ${have} in ${esc(here || 'no location')}`;
        form.n.max = have;
        form.n.value = have;
        const places = settings.locations.filter(l => l !== here);
        form.to.innerHTML = '<option value="">Choose a place…</option>' + places.map(l => `<option>${esc(l)}</option>`).join('');
        dlg.returnValue = '';
        dlg.showModal();
        form.n.select();
    };
    dlg.addEventListener('close', async () => {
        if (dlg.returnValue !== 'ok' || !moving) return;
        const n = Number(form.n.value), to = form.to.value, row = moving;
        moving = null;
        try {
            const now = await loadClothes(); // fresh, and find the line in it
            const i = now.findIndex(r => CLOTHES_COLUMNS.every(c => (r[c.name] || '') === (row[c.name] || '')));
            if (i < 0) throw new Error('that line has changed since this page loaded — reload (F5) and try again');
            if (!Number.isInteger(n) || n < 1 || n > piecesOf(now[i])) throw new Error(`How many must be 1 to ${piecesOf(now[i])}`);
            await saveClothes(sortClothes(settings, combineClothes(moveClothes(now, i, n, to)).rows));
            toast(`Moved ${n} ${row.Type || 'piece'} (${row.Size}) to ${to}`, 'ok');
        } catch (err) { return toast(`Couldn't move: ${err.message}`, 'bad'); }
        forget();
        renderClothes(el);
    });
    table = recordTable(el.querySelector('#clothes'), {
        rowActions: [{ label: 'Move…', title: 'Move some or all of these to another place', run: move }],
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
        // Lines for the same thing in the same place are combined (combineClothes); the table shows the result.
        save: async r => {
            const { rows: one, combined } = combineClothes(r);
            await saveClothes(one);
            r.splice(0, r.length, ...one); // the table keeps the rows it handed over
            showTotal(r);
            if (combined) toast(`Combined ${combined} line${combined === 1 ? '' : 's'} with another for the same size, type and place`, 'ok');
        },
    });
}
