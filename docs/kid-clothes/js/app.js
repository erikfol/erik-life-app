// Kid Clothes: What we have (#have), Clothes (#clothes) and Shoes (#shoes: every line, editable), Selling (#selling)
// and Lists (#lists: kids, sizes, types, locations). Uses the same folder as Bills Etc (the browser remembers it for the whole site); the
// data lives in inputs/kid-clothes/.
import { startSection, markActive } from '../../shared/js/section.js';
import { renderHave } from './views/have.js';
import * as clothes from './views/clothes.js';
import * as selling from './views/selling.js';
import * as lists from './views/lists.js';

const viewEl = document.getElementById('view');
const pages = [clothes, selling, lists];

startSection({
    what: 'Kid clothes', where: 'inputs/kid-clothes/',
    hasUnsavedEdits: () => pages.some(p => p.hasUnsavedEdits()),
    forget: () => pages.forEach(p => p.forget()),
    async draw(hash, at) {
        const name = hash.slice(1);
        const page = ['clothes', 'shoes', 'selling', 'lists'].includes(name) ? name : 'have';
        at.show('#' + page);
        markActive('#' + page);
        if (page === 'clothes' || page === 'shoes') await clothes.renderLines(viewEl, page);
        else if (page === 'selling') await selling.renderSelling(viewEl);
        else if (page === 'lists') await lists.renderLists(viewEl);
        else await renderHave(viewEl);
    },
});
