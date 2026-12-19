// Kid Clothes' counting (docs/kid-clothes/js/clothes.js): pieces per size, type and place, a kid's next size, and
// what's short in a size. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSettings, countUp, nextSize, kidNext, kidSizes, shortOf, piecesOf, sizeSummary, sizesShown } from '../docs/kid-clothes/js/clothes.js';

const settings = cleanSettings({
    kids: [{ name: 'A', size: '7' }, { name: 'B', sizes: ['8', '7', ''] }], // A: a file from before several sizes
    sizes: ['6', { name: '7', status: 'To sell' }, '8'],
    types: [['Pants', 3], { name: 'Shorts', want: 2, notes: ' summer ' }, { name: 'Hats' }],
    locations: ['Dresser', 'Attic'],
});
const rows = [
    { Size: '7', Type: 'Pants', 'How many': '2', Location: 'Dresser' },
    { Size: '7', Type: 'Pants', 'How many': '', Location: 'Attic' }, // blank = 1
    { Size: '8', Type: 'Shorts', 'How many': '1', Location: 'Attic' },
    { Size: '10', Type: 'Hats', 'How many': '4', Location: 'Attic' }, // a size not on the list
];

test('settings of any shape come out the same', () => {
    assert.deepEqual(settings.kids, [{ name: 'A', sizes: ['7'], shoeSizes: [] }, { name: 'B', sizes: ['8', '7'], shoeSizes: [] }]);
    assert.deepEqual(settings.sizes, [{ name: '6', status: 'Keeping' }, { name: '7', status: 'To sell' }, { name: '8', status: 'Keeping' }]);
    assert.deepEqual(settings.types, [{ name: 'Pants', want: 3, notes: '' }, { name: 'Shorts', want: 2, notes: 'summer' }, { name: 'Hats', want: 0, notes: '' }]);
    assert.deepEqual(settings.locations, ['Dresser', 'Attic']);
});

test('pieces are counted by size, type and place', () => {
    assert.equal(piecesOf({ 'How many': '' }), 1);
    const c = countUp(rows);
    assert.equal(c.total, 8);
    assert.equal(c.size['7'].total, 3);
    assert.deepEqual(c.size['7'].type.Pants.where, { Dresser: 2, Attic: 1 });
    assert.deepEqual(sizesShown(settings, c), ['6', '7', '8', '10']);
    assert.equal(sizeSummary(settings, c, '7'), '3 pieces: 3 Pants (Dresser 2, Attic 1)');
});

test('next size and what is short', () => {
    assert.equal(nextSize(settings, '7'), '8');
    assert.equal(nextSize(settings, '8'), '');
    const c = countUp(rows);
    // In 8: no Pants (want 3) comes first, then Shorts 1 of 2; Hats aren't wanted.
    assert.deepEqual(shortOf(settings, c, '8'), [{ type: 'Pants', have: 0, want: 3 }, { type: 'Shorts', have: 1, want: 2 }]);
    assert.deepEqual(shortOf(settings, c, '7'), [{ type: 'Shorts', have: 0, want: 2 }]);
});

test('a kid between sizes: both counted together, next is after the bigger one', () => {
    const b = settings.kids[1], c = countUp(rows);
    assert.deepEqual(kidSizes(settings, b), ['7', '8']);
    assert.equal(kidNext(settings, b), '');
    assert.equal(kidNext(settings, settings.kids[0]), '8');
    // 7 + 8: Pants 3 (enough), Shorts 1 of 2.
    assert.deepEqual(shortOf(settings, c, ['7', '8']), [{ type: 'Shorts', have: 1, want: 2 }]);
});

test('clothes lines keep together: size, then type, then location, as on the lists', async () => {
    const { sortClothes } = await import('../docs/kid-clothes/js/clothes.js');
    const lines = [
        { Size: '8', Type: 'Shorts', Location: 'Attic' },
        { Size: '7', Type: 'Shorts', Location: 'Attic' },
        { Size: 'XL', Type: 'Pants', Location: '' }, // not on the sizes list: after the listed ones
        { Size: '7', Type: 'Pants', Location: 'Attic' },
        { Size: '7', Type: 'Pants', Location: 'Dresser' },
        { Size: '', Type: 'Pants', Location: '' }, // no size: last
    ];
    assert.deepEqual(sortClothes(settings, lines).map(r => `${r.Size}/${r.Type}/${r.Location}`),
        ['7/Pants/Dresser', '7/Pants/Attic', '7/Shorts/Attic', '8/Shorts/Attic', 'XL/Pants/', '/Pants/']);
});

