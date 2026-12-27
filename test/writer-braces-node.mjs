// FRQ Writer CSV with the brace slips an in-class FRQ is full of, on a desktop JVM:
//   - a missing or extra } in a part no longer stops the whole CSV from loading
//   - auto-fix (partFixes) comments out a method header typed again, drops an extra }, adds a missing }
//   - a blank later row (an empty autosave) doesn't replace the student's real answer
// Made-up students and a made-up FRQ; no private files needed.
//   node test/writer-braces-node.mjs
// Needs Java 17+ on the PATH.
const { java } = await import('./java-desktop.mjs');
const { writerStudents } = await import('../js/writer-csv.js');
const { autoFix } = await import('../js/auto-fix.js');

const starter = `/*
 * Name:
 * Period:
 * Assignment: Test FRQ
 */

public class Gauge
{
    /** part (a) */
    public static String level(Meter m)
    {
        // TODO: part (a)
        return "";
    }

    /** part (b) */
    public static String label(Meter m, String id)
    {
        // TODO: part (b)
        return "";
    }
}
`;
const meter = { fileName: 'Meter.java', text: 'public class Meter { private double v; public Meter(double v) { this.v = v; } public double getValue() { return v; } }' };
const writer = { id: 'gauge', cls: 'Gauge', starter, parts: { a: 'public static String level(Meter m)', b: 'public static String label(Meter m, String id)' } };

const q = (s) => `"${s.replace(/"/g, '""')}"`;
const rows = [
  ['Name', 'Student ID', 'Period', 'FRQ', 'Part a', 'Part b'],
  // fine as typed
  ['Ana Test', '1001', '3', 'gauge', 'if (m.getValue() > 5) {\n    return "HIGH";\n}\nreturn "LOW";', 'return level(m) + " " + id.substring(0, id.indexOf("-"));'],
  // missing } at the end of part (a): the last else is never closed
  ['Ben Test', '1002', '3', 'gauge', 'if (m.getValue() > 5) {\n    return "HIGH";\n} else {\n    return "LOW";', 'return level(m);'],
  // extra } at the end of part (b)
  ['Cy Test', '1003', '5', 'gauge', 'return "LOW";', 'if (level(m).equals("HIGH")) {\n    return "MOVE";\n}\nreturn "KEEP";\n}'],
  // the method header typed again, with its braces
  ['Di Test', '1004', '5', 'gauge', 'public static String level(Meter m) {\n    if (m.getValue() > 5) {\n        return "HIGH";\n    }\n    return "LOW";\n}', 'return "KEEP";'],
  // header typed again, { on its own line
  ['Ed Test', '1005', '5', 'gauge', 'return "LOW";', 'public static String label(Meter m, String id)\n{\n    return "KEEP " + id;\n}'],
  // real answer, then an empty autosave later
  ['Fay Test', '1006', '3', 'gauge', 'return "LOW";', 'return "KEEP";'],
  ['Fay Test', '1006', '3', 'gauge', '', ''],
];
const csv = rows.map((r) => r.map(q).join(',')).join('\n');

let fail = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fail++; };

const got = writerStudents(csv, writer);
check(got.students.length === 6, `all 6 students load (got ${got.students.length}; problems: ${got.problems.join('; ') || 'none'})`);
check(got.blankLater.includes('Fay Test'), 'Fay\'s blank later row is reported');
const by = Object.fromEntries(got.students.map((s) => [s.name, s]));
check(/return "KEEP";/.test(by['Fay Test'].files[0].text), 'Fay keeps her real answer, not the blank one');
for (const s of got.students) {
  const lines = s.files[0].text.split('\n');
  const a = s.parts.find((p) => p.id === 'a'), b = s.parts.find((p) => p.id === 'b');
  const bodies = Object.fromEntries(rows.filter((r) => r[0] === s.name && (r[4] || r[5])).slice(-1).map((r) => [['a', r[4]], ['b', r[5]]]).flat());
  check(lines.slice(a.first - 1, a.last).map((l) => l.trim()).join('\n') === bodies.a.split('\n').map((l) => l.trim()).join('\n')
    && lines.slice(b.first - 1, b.last).map((l) => l.trim()).join('\n') === bodies.b.split('\n').map((l) => l.trim()).join('\n'), `${s.name}: part lines point at the student's own code`);
}

const want = {
  'Ana Test': [true, []],
  'Ben Test': [true, ['missing }']],
  'Cy Test': [true, ['extra }']],
  'Di Test': [true, ['method header typed again', 'extra }']],
  'Ed Test': [true, ['method header typed again', 'method header typed again', 'extra }']],
  'Fay Test': [true, []],
};
for (const s of got.students) {
  const f = s.files[0];
  const first = await java.compileStudent([{ fileName: f.name, text: f.text }, meter], '8');
  if (first.ok) { check(want[s.name][1].length === 0, `${s.name}: compiles as typed`); continue; }
  const r = await autoFix(java, { fileName: f.name, text: f.text }, [meter], '8', { parts: s.parts });
  const whys = r.fixes.map((x) => x.why);
  const [ok, w] = want[s.name];
  check(r.ok === ok && w.length === whys.length && w.every((x, i) => whys[i].includes(x)),
    `${s.name}: compiles after auto-fix ${r.ok}; ${r.fixes.map((x) => `L${x.line} [${x.why}] ${x.before.trim()} → ${x.after.trim()}`).join(' | ')}`);
  check(r.text.split('\n').length === f.text.split('\n').length, `${s.name}: no line added or removed`);
}
console.log(fail ? `${fail} FAILED` : 'all checks passed');
process.exit(fail ? 1 : 0);
