// Health records: one CSV per section in inputs/health/ of the connected folder (kept out of git like all of inputs/).
import * as fs from '../../shared/js/fs.js';
import { tableRows, tableCSV } from '../../shared/js/csv.js';
import { readTracked, writeTracked } from '../../shared/js/fileguard.js';

export const HEALTH_DIR = 'inputs/health';
export const LOCATIONS_PATH = `${HEALTH_DIR}/locations.json`;
export const INFO_PATH = `${HEALTH_DIR}/info.json`; // the General information box of each section that has one
const DEFAULT_LOCATIONS = ['Head', 'Lips', 'Stomach', 'Arm', 'Leg', 'Penis'];

// Future appointments (General Health, Dental, Eye), like a pet's: Pets' columns, with Health's "Additional Notes".
const APPOINTMENT_COLUMNS = [
    { name: 'Date', kind: 'date' },
    { name: 'Time', kind: 'suggest' },
    { name: 'Location', kind: 'suggest' }, // where it is (offers the ones used before), not General Health's body locations
    { name: 'Description', kind: 'text' },
    { name: 'Additional Notes', kind: 'text' },
];

// The Records of General Health, Dental and Eye: each visit, where (the office: offers the ones used before, not
// General Health's body locations), what it cost, what was paid out of pocket, and what you still owe and whether
// that's paid (green Paid, red Not paid; see owedRecords).
const RECORD_COLUMNS = [
    { name: 'Date', kind: 'date' },
    { name: 'Description', kind: 'text' },
    { name: 'Location', kind: 'suggest' },
    { name: 'Total Cost', kind: 'money' },
    { name: 'Out of Pocket', kind: 'money' },
    { name: 'I Owe', kind: 'money' },
    { name: 'Paid?', kind: 'choice', badge: v => (v === 'Paid' ? 'paid' : v === 'Not paid' ? 'not-paid' : '') },
    { name: 'Additional Notes', kind: 'text' },
    { name: 'Invoices', kind: 'files', noun: 'invoice' },
];
// Dental's Records split the cost: what was paid at the dentist, and what Cigna still has to pay (this column was
// "Out of Pocket"; `was` reads a file saved under the old name, and the next save writes the new one).
const DENTAL_RECORD_COLUMNS = RECORD_COLUMNS.flatMap(c => (c.name === 'Total Cost' ? [c, { name: 'Paid at Dr', kind: 'money' }]
    : c.name === 'Out of Pocket' ? [{ ...c, name: 'Due from Cigna', was: 'Out of Pocket' }] : [c]));
/** The Records' Paid? dropdown (for the record table's choices). */
export const PAID_CHOICES = { 'Paid?': { list: ['Paid', 'Not paid'], noun: 'status' } };

/**
 * What a section's Records still owe: { rows (each with an I Owe amount not marked Paid), total }. Its pages show
 * a red banner for them, and the Home page counts it (alerts.js).
 */
export function owedRecords(rows) {
    const owe = r => parseFloat(String(r['I Owe'] ?? '').replace(/[$,\s]/g, ''));
    const owed = rows.filter(r => owe(r) > 0 && r['Paid?'] !== 'Paid');
    return { rows: owed, total: owed.reduce((t, r) => t + owe(r), 0), owe };
}

