// FRQ Writer CSV + hand grading on the main grader page's code path, on a desktop JVM:
// Load assignments (frq-grader zip) -> pick an FRQ -> FRQ Writer CSV -> gradeStudent -> hand marks -> scores.
//
//   node test/writer-node.mjs <frq-grader zip> <FRQ id, e.g. q1_parkinggarage> <Submissions .csv> [--compare <writer_to_zip.py zip>]
//
// --compare checks that each student's .java file matches what frq-grader's writer_to_zip.py made.
// Needs Java 17+ on the PATH.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename } from 'node:path';

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const require = createRequire(import.meta.url);
const JSZip = require('../js/vendor/jszip.min.js');
const zipLib = { loadAsync: (f) => JSZip.loadAsync(f._buf || f) };
const fileLike = (path) => { const buf = readFileSync(path); return { name: basename(path), size: buf.length, _buf: buf }; };

const { java } = await import('./java-desktop.mjs');
const { loadPrivate, specList, importSpec } = await import('../js/spec-store.js');
const { writerStudents } = await import('../js/writer-csv.js');
const { gradeStudent } = await import('../js/grader.js');
const { applyMarks, needsHand } = await import('../js/hand-grade.js');

const [frqZip, frqId, csvPath] = process.argv.slice(2);
const cmpAt = process.argv.indexOf('--compare');
let failures = 0;
const check = (ok, msg) => { if (!ok) { failures++; console.log(`  FAIL ${msg}`); } };

const loaded = await loadPrivate([fileLike(frqZip)], zipLib);
const entry = specList().find((s) => s.key === `frq:${frqId}`);
if (!entry) throw new Error(`FRQ ${frqId} not loaded (${loaded.frqs} FRQs; ${loaded.frqProblems.join('; ')})`);
const spec = await importSpec(entry.key);
check(!!spec.writer, 'the FRQ has FRQ Writer details (starter + parts)');
check(!!spec.rubric?.length, 'the FRQ has its rubric list');
const withWriter = specList().filter((s) => s.frq).length;
console.log(`${loaded.frqs} FRQs loaded; ${entry.label}; writer id ${spec.writer?.id}, parts ${Object.keys(spec.writer?.parts || {}).join(', ')}`);

const got = writerStudents(readFileSync(csvPath, 'utf8'), spec.writer);
console.log(`${got.students.length} students, ${got.skipped} other-FRQ rows skipped, duplicates: ${got.duplicates.join(', ') || 'none'}`);

if (cmpAt > 0) {
  const pz = await JSZip.loadAsync(readFileSync(process.argv[cmpAt + 1]));
  for (const st of got.students) {
    const slug = st.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    // writer_to_zip.py keeps every copy (_0_0, _0_1 …); the grader keeps the last, as grade_frq.py does
    const names = Object.keys(pz.files).filter((n) => n.startsWith(`${slug}_0_`) && n.endsWith(`_${spec.writer.cls}.java`)).sort();
    const py = await pz.files[names[names.length - 1]].async('string');
    check(py === st.files[0].text, `${st.name}: .java matches writer_to_zip.py`);
  }
}

for (const st of got.students) {
  const r = applyMarks(await gradeStudent(st, spec, java), spec);
  const pts = r.runs.flatMap((x) => x.checks);
  check(pts.length === spec.rubric.flatMap((p) => p.points).length, `${st.name}: one check per rubric point`);
  console.log(`${st.name}\tcompiles ${r.compile.ok}\t${r.scores.points}/${r.scores.maxPoints}\t? ${r.scores.review}\tneeds hand ${needsHand(r, spec)}\t${pts.map((c) => c.label.split(' · ')[0] + ':' + (c.pass === true ? 1 : c.pass === false ? 0 : '?')).join(' ')}`);

  // mark every point by hand: the first ✓, the rest ✗, then put the first back to automatic
  const ids = spec.rubric.flatMap((p) => p.points.map((x) => x.id));
  r.hand = Object.fromEntries(ids.map((id, i) => [id, { pass: i === 0, reason: i === 0 ? '' : 'test reason' }]));
  applyMarks(r, spec);
  const hdr = r.scores.headerDeduction;
  check(r.scores.points === Math.max(0, 1 - hdr), `${st.name}: all marked → ${Math.max(0, 1 - hdr)} (got ${r.scores.points})`);
  check(!needsHand(r, spec), `${st.name}: nothing left to hand grade`);
  delete r.hand[ids[0]];
  applyMarks(r, spec);
  const auto0 = r.autoPoints[ids[0]].pass;
  check(r.runs.flatMap((x) => x.checks)[0].pass === auto0, `${st.name}: Auto puts the automatic result back`);
  check(r.runs.filter((x) => x.hand).length === 1, `${st.name}: one rubric run after re-applying`);
}
console.log(failures ? `${failures} FAILED` : 'all checks passed');
process.exit(failures ? 1 : 0);
