// Health's red and yellow banners, for the Home page's counts and the menu colours. General Health, Dental and Eye, for
// each person: no future appointment (red) or one in the next two weeks (yellow), as their appointment banner, and
// Records with an I Owe amount not marked Paid (red), as their "You owe" banner. The HSA: an account
// whose activity isn't updated in STALE_DAYS (yellow) or VERY_STALE_DAYS (red), as its "Activity not updated" banners
// (views/section.js draws them from staleAccounts here).
import {
    SECTIONS, loadRecords, loadAccounts, appointmentsSection, accountSection, owedRecords, loadPeople, personSection, personHref,
} from './records.js';
import { money } from '../../shared/js/util.js';
import { appointmentStatus } from '../../shared/js/appointments.js';
import { inDays, daysBetween, dateOf } from '../../shared/js/dates.js';

// Like Bills Etc → Loan/CC → Credit Cards: an account whose newest entry, or the last time it was marked checked, is
// STALE_DAYS or more ago gets a yellow banner (red from VERY_STALE_DAYS), so you know to look at its activity.
export const STALE_DAYS = 20, VERY_STALE_DAYS = 40;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const daysSince = iso => daysBetween(dateOf(iso), new Date());

/** Accounts to look at, longest first: [{ a, lastEntry, checked, days }]; entries: { account id: rows }. */
export function staleAccounts(list, entries) {
    return list.map(a => {
        const lastEntry = (entries[a.id] || []).map(r => r.Date).filter(d => ISO.test(d || '')).sort().at(-1) || null;
        const checked = ISO.test(a.activityChecked || '') ? a.activityChecked : null;
        const last = [lastEntry, checked].filter(Boolean).sort().at(-1);
        return { a, lastEntry, checked, days: last ? daysSince(last) : Infinity };
    }).filter(x => x.days >= STALE_DAYS).sort((x, y) => y.days - x.days);
}


/** [{ level: 'red' | 'yellow', text, href }] (href: the page it's on; General Health, Dental and Eye: the person's) */
export default async function alerts() {
    const people = await loadPeople(false);
    // each section, or each person's pages of it (named when there's more than one person)
    const pages = SECTIONS.flatMap(s => (s.people
        ? people.map(p => ({ s: personSection(s, p), label: people.length > 1 ? `${s.label} (${p.name})` : s.label, href: personHref(s, p, people) }))
        : [{ s, label: s.label, href: `#${s.id}` }]));
    const lists = await Promise.all(pages.map(async ({ s, label, href }) => {
        const out = [];
        if (s.appointments) {
            const st = appointmentStatus(await loadRecords(appointmentsSection(s), false));
            if (st.level === 'none') out.push({ level: 'red', text: `${label}: no future appointment`, href });
            else if (st.level === 'soon') out.push({ level: 'yellow', text: `${label}: appointment ${inDays(st.days)}`, href });
        }
        if (s.columns.some(c => c.name === 'I Owe')) {
            const owed = owedRecords(await loadRecords(s, false));
            if (owed.rows.length) out.push({ level: 'red', text: `${label}: you owe ${money(owed.total)} (not paid)`, href });
        }
        if (s.accounts) {
            const list = await loadAccounts(s, false);
            const rows = await Promise.all(list.map(a => loadRecords(accountSection(s, a), false)));
            const entries = Object.fromEntries(list.map((a, i) => [a.id, rows[i]]));
            for (const x of staleAccounts(list, entries)) {
                out.push({ level: x.days >= VERY_STALE_DAYS ? 'red' : 'yellow',
                    text: `${s.label}, ${x.a.title}: activity not updated${Number.isFinite(x.days) ? ` in ${x.days} days` : ' (no entries yet)'}`, href: `#${s.id}` });
            }
        }
        return out;
    }));
    return lists.flat();
}
