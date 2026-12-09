// Loose files (no Canvas ID) matched to the roster by the header name, folder name, or your pick
// (js/canvas-zip.js headerName + js/email.js rosterMatch), no Java needed:
//   node test/loose-roster-node.mjs
// Uses a made-up gradebook export and made-up students.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const JSZip = require('../js/vendor/jszip.min.js');
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const { zipLooseFiles } = await import('../js/loose-files.js');
const { readCanvasZip } = await import('../js/canvas-zip.js');
const { parseRoster, rosterMatch, setRosterFix, isRosterFix, rosterPickerHtml } = await import('../js/email.js');

const roster = parseRoster([
  'Student,ID,SIS User ID,SIS Login ID,Section,1.10.1 Mission Control (900001)',
  '    Points Possible,,,,,5',
  '"Garcia, Maria Elena",111,200000001,200000001,Period 3,',
  '"Foster, Aiden",222,200000002,200000002,Period 5,',
  '"Lee, Maya",333,200000003,200000003,Period 5,',
  '"Lee, Sam",444,200000004,200000004,Period 5,',
].join('\n'), 'gradebook.csv');

const hdr = (name) => `/*\n * Name: ${name}\n * Course: AP CSA\n * Assignment: 1.10.1\n */\npublic class Main {\n    public static void main(String[] args) {\n    }\n}\n`;
const students = async (list) => readCanvasZip(await (await zipLooseFiles(list, JSZip)).arrayBuffer(), JSZip);
const file = (path, text) => ({ file: new File([text], path.split('/').pop()), path });

let bad = 0;
const check = (label, ok, info = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `  (${info})`}`); };

// 1. one SpeedGrader-style file: header name "Maria Garcia" (roster has a middle name)
let [st] = await students([file('Main.java', hdr('Maria Garcia'))]);
let m = rosterMatch(st, roster);
check('single file, header "Maria Garcia" -> 111 by header', st.loose && st.headerName === 'Maria Garcia' && m.id === '111' && m.how === 'header', JSON.stringify(m));
check('dropdown shows "Matched by the header name · change"', /Matched by the header name/.test(rosterPickerHtml(st, roster, String)));

// 2. "Last, First" and "Last First" in the header
[st] = await students([file('Main.java', hdr('Foster, Aiden'))]);
check('header "Foster, Aiden" -> 222', rosterMatch(st, roster).id === '222');
[st] = await students([file('Main.java', hdr('Foster Aiden'))]);
check('header "Foster Aiden" -> 222', rosterMatch(st, roster).id === '222');

// 3. folders: header name wins, folder name used when the header has none
const two = await students([
  file('late/AidenFoster/Main.java', 'public class Main {}\n'),
  file('late/MayaLee/Main.java', hdr('Maya Lee')),
]);
const byLabel = Object.fromEntries(two.map((s) => [s.label, rosterMatch(s, roster)]));
check('folder AidenFoster (no header) -> 222 by folder', byLabel.AidenFoster.id === '222' && byLabel.AidenFoster.how === 'folder', JSON.stringify(byLabel.AidenFoster));
check('folder MayaLee with header -> 333 by header', byLabel.MayaLee.id === '333' && byLabel.MayaLee.how === 'header');

// 4. no match: nickname, last name only, placeholder header -> dropdown to pick
for (const name of ['Jay Smith', 'Lee', '[Your Full Name]']) {
  [st] = await students([file('Main.java', hdr(name))]);
  const html = rosterPickerHtml(st, roster, String);
  check(`header "${name}" -> no match, dropdown shown`, rosterMatch(st, roster).id === null && /Pick the student/.test(html) && !/ hidden/.test(html));
}

// 5. picking by hand is remembered for these files, not for other files
[st] = await students([file('Main.java', hdr('Mo Lee'))]);
setRosterFix(st, '444');
check('picked by hand -> 444', rosterMatch(st, roster).id === '444' && isRosterFix(st, roster));
const [again] = await students([file('Main.java', hdr('Mo Lee'))]);
check('same files dropped again -> still 444', rosterMatch(again, roster).id === '444');
const [other] = await students([file('Main.java', hdr('Mo Lee') + '// changed\n')]);
check('different files -> not matched by that pick', rosterMatch(other, roster).id === null);
setRosterFix(st, '');
check('undo -> no match', rosterMatch(st, roster).id === null);

// 6. a picked match overrides a header match
[st] = await students([file('Main.java', hdr('Maya Lee'))]);
setRosterFix(st, '444');
check('pick overrides header', rosterMatch(st, roster).id === '444');

// 7. Canvas zip students unchanged
check('Canvas zip key still matches by ID', rosterMatch({ key: '333', name: 'Leemaya' }, roster).how === 'canvas');

console.log(bad ? `${bad} FAILED` : 'all checks passed');
process.exit(bad ? 1 : 0);
