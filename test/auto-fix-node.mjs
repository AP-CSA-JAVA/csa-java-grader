// Auto-fix (js/auto-fix.js) on a desktop JVM: each case is a class with one kind of slip.
//   node test/auto-fix-node.mjs
// Needs Java 17+ on the PATH.
const { java } = await import('./java-desktop.mjs');
const { autoFix } = await import('../js/auto-fix.js');

const wrap = (body, extra = '') => `public class T
{
    private int count;
    private String label = "x";
${extra}
    public int getCount() { return count; }

    public int f(int minutes, int[] arr, String s, java.util.ArrayList<Integer> list)
    {
${body}
    }
}
`;
const cases = [
  ['semicolon', wrap('        int x = minutes * 2\n        return x;'), true, ['missing semicolon']],
  ['two semicolons', wrap('        int x = 1\n        x++\n        return x;'), true, ['missing semicolon', 'missing semicolon']],
  ['semicolon before }', wrap('        if (minutes > 3) { count++ }\n        return count;'), true, ['missing semicolon']],
  ['elif', wrap('        if (minutes < 3) return 1;\n        elif (minutes < 9) return 2;\n        return 3;'), true, ['elif']],
  ['= in if', wrap('        if (minutes = 3) return 1;\n        return 0;'), true, ['= in a condition']],
  ['string type', wrap('        string t = s;\n        return t.length();'), true, ['capitalization: String']],
  ['system.out', wrap('        system.out.println(s);\n        return 0;'), true, ['capitalization: System']],
  ['method case', wrap('        return getcount() + 1;'), true, ['capitalization: getCount()']],
  ['api case', wrap('        return s.Length() + Math.Max(1, 2);'), true, ['capitalization: length(), max()']],
  ['variable case', wrap('        return Count;'), true, ['capitalization: count']],
  ['array length()', wrap('        return arr.length();'), true, ['array uses .length']],
  ['array size()', wrap('        return arr.size() + 1;'), true, ['array uses .length']],
  ['String length', wrap('        return s.length;'), true, ['String uses .length()']],
  ['ArrayList length', wrap('        return list.length();'), true, ['ArrayList uses .size()']],
  ['missing )', wrap('        return Math.max(minutes, 3;'), true, ['missing )']],
  ['missing } by indent', wrap('        if (minutes > 3) {\n            count++;\n        return count;'), true, ['missing }']],
  // left for hand grading
  ['no return', wrap('        int x = 3;'), false, []],
  ['unknown name', wrap('        return total;'), false, []],
  ['no indent, missing }', wrap('if (minutes > 3) {\ncount++;\nreturn count;'), false, []],
  ['= on a boolean stays', wrap('        boolean b = false;\n        if (b = true) return 1;\n        return 0;'), true, []],
  ['ambiguous case', wrap('        return value;', '    private int Value;\n    private int VALUE;'), false, []],
];

let fail = 0;
for (const [name, text, wantOk, wantWhy] of cases) {
  const r = await autoFix(java, { fileName: 'T.java', text });
  const whys = r.fixes.map((f) => f.why);
  const ok = r.ok === wantOk && wantWhy.length === whys.length && wantWhy.every((w, i) => whys[i].includes(w));
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(22)} compiles ${r.ok}  ${r.fixes.map((f) => `L${f.line} [${f.why}] ${f.before.trim()} → ${f.after.trim()}`).join(' | ')}`);
  if (!ok && !r.ok) console.log('     ', r.compile?.messages.split('\n')[0]);
  if (r.text.split('\n').length !== text.split('\n').length) { fail++; console.log('  FAIL line count changed'); }
}
console.log(fail ? `${fail} FAILED` : 'all checks passed');
process.exit(fail ? 1 : 0);
