/**
 * Auto-fix for FRQs: when a student's code doesn't compile, fix the small slips the AP scoring
 * guidelines don't take points off for (when the intent is clear), compile again, and test the
 * rubric on the fixed code. Every fix is listed with the original line and the fixed line, for
 * the teacher (Hand grade) and the student (feedback and correction sheet).
 *
 * Each round compiles, reads the compiler's errors, and fixes only an error whose fix is
 * unambiguous. Anything else is left for hand grading. Fixes never add or remove a line, so
 * line numbers stay the same as the student's code.
 *
 *   ;  missing at the end of a statement            ;  added after the token the compiler points at
 *   )  ]  missing                                    added after the token the compiler points at
 *   elif / elseif                                    else if
 *   =  in an if / while / for condition              ==   (only when the compiler says the condition isn't boolean)
 *   string, system, math, arraylist …                String, System, Math, ArrayList …
 *   getscore() for getScore(), Count for count       the one declared name that differs only in capitalization
 *   length / length() / size() mixed up              the right one for an array, a String or an ArrayList
 *   }  missing, where the indentation shows it       added at the end of the block's last line
 *
 * FRQ Writer parts (when the grader passes where each part sits), before the first compile:
 *   the method header typed again in its own part     commented out, with its { (the grader supplies it)
 *   }  with nothing left to close in the part          removed
 *   }  missing at the end of a part                    added where the indentation shows, else at the part's end
 */

const MAX_ROUNDS = 8;

const TYPES = ['String', 'Integer', 'Double', 'Boolean', 'Character', 'Long', 'Object', 'Math', 'System',
  'ArrayList', 'List', 'Scanner', 'Random', 'StringBuilder', 'Arrays', 'Collections', 'File', 'IOException',
  'Exception', 'IllegalArgumentException', 'IndexOutOfBoundsException', 'Comparable'];
const API_METHODS = ['length', 'substring', 'indexOf', 'lastIndexOf', 'equals', 'equalsIgnoreCase', 'compareTo', 'charAt',
  'toUpperCase', 'toLowerCase', 'contains', 'trim', 'isEmpty', 'startsWith', 'endsWith', 'replace', 'split', 'toString',
  'max', 'min', 'abs', 'pow', 'sqrt', 'random', 'round', 'floor', 'ceil', 'size', 'get', 'set', 'add', 'remove', 'clear',
  'parseInt', 'parseDouble', 'valueOf', 'intValue', 'doubleValue', 'println', 'print', 'printf', 'nextInt', 'nextLine',
  'nextDouble', 'next', 'hasNext', 'hasNextLine', 'hasNextInt', 'sort', 'append', 'reverse', 'insert', 'deleteCharAt'];

/** Compiler errors with line, message and where the compiler points (column span in the real line). */
export function readErrors(messages, fileName, lines) {
  const out = [];
  const re = /^(.+?\.java):(\d+): error: (.*)\n\t(.*)\n\t( *)(\^+)/gm;
  for (const m of String(messages || '').matchAll(re)) {
    if (fileName && !m[1].endsWith(fileName)) continue;
    const line = Number(m[2]);
    const real = lines[line - 1];
    if (real == null) continue;
    const shown = m[4];
    // the compiler shows the line without its indentation; find it in the real line
    const lead = real.length - real.trimStart().length;
    const at = real.trimStart() === shown ? lead : real.indexOf(shown.trim());
    if (at < 0) continue;
    const start = at + m[5].length;
    out.push({ line, msg: m[3], start, end: start + m[6].length, text: real.slice(start, start + m[6].length) });
  }
  return out;
}

/** Text outside strings, chars and comments is kept; the rest is blanked (same length), so searches don't match inside them. */
function codeOnly(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { const j = src.indexOf('\n', i); const k = j < 0 ? src.length : j; out += ' '.repeat(k - i); i = k; }
    else if (c === '/' && d === '*') { const j = src.indexOf('*/', i + 2); const k = j < 0 ? src.length : j + 2; out += src.slice(i, k).replace(/[^\n]/g, ' '); i = k; }
    else if (c === '"' || c === "'") {
      let k = i + 1;
      while (k < src.length && src[k] !== c && src[k] !== '\n') k += src[k] === '\\' ? 2 : 1;
      k = Math.min(k + 1, src.length);
      out += c + ' '.repeat(Math.max(0, k - i - 2)) + (k - i >= 2 ? src[k - 1] : '');
      i = k;
    } else { out += c; i++; }
  }
  return out;
}

