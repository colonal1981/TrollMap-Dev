// slow-files.mjs -- a test reporter that names the test files near the time GitHub stops a file, before the push.
//
// Personal use only, not for distribution or resale; not for navigation.
//
// WHY (12/29). `npm test` carries --test-timeout=45000, added 9/18 so that "no single test in this suite should take 45
// seconds, and the next dangling handle should fail rather than hang". Node applies it to each test FILE as a whole too, and
// a file of the planner's tests lays several days at about 5 s each. Six of the nine failed Deploy Worker runs from 10/3 to
// 12/29 were a file stopped at 45 s (12/2, 12/8, 12/22, 12/24 and 12/29 planner files; 11/10 deterministic-regression),
// each split after the failure. Ryan, 12/29: "That keeps happening with tests... Is there a way to prevent this in the
// future".
//
// MEASURED 12/29 (39 tests of 1 s or more, the same tests on the PC's full suite and on GitHub's run of 56e15879): GitHub
// took 0.45-1.06 of the PC's time, median 0.76, so the PC's full-suite time is a fair upper guess at GitHub's. The 12/29
// file was stopped with its tests at about 40 s on GitHub: the rest of the 45 s went to starting it and loading its modules.
//
// SO: a file whose top-level tests add to SLOW_S or more on this machine is named, to be split before the push. 30 s is
// mine: it leaves 15 s for loading the file and for a slower day on GitHub's side.
//
// PROVED 12/29: the 12/29 file as it was before the split, run in the whole suite on the PC, passed there (its tests 36.9 s,
// under the PC's own 45 s) and was named here; the split halves read 28.5 and 27.6 s.
//
// Use:  npm run test:times   (the whole suite, dots, then the slowest files and any over the line)

export const SLOW_S = 30;

export default async function* slowFiles(source) {
  const files = new Map();
  for await (const ev of source) {
    const d = ev.data || {};
    if (!d.file || d.nesting !== 0 || !(ev.type === 'test:pass' || ev.type === 'test:fail')) continue;
    const f = files.get(d.file) || { ms: 0, n: 0 };
    f.ms += (d.details && d.details.duration_ms) || 0;
    f.n++;
    files.set(d.file, f);
  }
  const rows = [...files].map(([file, f]) => ({ file: file.split(/[\\/]/).slice(-2).join('/'), s: f.ms / 1000 }))
    .sort((a, b) => b.s - a.s);
  const over = rows.filter((r) => r.s >= SLOW_S);
  let out = `\n\nslowest test files on this machine (their tests added up; GitHub stops a file at 45 s, loading included):\n`;
  for (const r of rows.slice(0, 8)) out += `  ${r.s.toFixed(1).padStart(5)} s  ${r.file}\n`;
  out += over.length
    ? `\n${over.length} file${over.length === 1 ? '' : 's'} at ${SLOW_S} s or more: split before the push\n${over.map((r) => `  ${r.file}`).join('\n')}\n`
    : `\nno file at ${SLOW_S} s or more\n`;
  yield out;
}