// Column kinds are the shared record table's (shared/js/recordtable.js). `info`: the General information fields a
// section starts with (any can be renamed or removed). `notes`: a second table after Records ({ label, path, columns }).
// `people`: kept for each person on the people list (a pill each), every one in files of their own (personSection).
export const SECTIONS = [
    { id: 'general', label: 'General Health', path: `${HEALTH_DIR}/general_records.csv`, people: true,
        info: ['Doctor', 'Practice', 'Phone', 'Address', 'Website', 'Blood Type', 'Allergies', 'Medications', 'Notes'], columns: RECORD_COLUMNS,
        // General Health's first table (it was its Records): notes by body location (the Location list in locations.json)
        notes: { label: 'Personal Notes', path: `${HEALTH_DIR}/general_health.csv`, columns: [
            { name: 'Date', kind: 'date' },
            { name: 'Location', kind: 'choice' },
            { name: 'Description', kind: 'text' },
            { name: 'Additional Notes', kind: 'text' },
        ] },
        appointments: { path: `${HEALTH_DIR}/general_appointments.csv`, columns: APPOINTMENT_COLUMNS } },
    { id: 'dental', label: 'Dental', path: `${HEALTH_DIR}/dental.csv`, people: true,
        info: ['Dentist', 'Office', 'Phone', 'Address', 'Website', 'Notes'], columns: DENTAL_RECORD_COLUMNS,
        appointments: { path: `${HEALTH_DIR}/dental_appointments.csv`, columns: APPOINTMENT_COLUMNS } },
    { id: 'eye', label: 'Eye', path: `${HEALTH_DIR}/eye.csv`, people: true,
        info: ['Eye Doctor', 'Office', 'Phone', 'Address', 'Website', 'Prescription', 'Notes'], columns: RECORD_COLUMNS,
        appointments: { path: `${HEALTH_DIR}/eye_appointments.csv`, columns: APPOINTMENT_COLUMNS } },
    // Several accounts (FLORES, WealthCare…), each with its own entries file; see loadAccounts.
    { id: 'hsa', label: 'Health Savings Account (HSA)', accounts: `${HEALTH_DIR}/hsa.json`, balance: accountBalance, columns: [
        { name: 'Date', kind: 'date' },
        { name: 'Type', kind: 'suggest', suggestions: ['Deposit', 'Charge'] }, // or anything typed in
        { name: 'Description', kind: 'text' },
        { name: 'Amount', kind: 'money' },
        { name: 'Additional Notes', kind: 'text' },
        { name: 'Invoices', kind: 'files', noun: 'invoice' },
    ] },
];
/** Where a section's invoices are kept (an HSA account's, or a person's with a prefix, in a folder of its own). */
export function invoicesDir(section, account = null) {
    const own = account ? account.id : section.person?.prefix;
    return `${HEALTH_DIR}/invoices/${section.id}${own ? '-' + own : ''}`;
}

// The people General Health, Dental and Eye are kept for: [{ id, name, prefix }], a pill each on those pages. A
// person's files are the section's with their prefix in front (Records sam-dental.csv, General information
// sam-info.json); prefix '' = the files without one, the records kept before there was a list. The names are
// kept in inputs/ only, never in the code (the site is public). Until the list is saved there's just one person.
export const PEOPLE_PATH = `${HEALTH_DIR}/people.json`;
const START_PEOPLE = [{ id: 'me', name: 'Me', prefix: '' }];

export async function loadPeople(track = true) {
    const text = track ? await readTracked(PEOPLE_PATH) : await fs.readText(PEOPLE_PATH);
    const list = text === null ? null : JSON.parse(text).people;
    return Array.isArray(list) && list.length ? list : START_PEOPLE.map(p => ({ ...p }));
}

export async function savePeople(list) {
    await writeTracked(PEOPLE_PATH, JSON.stringify({ people: list }, null, 2) + '\n');
}

/** A new person called `name`, with an id and a file prefix of their own ('Sam' → sam, sam-dental.csv). */
export function newPerson(list, name) {
    const base = slug(name) || 'person';
    let id = base;
    // 'add' is the ＋ Add person page's address; a prefix left by someone removed is free again (their files come back)
    for (let n = 2; id === 'add' || list.some(p => p.id === id || p.prefix === id); n++) id = `${base}-${n}`;
    return { id, name, prefix: id };
}

/** `path` (a file in inputs/health/) as `person`'s: their prefix in front of the file name. */
const personFile = (person, path) => (person.prefix ? path.replace(/[^/]+$/, name => `${person.prefix}-${name}`) : path);

/** A section as one person's pages: the same tables, in that person's files. */
export const personSection = (section, person) => ({
    ...section, person, path: personFile(person, section.path),
    ...(section.appointments ? { appointments: { ...section.appointments, path: personFile(person, section.appointments.path) } } : {}),
    ...(section.notes ? { notes: { ...section.notes, path: personFile(person, section.notes.path) } } : {}),
});

/** The address of a person's page in a section: the first person's is the section's own (#dental), others' #dental/<id>. */
export const personHref = (section, person, people) => `#${section.id}${person === people[0] ? '' : '/' + person.id}`;

/** Where a person's General information is kept. */
export const infoPath = (person = null) => (person ? personFile(person, INFO_PATH) : INFO_PATH);

/** A section's `notes` table (General Health's Personal Notes) as a table of its own. */
export const notesSection = section => ({ ...section, ...section.notes });

const names = section => section.columns.map(c => c.name);

/**
 * The HSA's total balance: a Deposit adds its Amount and a Charge takes it away (the Type decides, so a charge typed
 * as -50 still counts as 50 out). Entries of any other Type could be either, so they aren't counted.
 * Returns { balance, deposits, charges, other } — other: how many entries with an amount were left out.
 */
