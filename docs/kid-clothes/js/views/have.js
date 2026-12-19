// What we have (#have): for clothes and for shoes, each kid's sizes now (one, or more when between sizes) and next with
// what's short in them, every size's count of each type, and where each size is kept.
import { esc, toast } from '../../../shared/js/util.js';
import { KINDS, loadSettings, saveSettings, loadLines, forKind, countUp, kidSizes, kidNext, shortOf, totalIn, sizesShown,
    typesShown, locationsShown } from '../clothes.js';

const sizeName = z => z || '(no size)';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const whereText = where => Object.entries(where).map(([l, n]) => `${l || 'no location'}: ${n}`).join('\n');

/** What's short in a kid's sizes (several are counted together), for the kid's card. ks: the kind's settings. */
function sizeBox(K, ks, counts, label, sizes) {
    const notes = Object.fromEntries(ks.types.map(t => [t.name, t.notes])); // a type's note shows when pointed at
    if (!sizes.length) return `<div class="kid-size"><h4>${label}: <span class="muted">—</span></h4></div>`;
    const short = shortOf(ks, counts, sizes);
    const wanted = ks.types.some(t => t.want > 0);
    return `<div class="kid-size">
        <h4>${label}: ${sizes.map(z => `<span class="size-tag">${esc(z)}</span>`).join(' + ')} <span class="muted">· ${plural(totalIn(counts, sizes), K.piece)}${
            sizes.length > 1 ? ', counted together' : ''}</span></h4>
        ${!wanted ? '<p class="muted">Set how many of each type you want on the Lists page to see what’s short.</p>'
        : short.length ? `<ul class="short-list">${short.map(x => `<li class="${x.have ? 'low' : 'none'}"${notes[x.type] ? ` title="${esc(notes[x.type])}"` : ''}><strong>${esc(x.type)}</strong>
            ${x.have ? `${x.have} of ${x.want}` : `none (want ${x.want})`}</li>`).join('')}</ul>`
        : '<p class="enough">✓ Enough of everything</p>'}
    </div>`;
}

/** One kind's part of a kid's card: its size buttons and the Now and Next boxes. */
function kidPart(K, ks, counts, i) {
    const k = ks.kids[i], next = kidNext(ks, k);
    return `<div class="kid-kind">
        <div class="kid-now"><span>${esc(K.title)} now</span>${ks.sizes.map(z => `<button type="button" class="size-pick${k.sizes.includes(z.name) ? ' on' : ''}"
            data-kid="${i}" data-kind="${K.id}" data-size="${esc(z.name)}" aria-pressed="${k.sizes.includes(z.name)}">${esc(z.name)}</button>`).join('')
            || '<span class="muted">no sizes on the Lists page</span>'}</div>
        ${sizeBox(K, ks, counts, 'Now', kidSizes(ks, k))}
        ${sizeBox(K, ks, counts, 'Next', next ? [next] : [])}
    </div>`;
}

