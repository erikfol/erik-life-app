// Selling (#selling): each clothing size and shoe size with what's in it and its status (Keeping / To sell / Listed for
// sale), "Sold…" to record a sale (its lines are taken off, and the size off the list if wanted), and the sizes sold before.
import { esc, toast } from '../../../shared/js/util.js';
import { recordTable } from '../../../shared/js/recordtable.js';
import { todayIso } from '../../../shared/js/dates.js';
import { KINDS, STATUSES, SOLD_PATH, SOLD_COLUMNS, loadSettings, saveSettings, loadLines, saveLines, loadSold, saveSold,
    forKind, countUp, kidNext, sizesShown, sizeSummary } from '../clothes.js';

let table = null;
export const hasUnsavedEdits = () => !!table?.hasUnsavedEdits();
export const forget = () => { table = null; };

const STATUS_CLASS = { Keeping: 'keep', 'To sell': 'sell', 'Listed for sale': 'listed' };

export async function renderSelling(el) {
    el.innerHTML = '<p class="muted">Loading…</p>';
    const [settings, clothes, shoes, sold] = await Promise.all([loadSettings(), loadLines('clothes'), loadLines('shoes'), loadSold()]);
    const kinds = Object.fromEntries([['clothes', clothes], ['shoes', shoes]].map(([id, rows]) => {
        const ks = forKind(settings, id), counts = countUp(rows);
        return [id, { K: KINDS[id], ks, counts, sizes: sizesShown(ks, counts).filter(z => z) }]; // a line without a size can't be sold as one
    }));
    // Which kids wear a size now, or are next in it: selling it is probably a mistake.
    const kidsIn = (x, z) => x.ks.kids.flatMap(k => (k.sizes.includes(z) ? [`${k.name} (now)`] : kidNext(x.ks, k) === z ? [`${k.name} (next)`] : []));
    const statusOf = (x, z) => x.ks.sizes.find(s => s.name === z)?.status || 'Keeping';
    const whereOf = (x, z) => Object.entries(x.counts.size[z]?.where || {}).map(([l, n]) => `${l || 'no location'} ${n}`).join(', ');
    const sizeTable = x => `<section>
        <h2>${x.K.id === 'shoes' ? 'Shoe sizes' : 'Clothing sizes'}</h2>
        <div class="table-wrap"><table class="sell-table">
            <thead><tr><th>Size</th><th class="num">${x.K.id === 'shoes' ? 'Pairs' : 'Pieces'}</th><th>Where</th><th>Kids in it</th><th>Status</th><th></th></tr></thead>
            <tbody>${x.sizes.map(z => `<tr class="${STATUS_CLASS[statusOf(x, z)] || ''}">
                <th>${esc(z)}</th>
                <td class="num">${x.counts.size[z]?.total || 0}</td>
                <td>${esc(whereOf(x, z))}</td>
                <td>${esc(kidsIn(x, z).join(', '))}</td>
                <td><select data-status="${esc(z)}" data-kind="${x.K.id}"${x.ks.sizes.some(s => s.name === z) ? '' : ' disabled title="Not on the sizes list (Lists page)"'}>
                    ${STATUSES.map(s => `<option${s === statusOf(x, z) ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></td>
                <td><button type="button" class="small" data-sold="${esc(z)}" data-kind="${x.K.id}">Sold…</button></td>
            </tr>`).join('') || '<tr><td colspan="6" class="muted">No sizes. Add them on the Lists page.</td></tr>'}</tbody>
        </table></div>
    </section>`;

    el.innerHTML = `
        <h1 class="page">Selling</h1>
        <p class="lead">Mark the sizes the kids have outgrown, and press <strong>Sold…</strong> once a size is sold: it's kept
            below, and its lines come off the <a href="#clothes">Clothes</a> or <a href="#shoes">Shoes</a> page.</p>
        ${sizeTable(kinds.clothes)}
        ${sizeTable(kinds.shoes)}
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
                <p class="note" data-sold-note></p>
                <div class="row"><span class="spacer"></span><button value="cancel" formnovalidate>Cancel</button><button value="ok" class="primary">Sold</button></div>
            </form>
        </dialog>`;

    el.querySelectorAll('[data-status]').forEach(sel => sel.addEventListener('change', async () => {
        const K = KINDS[sel.dataset.kind], z = settings[K.sizes].find(s => s.name === sel.dataset.status);
        z.status = sel.value;
        try {
            await saveSettings(settings);
            toast(`${z.name}: ${z.status}`, 'ok');
        } catch (err) { toast(`Couldn't save: ${err.message}`, 'bad'); }
        sel.closest('tr').className = STATUS_CLASS[z.status] || '';
    }));

    const dlg = el.querySelector('#sold-dialog'), form = dlg.querySelector('form');
    let selling = null; // { x, z }: the kind and size the dialog is for
    const label = (x, z) => (x.K.id === 'shoes' ? `${z} shoes` : z);
    const summary = (x, z) => sizeSummary(x.ks, x.counts, z, x.K.id === 'shoes' ? 'pairs' : 'pieces');
    el.querySelectorAll('[data-sold]').forEach(b => b.addEventListener('click', () => {
        if (hasUnsavedEdits()) return toast('Save or cancel the edits to the Sold table first', 'bad');
        const x = kinds[b.dataset.kind], z = b.dataset.sold;
        form.reset();
        selling = { x, z };
        form.date.value = todayIso();
        dlg.querySelector('[data-sold-size]').textContent = label(x, z);
        dlg.querySelector('[data-what]').textContent = summary(x, z);
        dlg.querySelector('[data-sold-note]').textContent = `Its lines are taken off the ${x.K.title} page. The sale stays in the Sold table.`;
        const kids = kidsIn(x, z), warn = dlg.querySelector('[data-warn]');
        warn.hidden = !kids.length;
        warn.textContent = kids.length ? `Careful: ${kids.join(', ')} ${kids.length === 1 ? 'is' : 'are'} in this size.` : '';
        form.drop.disabled = !x.ks.sizes.some(s => s.name === z);
        dlg.returnValue = ''; // Esc leaves the last answer in place otherwise
        dlg.showModal();
    }));
    dlg.addEventListener('close', async () => {
        if (dlg.returnValue !== 'ok' || !selling) return;
        const { x, z } = selling, f = form, K = x.K;
        selling = null;
        const amount = f.amount.value.replace(/[$,\s]/g, '');
        if (amount && !Number.isFinite(Number(amount))) return toast('The amount isn’t a number: nothing was saved', 'bad');
        const record = { Date: f.date.value, Size: label(x, z), 'Sold to': f.to.value.trim(), Amount: amount,
            'What was in it': summary(x, z), Notes: f.notes.value.trim() };
        try {
            // The sale first, so it's never lost; then the lines and the size.
            await saveSold([record, ...await loadSold()]);
            await saveLines(K.id, (await loadLines(K.id)).filter(r => (r.Size || '').trim() !== z));
            if (f.drop.checked && !f.drop.disabled) {
                const s = await loadSettings();
                s[K.sizes] = s[K.sizes].filter(y => y.name !== z);
                s.kids.forEach(k => { k[K.kid] = k[K.kid].filter(y => y !== z); });
                await saveSettings(s);
            }
            toast(`Sold ${label(x, z)}`, 'ok');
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
