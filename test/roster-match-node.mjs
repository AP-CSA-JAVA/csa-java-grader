// Matching FRQ Writer students to the Canvas gradebook (js/email.js canvasIdFor), no Java needed:
//   node test/roster-match-node.mjs
// Uses a made-up gradebook export and made-up FRQ Writer rows.
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const { parseRoster, canvasIdFor, sameName } = await import('../js/email.js');
const { writerStudents } = await import('../js/writer-csv.js');

const gradebook = [
  'Student,ID,SIS User ID,SIS Login ID,Section,FRQ Unit 2 (900001)',
  '    Points Possible,,,,,7',
  '"Smith, Jordan",111,200000001,200000001,Period 3,',
  '"Lee, Maya",222,200000002,200000002,Period 5,',
  '"Lee, Sam",333,200000003,200000003,Period 5,',
  '"Nguyen, Ava",444,200000004,200000004,Period 3,',
].join('\n');
const roster = parseRoster(gradebook, 'gradebook.csv');

const starter = '/*\n * Name:\n * Period:\n */\npublic class X\n{\n    public int a()\n    {\n        return 0;\n    }\n}\n';
const writer = { id: 'x', cls: 'X', parts: { a: 'public int a()' }, starter };
const csv = [
  'Received,Name,Student ID,Period,FRQ,Part a',
  '1,Jay Smith,200000001,3,x,return 1;',      // nickname: the ID still matches
  '1,Maya Lee,,5,x,return 1;',               // no ID (older row): unique name match
  '1,Lee,,5,x,return 1;',                    // no ID, one word: no match
  '1,Ava Nguyen,999999999,3,x,return 1;',    // wrong ID: no match, even though the name fits
  '1,Sam Lee,200000003,5,x,return 1;',
].join('\n');
const { students } = writerStudents(csv, writer);
const want = { 'Jay Smith': '111', 'Maya Lee': '222', Lee: null, 'Ava Nguyen': null, 'Sam Lee': '333' };
let fail = 0;
for (const st of students) {
  const got = canvasIdFor(st, roster);
  const ok = got === want[st.name];
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${st.name} (ID ${st.sid || '-'}) -> ${got}`);
}
// fixing a mistyped ID by hand: remembered for that ID
const { setRosterFix, isRosterFix } = await import('../js/email.js');
const ava = students.find((x) => x.name === 'Ava Nguyen');
setRosterFix(ava, '444');
const fixed = canvasIdFor(ava, roster) === '444' && isRosterFix(ava, roster);
console.log(`${fixed ? 'ok  ' : 'FAIL'} Ava Nguyen picked by hand -> 444`); if (!fixed) fail++;
setRosterFix(ava, '');
const undone = canvasIdFor(ava, roster) === null;
console.log(`${undone ? 'ok  ' : 'FAIL'} undo -> null`); if (!undone) fail++;
// Canvas zip students still match by their Canvas ID key
const zipOk = canvasIdFor({ key: '444', name: 'Nguyenava' }, roster) === '444';
console.log(`${zipOk ? 'ok  ' : 'FAIL'} Canvas zip key 444`); if (!zipOk) fail++;
const nm = sameName('Jordan Smith', roster.rows['111'].keys) && !sameName('Maya Lee', roster.rows['111'].keys);
console.log(`${nm ? 'ok  ' : 'FAIL'} roster-name check reads "First Last"`); if (!nm) fail++;
console.log(fail ? `${fail} FAILED` : 'all checks passed');
process.exit(fail ? 1 : 0);