/** Names the student's code (and the classes it was given) declare: methods and variables. */
function declaredNames(allText) {
  const code = codeOnly(allText);
  const methods = new Set(), vars = new Set();
  for (const m of code.matchAll(/\b(?:public|private|protected|static|final|\s)*[\w<>[\],\s]+?\s+(\w+)\s*\([^;{)]*\)\s*(?:throws\s+[\w.,\s]+)?\{/g)) {
    if (!/^(if|for|while|switch|catch|return|new|else)$/.test(m[1])) methods.add(m[1]);
  }
  for (const m of code.matchAll(/\b(?:int|double|boolean|char|long|float|short|byte|String|[A-Z]\w*(?:<[^<>;()]*>)?)(?:\s*\[\s*\])*\s+(\w+)\s*(?=[=;,):])/g)) vars.add(m[1]);
  return { methods: [...methods], vars: [...vars] };
}

/** The one name in the list that equals `name` ignoring case (and isn't `name`), or null. */
function caseFix(name, list) {
  const hits = [...new Set(list.filter((n) => n !== name && n.toLowerCase() === name.toLowerCase()))];
  return hits.length === 1 ? hits[0] : null;
}

const replaceSpan = (line, e, text) => line.slice(0, e.start) + text + line.slice(e.end);
const insertAfter = (line, e, text) => line.slice(0, e.end) + text + line.slice(e.end);

/**
 * One fix for one compiler error, or null. Returns { line: newLineText, why }.
 * ctx: { lines, names }
 */
function fixFor(e, ctx) {
  const line = ctx.lines[e.line - 1];
  const msg = e.msg;

  if (/^'[;)\]]' expected$/.test(msg)) {
    const ch = msg[1];
    // after the token the compiler points at, unless that's the start of the line (then the slip is elsewhere)
    if (!line.slice(0, e.end).trim()) return null;
    const why = { ';': 'missing semicolon', ')': 'missing )', ']': 'missing ]' }[ch];
    if (ch === ';' && /\belse\s*$|^\s*(if|while|for)\b.*\)\s*$/.test(line.slice(0, e.end))) return null;   // ; after a header would change the meaning
    return { line: insertAfter(line, e, ch), why };
  }

  if (/^Type mismatch: cannot convert from .+ to boolean$/.test(msg) && /^[^=!<>]*[^=!<>]=[^=][^=]*$/.test(e.text)) {
    return { line: replaceSpan(line, e, e.text.replace(/([^=!<>])=([^=])/, '$1==$2')), why: '= in a condition (should be ==)' };
  }

  let m = /^(\w+) cannot be resolved(?: to a type)?$/.exec(msg);
  if (m) {
    const t = caseFix(m[1], TYPES);
    if (t && e.text === m[1]) return { line: replaceSpan(line, e, t), why: `capitalization: ${t}` };
  }

  m = /^(\w+) cannot be resolved to a variable$/.exec(msg);
  if (m && e.text === m[1]) {
    const v = caseFix(m[1], ctx.names.vars) || caseFix(m[1], TYPES);
    if (v) return { line: replaceSpan(line, e, v), why: `capitalization: ${v}` };
  }

  m = /^The method (\w+)\(.*\) is undefined for the type (.+)$/.exec(msg);
  if (m && e.text === m[1]) {
    const type = m[2];
    if (/\[\]$/.test(type) && /^(length|size)$/.test(m[1]) && /^\s*\(\s*\)/.test(line.slice(e.end))) {
      const close = line.indexOf(')', e.end) + 1;
      return { line: line.slice(0, e.start) + 'length' + line.slice(close), why: 'an array uses .length (no parentheses)' };
    }
    if (/^(ArrayList|List)\b/.test(type) && /^length$/i.test(m[1])) return { line: replaceSpan(line, e, 'size'), why: 'an ArrayList uses .size()' };
    if (type === 'String' && /^size$/i.test(m[1])) return { line: replaceSpan(line, e, 'length'), why: 'a String uses .length()' };
    const n = caseFix(m[1], ctx.names.methods) || caseFix(m[1], API_METHODS);
    if (n) return { line: replaceSpan(line, e, n), why: `capitalization: ${n}()` };
  }

  m = /^Cannot invoke (length|size)\(\) on the array type .+$/.exec(msg);
  if (m) {
    const at = line.indexOf(`.${m[1]}`, e.start);
    const close = at < 0 ? -1 : line.indexOf(')', at);
    if (at >= 0 && close > at) return { line: `${line.slice(0, at)}.length${line.slice(close + 1)}`, why: 'an array uses .length (no parentheses)' };
  }

  if (/^length cannot be resolved or is not a field$/.test(msg) && e.text === 'length') {
    return { line: insertAfter(line, e, '()'), why: 'a String uses .length()' };
  }

  return null;
}

