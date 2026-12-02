// Health: General Health / Dental / Eye / HSA pages (#general, #dental, #eye, #hsa). Uses the same folder as Bills Etc
// (the browser remembers it for the whole site); the records live in inputs/health/. General Health, Dental and Eye are
// kept for each person on the people list (a pill each: the first person's page is #dental, the others' #dental/<id>,
// and #dental/add adds someone) and have future appointments. A name in the menu, or a person's pill, is red or yellow
// while its page has a red or yellow banner.
import { startSection, markActive } from '../../shared/js/section.js';
import { SECTIONS, loadPeople, personHref } from './records.js';
import alerts from './alerts.js';
import { renderSection, renderAddPerson, hasUnsavedEdits, forget } from './views/section.js';

const viewEl = document.getElementById('view');

startSection({
    what: 'Health records', where: 'inputs/health/', alerts, hasUnsavedEdits, forget,
    noFolder: hash => markActive('#' + (SECTIONS.find(s => s.id === hash.slice(1).split('/')[0]) || SECTIONS[0]).id),
    async draw(hash, page) {
        const [id, sub] = hash.slice(1).split('/');
        const section = SECTIONS.find(s => s.id === id) || SECTIONS[0];
        markActive('#' + section.id);
        if (!section.people) {
            page.show('#' + section.id);
            return renderSection(viewEl, section);
        }
        const people = await loadPeople();
        if (sub === 'add') {
            page.show(`#${section.id}/add`);
            return renderAddPerson(viewEl, section, people, page.go);
        }
        const person = people.find(p => p.id === sub) || people[0];
        page.show(personHref(section, person, people));
        await renderSection(viewEl, section, { person, people, go: page.go });
    },
});
