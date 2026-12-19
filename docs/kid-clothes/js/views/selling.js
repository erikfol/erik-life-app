// Selling (#selling): each size with what's in it and its status (Keeping / To sell / Listed for sale), "Sold…" to
// record a sale (its clothes lines are taken off, and the size off the list if wanted), and the sizes sold before.
import { esc, toast } from '../../../shared/js/util.js';
import { recordTable } from '../../../shared/js/recordtable.js';
import { todayIso } from '../../../shared/js/dates.js';
import { STATUSES, SOLD_PATH, SOLD_COLUMNS, loadSettings, saveSettings, loadClothes, saveClothes, loadSold, saveSold,
    countUp, kidNext, sizesShown, sizeSummary } from '../clothes.js';

let table = null;
export const hasUnsavedEdits = () => !!table?.hasUnsavedEdits();
export const forget = () => { table = null; };

const STATUS_CLASS = { Keeping: 'keep', 'To sell': 'sell', 'Listed for sale': 'listed' };

export async function renderSelling(el) {
    el.innerHTML = '<p class="muted">Loading…</p>';
    const [settings, rows, sold] = await Promise.all([loadSettings(), loadClothes(), loadSold()]);
    const counts = countUp(rows);
    const sizes = sizesShown(settings, counts).filter(z => z); // a line without a size can't be sold as a size
    // Which kids wear a size now, or are next in it: selling it is probably a mistake.
    const kidsIn = z => settings.kids.flatMap(k => (k.sizes.includes(z) ? [`${k.name} (now)`] : kidNext(settings, k) === z ? [`${k.name} (next)`] : []));
    const statusOf = z => settings.sizes.find(s => s.name === z)?.status || 'Keeping';
    const whereOf = z => Object.entries(counts.size[z]?.where || {}).map(([l, n]) => `${l || 'no location'} ${n}`).join(', ');

    el.innerHTML = `
        <h1 class="page">Selling</h1>
        <p class="lead">Mark the sizes the kids have outgrown, and press <strong>Sold…</strong> once a size is sold: it's kept
            below, and its clothes come off the <a href="#clothes">Clothes</a> list.</p>
        <section>
            <h2>Sizes</h2>
            <div class="table-wrap"><table class="sell-table">
                <thead><tr><th>Size</th><th class="num">Pieces</th><th>Where</th><th>Kids in it</th><th>Status</th><th></th></tr></thead>
                <tbody>${sizes.map(z => `<tr class="${STATUS_CLASS[statusOf(z)] || ''}">
                    <th>${esc(z)}</th>
                    <td class="num">${counts.size[z]?.total || 0}</td>
                    <td>${esc(whereOf(z))}</td>
                    <td>${esc(kidsIn(z).join(', '))}</td>
                    <td><select data-status="${esc(z)}"${settings.sizes.some(s => s.name === z) ? '' : ' disabled title="Not on the sizes list (Lists page)"'}>
                        ${STATUSES.map(s => `<option${s === statusOf(z) ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></td>
                    <td><button type="button" class="small" data-sold="${esc(z)}">Sold…</button></td>
                </tr>`).join('') || '<tr><td colspan="6" class="muted">No sizes. Add them on the Lists page.</td></tr>'}</tbody>
            </table></div>
        </section>
        <section>
            <h2>Sold</h2>
            <p class="note">Kept in <code>${esc(SOLD_PATH)}</code>.</p>
            <div id="sold"></div>
        </section>
        <dialog id="sold-dialog" class="kc-dialog">
            <form method="dialog">
                <h2>Sold: <span data-sold-size></span></h2>
                <p class="muted" data-what></p>
                <div class="banner red" data-warn hidden></div>
                <label class="field">Date<input type="date" name="date" required></label>
                <label class="field">Sold to / where<input type="text" name="to" placeholder="Facebook Marketplace, a friend…"></label>
                <label class="field">Amount<input type="text" name="amount" inputmode="decimal" placeholder="0.00"></label>
                <label class="field">Notes<textarea name="notes" rows="2"></textarea></label>
                <label class="check"><input type="checkbox" name="drop" checked> Also take the size off the sizes list</label>
                <p class="note">Its clothes lines are taken off the Clothes page. The sale stays in the Sold table.</p>
                <div class="row"><span class="spacer"></span><button value="cancel" formnovalidate>Cancel</button><button value="ok" class="primary">Sold</button></div>
            </form>
        </dialog>`;

    el.querySelectorAll('[data-status]').forEach(sel => sel.addEventListener('change', async () => {
        const z = settings.sizes.find(s => s.name === sel.dataset.status);
        z.status = sel.value;
        try {
            await saveSettings(settings);
            toast(`${z.name}: ${z.status}`, 'ok');
        } catch (err) { toast(`Couldn't save: ${err.message}`, 'bad'); }
        sel.closest('tr').className = STATUS_CLASS[z.status] || '';
    }));

    const dlg = el.querySelector('#sold-dialog'), form = dlg.querySelector('form');
    let selling = ''; // the size the dialog is for
    el.querySelectorAll('[data-sold]').forEach(b => b.addEventListener('click', () => {
        if (hasUnsavedEdits()) return toast('Save or cancel the edits to the Sold table first', 'bad');
        const z = b.dataset.sold;
        form.reset();
        selling = z;
        form.date.value = todayIso();
        dlg.querySelector('[data-sold-size]').textContent = z;
        dlg.querySelector('[data-what]').textContent = sizeSummary(settings, counts, z);
        const kids = kidsIn(z), warn = dlg.querySelector('[data-warn]');
        warn.hidden = !kids.length;
        warn.textContent = kids.length ? `Careful: ${kids.join(', ')} ${kids.length === 1 ? 'is' : 'are'} in this size.` : '';
        form.drop.disabled = !settings.sizes.some(s => s.name === z);
        dlg.returnValue = ''; // Esc leaves the last answer in place otherwise
        dlg.showModal();
    }));
    dlg.addEventListener('close', async () => {
        if (dlg.returnValue !== 'ok') return;
        const z = selling, f = form;
        const amount = f.amount.value.replace(/[$,\s]/g, '');
        if (amount && !Number.isFinite(Number(amount))) return toast('The amount isn’t a number: nothing was saved', 'bad');
        const record = { Date: f.date.value, Size: z, 'Sold to': f.to.value.trim(), Amount: amount,
            'What was in it': sizeSummary(settings, counts, z), Notes: f.notes.value.trim() };
        try {
            // The sale first, so it's never lost; then the clothes and the size.
            await saveSold([record, ...await loadSold()]);
            await saveClothes((await loadClothes()).filter(r => (r.Size || '').trim() !== z));
            if (f.drop.checked && !f.drop.disabled) {
                const s = await loadSettings();
                s.sizes = s.sizes.filter(x => x.name !== z);
                await saveSettings(s);
            }
            toast(`Sold ${z}`, 'ok');
        } catch (err) { toast(`Couldn't finish: ${err.message}`, 'bad'); }
        forget();
        renderSelling(el);
    });

    table = recordTable(el.querySelector('#sold'), {
        columns: SOLD_COLUMNS,
        columnsId: 'kid-clothes/sold',
        rows: sold,
        save: r => saveSold(r),
    });
}