/**
 * Missing } where the indentation shows where the block ends: added at the end of the block's
 * last line, so no line moves. Returns { lineNo, line, why } or null when it isn't clear.
 */
function braceFix(lines) {
  const code = codeOnly(lines.join('\n')).split('\n');
  const stack = [];        // { indent, line, deeper }: deeper once a line inside is indented more than the opener
  const indentOf = (s) => s.length - s.trimStart().length;
  let lastCode = -1;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (!c.trim()) continue;
    const ind = indentOf(lines[i]);
    const top = stack[stack.length - 1];
    if (top && ind > top.indent) top.deeper = true;
    // back at (or left of) the opener's indentation without a }: the block ended on the line before.
    // Only when the block's lines were indented, so code typed with no indentation is left alone.
    if (top && top.deeper && ind <= top.indent && !/^\s*}/.test(c) && lastCode > top.line && !/\b(class|interface|enum)\b/.test(lines[top.line])) {
      return { lineNo: lastCode + 1, line: `${lines[lastCode]} }`, why: 'missing } (the indentation shows where the block ends)' };
    }
    for (const ch of c) {
      if (ch === '{') stack.push({ indent: ind, line: i, deeper: false });
      else if (ch === '}') stack.pop();
    }
    lastCode = i;
  }
  return null;
}

/**
 * Brace fixes inside each FRQ Writer part. The student typed only the part's body, so its braces
 * must balance on their own; when they don't, the class around it breaks and nothing compiles.
 * @param parts [{ id, header, first, last }] 1-based lines of each part in the built file
 * @returns [{ line, before, after, why }] (lines is changed in place; no line is added or removed)
 */