/** One kind's Every size grid and Where table (or a line saying there's nothing yet). */
function kindTables(K, ks, rows, counts) {
    const sizes = sizesShown(ks, counts), types = typesShown(ks, counts), locs = locationsShown(ks, counts);
    if (!rows.length) return `<section><h2>${esc(K.title)}: every size</h2><p class="muted">Nothing listed yet. Add ${esc(K.what)} on the
        <a href="#${K.id}">${esc(K.title)}</a> page.</p></section>`;
    // Size → the kids wearing it now or next, for the column heads.
    const tags = {};
    for (const k of ks.kids) {
        for (const z of k.sizes) (tags[z] ??= []).push({ kid: k.name, when: 'now' });
        const next = kidNext(ks, k);
        if (next) (tags[next] ??= []).push({ kid: k.name, when: 'next' });
    }
    const want = Object.fromEntries(ks.types.map(t => [t.name, t.want]));
    const notes = Object.fromEntries(ks.types.map(t => [t.name, t.notes]));
    const head = sizes.map(z => `<th class="num">${esc(sizeName(z))}${(tags[z] || []).map(t =>
        `<span class="kid-tag ${t.when}" title="${esc(`${t.kid} ${t.when === 'now' ? 'wears this now' : 'is next in this'}`)}">${esc(t.kid)} ${t.when}</span>`).join('')}</th>`).join('');
    const cell = (z, t) => {
        const c = counts.size[z]?.type[t], n = c?.n || 0;
        // Coloured only in the sizes a kid wears now or next, where it matters.
        const cls = tags[z] && want[t] ? (n === 0 ? 'none' : n < want[t] ? 'low' : 'ok') : '';
        return `<td class="num ${cls}"${c ? ` title="${esc(whereText(c.where))}"` : ''}>${n || '<span class="faint">·</span>'}</td>`;
    };
    const withItems = sizes.filter(z => counts.size[z]?.total);
    return `<section><h2>${esc(K.title)}: every size</h2>
        <div class="table-wrap"><table class="size-grid">
        <thead><tr><th>Type</th><th class="num" title="How many of each a kid should have in a size (set on the Lists page)">Want</th>${head}</tr></thead>
        <tbody>${types.map(t => `<tr><th>${esc(t || '(no type)')}${notes[t] ? `<div class="type-note">${esc(notes[t])}</div>` : ''}</th><td class="num muted">${want[t] || ''}</td>${sizes.map(z => cell(z, t)).join('')}</tr>`).join('')}</tbody>
        <tfoot><tr><th>Total</th><td></td>${sizes.map(z => `<td class="num"><strong>${counts.size[z]?.total || 0}</strong></td>`).join('')}</tr></tfoot>
        </table></div>
        <p class="note">Point at a number to see where those are. Red = none, yellow = fewer than wanted (only in the sizes a kid wears now or next).</p></section>
        <section><h2>Where the ${esc(K.what)} are</h2>
        <div class="table-wrap"><table class="size-grid where-grid">
        <thead><tr><th>Size</th>${locs.map(l => `<th class="num">${esc(l || '(no location)')}</th>`).join('')}<th class="num">Total</th></tr></thead>
        <tbody>${withItems.map(z => `<tr><th>${esc(sizeName(z))}</th>${locs.map(l => `<td class="num">${counts.size[z].where[l] || '<span class="faint">·</span>'}</td>`).join('')}
            <td class="num"><strong>${counts.size[z].total}</strong></td></tr>`).join('')}</tbody>
        </table></div></section>`;
}

export async function renderHave(el) {
    el.innerHTML = '<p class="muted">Loading…</p>';
    const [settings, clothes, shoes] = await Promise.all([loadSettings(), loadLines('clothes'), loadLines('shoes')]);
    const kinds = [{ K: KINDS.clothes, rows: clothes }, { K: KINDS.shoes, rows: shoes }]
        .map(x => ({ ...x, ks: forKind(settings, x.K.id), counts: countUp(x.rows) }));
    const [c, s] = kinds;

    const kidsHtml = settings.kids.length ? `<div class="kid-grid">${settings.kids.map((k, i) => `
        <div class="kid-card">
            <h3>${esc(k.name)}</h3>
            ${kinds.map(x => kidPart(x.K, x.ks, x.counts, i)).join('')}
        </div>`).join('')}</div>`
        : '<div class="banner blue">No kids yet. Add them on the <a href="#lists">Lists</a> page.</div>';

    el.innerHTML = `
        <h1 class="page">What we have</h1>
        <p class="lead">${plural(c.counts.total, 'piece')} of clothing and ${plural(s.counts.total, 'pair')} of shoes. Add and change them on the
            <a href="#clothes">Clothes</a> and <a href="#shoes">Shoes</a> pages.</p>
        <section><h2>Kids</h2>${kidsHtml}</section>
        ${kinds.map(x => kindTables(x.K, x.ks, x.rows, x.counts)).join('')}`;

    // A size button turns that size on or off for the kid (several can be on, e.g. between 7 and 8).
    el.querySelectorAll('[data-kid]').forEach(b => b.addEventListener('click', async () => {
        const K = KINDS[b.dataset.kind], ks = forKind(settings, K.id), k = settings.kids[+b.dataset.kid], z = b.dataset.size;
        const now = k[K.kid];
        k[K.kid] = kidSizes(ks, { sizes: now.includes(z) ? now.filter(x => x !== z) : [...now, z] }); // kept smallest first
        b.disabled = true;
        try {
            await saveSettings(settings);
            toast(`${k.name}: ${K.what} ${k[K.kid].join(' + ') || 'no size set'} now`, 'ok');
        } catch (err) { toast(`Couldn't save: ${err.message}`, 'bad'); }
        renderHave(el);
    }));
}
