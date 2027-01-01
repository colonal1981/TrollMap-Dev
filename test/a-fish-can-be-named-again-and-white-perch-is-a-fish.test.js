// A FISH CAN BE NAMED AGAIN, AND WHITE PERCH IS A FISH.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// Ryan, 2026-10-09, after a perch on a jerkbait at Wyboo: "somehow we never put white perch in the
// app... i just used hybrid / white bass... there are a lot that are in there that way i think". The
// plan's species picker had White Perch; the journal's list, which the review form and Claude's fish
// ID read, did not. And of 30 fish filed as White Bass / Hybrid, 25 were white perch, stripers ("most
// of those 16-22 in fish with stripes are probably actually stripers... hybrids are fairly uncommon
// here") and one largemouth, with nothing on a journal card to change a fish's species. He said
// "sounds good" to a ✎ beside the species like the one beside the water. This pins both.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../js/modules/catch-journal.js', import.meta.url), 'utf8');
const fnBody = (name) => {
  const i = src.indexOf(`function ${name}(`);
  return src.slice(i, src.indexOf('\n}\n', i));
};

test('White Perch is on the list the review form and Claude read, and a note can name it', () => {
  const list = src.slice(src.indexOf('const SPECIES = ['), src.indexOf('];', src.indexOf('const SPECIES = [')));
  assert.match(list, /'White Bass \/ Hybrid', 'White Perch'/);
  assert.ok(src.includes("const FISH_SPECIES = () => SPECIES.filter(s => s && s !== 'Not Fish');"),
    "Claude's fish ID reads the same list");
  const infer = fnBody('inferSpeciesFromNotes');
  assert.ok(infer.indexOf("['White Perch', /\\bwhite perch\\b/]") > 0);
  assert.ok(infer.indexOf("['White Perch'") < infer.indexOf("['White Bass / Hybrid'"),
    'checked before white bass, so "white perch" is never read as a white bass');
});

test('every journal card can change the species of its fish', () => {
  assert.ok(src.includes('<button data-editspecies="${i}" class="small" title="Change the species of this fish"'));
  assert.ok(src.includes("body.querySelectorAll('[data-editspecies]').forEach((btn) => btn.addEventListener('click', () => editCatchSpecies(body, +btn.dataset.editspecies, btn)));"));
  const edit = fnBody('editCatchSpecies');
  assert.match(edit, /speciesOptions\(c\.species \|\| ''\)/, "the review form's list, with the fish's species selected");
  assert.match(edit, /c\.species = species;/);
  assert.match(edit, /await saveCatches\(\);\s*renderJournalOnly\(body\);/);
  assert.match(edit, /if \(!species \|\| species === c\.species\) \{ box\.remove\(\); btn\.disabled = false; return; \}/,
    'the same species, or none, changes nothing');
  // only the species: the length, the water and the pin are what they were
  assert.doesNotMatch(edit, /c\.(length|lake|lat|lon)\s*=/);
});

// AND THE LURE. Ryan, 2026-11-10: his 12:18 PM fish of 11/9 was filed on the 5.6 oz A-rig and came on the 1/2 oz one, and
// the card could change only the species and the water ("it appears that i can only edit the species and the lake"). His
// "yeah lets do that" to a ✎ beside the lure.
test('every journal card shows the lure of its fish and can change it', () => {
  // and the colour after it, since 2026-11-22 ("yes to the color on the catch journal")
  assert.ok(src.includes('Lure: ${esc(c.lure || \'not recorded\')}${c.lure && c.lureColor ? ` · ${esc(c.lureColor)}` : \'\'} <button data-editlure="${i}" class="small" title="Change the lure and colour this fish was caught on"'));
  assert.ok(src.includes("body.querySelectorAll('[data-editlure]').forEach((btn) => btn.addEventListener('click', () => editCatchLure(body, +btn.dataset.editlure, btn)));"));
  const edit = fnBody('editCatchLure');
  // A SELECT: an <input list> opened on the fish's lure showed only that lure (his "the dropdown doesn't have the lures").
  assert.match(edit, /<select [^>]*aria-label="Lure this fish was caught on">\$\{lureChoices\(c\.lure, journalLureNames\(\)\)\}<\/select>/);
  assert.doesNotMatch(edit, /<input list=/);
  assert.match(edit, /c\.lure = lure;/);
  assert.match(edit, /await saveCatches\(\);\s*renderJournalOnly\(body\);/);
  assert.match(edit, /if \(!lure \|\| \(lure === c\.lure && lureColor === \(c\.lureColor \|\| ''\)\)\) \{ box\.remove\(\); btn\.disabled = false; return; \}/,
    'the same lure and colour, or no lure, changes nothing');
  // its colour beside it, a select of the colours he has of that lure
  assert.match(edit, /<select [^>]*aria-label="Colour of that lure">\$\{colorChoices\(c\.lureColor, journalColorNames\(c\.lure\)\)\}<\/select>/);
  assert.match(edit, /c\.lureColor = lureColor;/);
  // only the lure
  assert.doesNotMatch(edit, /c\.(species|length|lake|lat|lon|depth)\s*=/);
});

test('the lure choices are every lure in the box, with the fish\'s own selected, and a typed one is kept', async () => {
  const { lureChoices } = await import('../js/utils/lure-choices.js');
  const { TACKLE_INVENTORY } = await import('../js/data/tackle-inventory.js');
  const all = TACKLE_INVENTORY.filter((l) => l.trollable || l.castable).map((l) => l.name);   // journalLureNames()
  // Since 12/31 the baits he says are in the water today come first (in-the-water.js), then every lure in the box.
  assert.ok(src.includes('const all = TACKLE_INVENTORY.filter((l) => l.trollable || l.castable).map((l) => l.name);'));
  assert.ok(src.includes('return [...wet, ...all.filter((n) => !wet.includes(n))];'));
  const html = lureChoices('A-Rig – four 3/4oz heads, 1oz middle (~5.6oz)', all);
  assert.equal((html.match(/<option /g) || []).length, all.length);
  assert.match(html, /<option value="A-Rig – four 3\/4oz heads, 1oz middle \(~5\.6oz\)" selected>/);
  assert.match(html, /<option value="A-Rig – five 1\/2oz heads \(~4\.1oz\)">/);
  const typed = lureChoices('Rattle Trap from 2019', all);
  assert.match(typed, /^<option value="Rattle Trap from 2019" selected>/);
  assert.equal((typed.match(/<option /g) || []).length, all.length + 1);
  assert.match(lureChoices('', all), /^<option value="" selected>— pick the lure —<\/option>/);
});