export function partFixes(lines, parts) {
  const fixes = [];
  const set = (i, after, why) => {
    if (after === lines[i]) return;
    fixes.push({ line: i + 1, before: lines[i], after, why });
    lines[i] = after;
  };
  for (const p of parts || []) {
    if (!(p.last >= p.first)) continue;
    const from = p.first - 1, to = p.last - 1;
    const codeAt = () => codeOnly(lines.join('\n')).split('\n');
    let code = codeAt();
    const codeLines = [];
    for (let i = from; i <= to; i++) if (code[i].trim()) codeLines.push(i);
    if (!codeLines.length) continue;

    // 1. The part's own method header typed again (only for a method part, not a whole class)
    const name = /\bclass\b/.test(p.header || '') ? null : (String(p.header || '').match(/(\w+)\s*\(/) || [])[1];
    const first = codeLines[0];
    if (name && new RegExp(`^\\s*(?:(?:public|private|protected|static|final)\\s+)*[\\w<>\\[\\]]+\\s+${name}\\s*\\([^;]*$`).test(code[first])) {
      const why = 'method header typed again: the grader already has it';
      set(first, lines[first].replace(/^(\s*)/, '$1// '), why);
      if (!/\{/.test(code[first]) && codeLines[1] != null && code[codeLines[1]].trim() === '{') {
        set(codeLines[1], lines[codeLines[1]].replace(/^(\s*)/, '$1// '), why);
      }
      code = codeAt();
    }

    // 2. } with nothing left to close in this part
    let depth = 0;
    for (let i = from; i <= to; i++) {
      let line = lines[i], removed = 0;
      for (let k = 0; k < code[i].length; k++) {
        const ch = code[i][k];
        if (ch === '{') depth++;
        else if (ch === '}') {
          if (depth === 0) {
            const at = k - removed;
            line = line.slice(0, at) + line.slice(at + 1);
            removed++;
          } else depth--;
        }
      }
      if (removed) set(i, line.trimEnd(), `extra } (Part ${p.id} has nothing left for it to close)`);
    }

    // 3. } missing: where the indentation shows, else at the end of the part
    for (let n = depth; n > 0; n--) {
      const slice = lines.slice(from, to + 1);
      const b = braceFix([...slice, `${' '.repeat(Math.max(0, (lines[from].length - lines[from].trimStart().length) - 4))}}`]);
      if (b && b.lineNo - 1 < slice.length) set(from + b.lineNo - 1, b.line, b.why);
      else {
        code = codeAt();
        let last = to;
        while (last > from && !code[last].trim()) last--;
        set(last, `${lines[last].trimEnd()} }`, `missing } at the end of Part ${p.id}`);
      }
    }
  }
  return fixes;
}

/**
 * Tries to make the student's file compile.
 * @param java     { compileStudent(sources, level) }
 * @param file     { fileName, text }       the student's class
 * @param others   [{ fileName, text }]     support classes, compiled alongside and never changed
 * @param level    '8' or '17'
 * @param opts     { parts }: where each FRQ Writer part sits (see partFixes)
 * @returns { ok, text, fixes: [{ line, before, after, why }], compile, rounds }
 */
export async function autoFix(java, file, others = [], level = '8', opts = {}) {
  let lines = file.text.replace(/\r\n/g, '\n').split('\n');
  const original = [...lines];
  const fixes = partFixes(lines, opts.parts);
  const names = declaredNames([file.text, ...others.map((o) => o.text)].join('\n'));
  let compile = null;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const text = lines.join('\n');
    // elif / elseif never mean anything else in Java
    if (round === 0) {
      const code = codeOnly(text).split('\n');
      lines = lines.map((l, i) => {
        if (!/\belse\s*if\b/.test(code[i]) && /\b(elif|elseif)\b/.test(code[i])) {
          const fixed = l.replace(/\b(elif|elseif)\b/, 'else if');
          fixes.push({ line: i + 1, before: l, after: fixed, why: 'elif is Python: Java writes else if' });
          return fixed;
        }
        return l;
      });
    }
    compile = await java.compileStudent([{ fileName: file.fileName, text: lines.join('\n') }, ...others], level);
    if (compile.ok || compile.graderError) break;
    const errors = readErrors(compile.messages, file.fileName, lines);
    let changed = false;
    const done = new Set();
    for (const e of errors) {
      if (done.has(e.line)) continue;           // one fix per line per round: later columns may have moved
      const f = fixFor(e, { lines, names });
      if (!f || f.line === lines[e.line - 1]) continue;
      fixes.push({ line: e.line, before: lines[e.line - 1], after: f.line, why: f.why });
      lines[e.line - 1] = f.line;
      done.add(e.line);
      changed = true;
    }
    if (!changed && errors.some((e) => /^'}' expected/.test(e.msg) || /reached end of file/.test(e.msg))) {
      const b = braceFix(lines);
      if (b && b.line !== lines[b.lineNo - 1]) {
        fixes.push({ line: b.lineNo, before: lines[b.lineNo - 1], after: b.line, why: b.why });
        lines[b.lineNo - 1] = b.line;
        changed = true;
      }
    }
    if (!changed) break;
  }
  // a line fixed twice shows once: the student's line and the final line
  const merged = [];
  for (const f of fixes) {
    const prev = merged.find((x) => x.line === f.line);
    if (prev) { prev.after = f.after; prev.whys.push(f.why); } else merged.push({ ...f, whys: [f.why], before: original[f.line - 1] ?? f.before });
  }
  // "capitalization: String; capitalization: toUpperCase()" reads as "capitalization: String, toUpperCase()"
  for (const f of merged) {
    const caps = f.whys.filter((w) => w.startsWith('capitalization: ')).map((w) => w.slice(16));
    const rest = [...new Set(f.whys.filter((w) => !w.startsWith('capitalization: ')))];
    f.why = [...rest, ...(caps.length ? [`capitalization: ${caps.join(', ')}`] : [])].join('; ');
    delete f.whys;
  }
  merged.sort((a, b) => a.line - b.line);
  return { ok: !!compile?.ok, text: lines.join('\n'), fixes: merged, compile };
}