function accountBalance(rows) {
    const t = { balance: 0, deposits: 0, charges: 0, other: 0 };
    for (const r of rows) {
        const s = String(r.Amount ?? '').replace(/[$,]/g, '').trim();
        const n = s === '' ? NaN : Math.abs(Number(s));
        if (Number.isNaN(n)) continue;
        const type = (r.Type || '').trim().toLowerCase();
        if (type === 'deposit') t.deposits += n;
        else if (type === 'charge') t.charges += n;
        else t.other++;
    }
    t.balance = t.deposits - t.charges;
    return t;
}

/**
 * Rows of a section's file ([] when it doesn't exist yet); columns the file lacks read as blank (or from the column's
 * old name, `was`, if it was renamed).
 * track: false for read-only use, so the save guard keeps the version this page is editing.
 */
export async function loadRecords(section, track = true) {
    const text = track ? await readTracked(section.path) : await fs.readText(section.path);
    if (text === null) return [];
    return tableRows(text, names(section), { was: Object.fromEntries(section.columns.filter(c => c.was).map(c => [c.name, c.was])) });
}

export async function saveRecords(section, rows) {
    await writeTracked(section.path, tableCSV(names(section), rows));
}

/**
 * A section's accounts (the HSA's): [{ id, title, accountNumber, hint, linkText, url, file }] — who holds it, its number, a sign-in hint, its
 * website, and the CSV in inputs/health/ its entries are kept in. Kept in inputs/ like the records, never in the code
 * (the site is public).
 */
export async function loadAccounts(section, track = true) {
    const text = track ? await readTracked(section.accounts) : await fs.readText(section.accounts);
    if (text === null) return [];
    const data = JSON.parse(text);
    if (Array.isArray(data.accounts)) return data.accounts;
    // the first version held one account, with its entries in hsa.csv
    return data.title || data.url ? [{ id: slug(data.title) || 'account', file: 'hsa.csv', ...data }] : [];
}

export async function saveAccounts(section, list) {
    await writeTracked(section.accounts, JSON.stringify({ accounts: list }, null, 2) + '\n');
}

const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** A new account called `title`, with an id and an entries file of its own ('WealthCare' → hsa-wealthcare.csv). */
export function newAccount(section, list, title) {
    const base = slug(title) || 'account';
    let id = base;
    for (let n = 2; list.some(a => a.id === id); n++) id = `${base}-${n}`;
    return { id, title, file: `${section.id}-${id}.csv` };
}

/** A section's future appointments as a table of their own (loadRecords / saveRecords take it like a section). */
export const appointmentsSection = section => ({ ...section, ...section.appointments });

/** The section as one account's table: same columns, that account's file. */
export const accountSection = (section, account) => ({ ...section, path: `${HEALTH_DIR}/${account.file}` });

/**
 * Every section's General information: { sections: { section id: [{ label, value }] }, links: { section id: [{ linkText,
 * url, hint }] } }. A section not saved yet starts with its `info` fields, blank. links: websites next to the box's
 * heading with their sign-in hints, like a Loan/CC card's (kept in inputs/, never in the code: the site is public); a
 * section saved when it had one link holds { linkText, url, hint }, read as a list of one.
 * person: whose (each has a file of their own, infoPath); track: false for read-only use.
 */
export async function loadInfo(person = null, track = true) {
    const path = infoPath(person);
    const text = track ? await readTracked(path) : await fs.readText(path);
    const saved = text === null ? {} : JSON.parse(text);
    const sections = saved.sections || {};
    return {
        sections: Object.fromEntries(SECTIONS.filter(s => s.info).map(s => [s.id,
            Array.isArray(sections[s.id]) ? sections[s.id] : s.info.map(label => ({ label, value: '' }))])),
        links: Object.fromEntries(Object.entries(saved.links || {}).map(([id, l]) => [id, Array.isArray(l) ? l : [l]])),
    };
}

export async function saveInfo(data, person = null) {
    await writeTracked(infoPath(person), JSON.stringify({ sections: data.sections, links: data.links }, null, 2) + '\n');
}

export async function loadLocations() {
    const text = await readTracked(LOCATIONS_PATH);
    if (text === null) return [...DEFAULT_LOCATIONS];
    const list = JSON.parse(text).locations;
    return Array.isArray(list) ? list : [...DEFAULT_LOCATIONS];
}

export async function saveLocations(list) {
    await writeTracked(LOCATIONS_PATH, JSON.stringify({ locations: list }, null, 2) + '\n');
}