test('moving pieces: part of a line, all of it, onto a line already there', async () => {
    const { moveClothes } = await import('../docs/kid-clothes/js/clothes.js');
    const lines = [
        { Size: 'XS', Type: 'T-shirts', 'How many': '2', Location: 'Closet A', Notes: 'red' },
        { Size: 'XS', Type: 'T-shirts', 'How many': '1', Location: 'Closet B', Notes: '' },
        { Size: 'XS', Type: 'Pants', 'How many': '', Location: 'Closet A', Notes: '' }, // blank = 1
    ];
    const show = r => r.map(x => `${x.Type}/${x['How many']}/${x.Location}/${x.Notes}`);
    // 1 of 2 to B: onto B's line, notes with it
    assert.deepEqual(show(moveClothes(lines, 0, 1, 'Closet B')), ['T-shirts/1/Closet A/red', 'T-shirts/2/Closet B/red', 'Pants//Closet A/']);
    // all of them to B: A's line goes
    assert.deepEqual(show(moveClothes(lines, 0, 2, 'Closet B')), ['T-shirts/3/Closet B/red', 'Pants//Closet A/']);
    // 1 of 2 to a new place: a new line after it
    assert.deepEqual(show(moveClothes(lines, 0, 1, 'Attic')), ['T-shirts/1/Closet A/red', 'T-shirts/1/Attic/red', 'T-shirts/1/Closet B/', 'Pants//Closet A/']);
    // the whole line to a new place: it just changes place
    assert.deepEqual(show(moveClothes(lines, 2, 1, 'Attic')), ['T-shirts/2/Closet A/red', 'T-shirts/1/Closet B/', 'Pants/1/Attic/']);
    assert.equal(lines[0]['How many'], '2'); // the rows passed in are left alone
    assert.throws(() => moveClothes(lines, 0, 3, 'Attic'));
});

test('lines for the same thing in the same place are combined, unless their notes differ', async () => {
    const { combineClothes } = await import('../docs/kid-clothes/js/clothes.js');
    const line = (n, notes = '', loc = 'Dresser') => ({ Size: '6-7', Type: 'T-shirts', 'How many': n, Location: loc, Notes: notes });
    const show = r => r.map(x => `${x['How many']}/${x.Location}/${x.Notes}`);
    let c = combineClothes([line('2'), line('3')]);
    assert.deepEqual([show(c.rows), c.combined], [['5/Dresser/'], 1]);
    c = combineClothes([line('2'), line('3', 'plain white')]); // one note: kept
    assert.deepEqual(show(c.rows), ['5/Dresser/plain white']);
    c = combineClothes([line('2', 'plain white'), line('3', 'with logos'), line('', 'plain white')]); // different notes stay apart
    assert.deepEqual([show(c.rows), c.combined], [['3/Dresser/plain white', '3/Dresser/with logos'], 1]);
    c = combineClothes([line('2'), line('3', '', 'Attic')]); // different places
    assert.equal(c.combined, 0);
});

test('shoes: a file from before them gets starting shoe lists; forKind gives their view', async () => {
    const { forKind, kidNext } = await import('../docs/kid-clothes/js/clothes.js');
    assert.ok(settings.shoeSizes.length && settings.shoeTypes.length);
    const s = cleanSettings({ kids: [{ name: 'A', sizes: ['7'], shoeSizes: ['13C'] }], sizes: ['7', '8'], shoeSizes: ['12C', '13C', '1Y'], shoeTypes: [['Boots', 1]] });
    const shoes = forKind(s, 'shoes');
    assert.deepEqual(shoes.sizes.map(z => z.name), ['12C', '13C', '1Y']);
    assert.deepEqual(shoes.types, [{ name: 'Boots', want: 1, notes: '' }]);
    assert.equal(kidNext(shoes, shoes.kids[0]), '1Y');
    assert.equal(kidNext(forKind(s, 'clothes'), s.kids[0]), '8');
});
