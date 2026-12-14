/**
 * FRQ Writer submissions in the grader: drop the CSV downloaded from the FRQ Writer's
 * Submissions Google Sheet (File → Download → Comma-separated values) instead of a Canvas zip.
 *
 * Same rules as frq-grader's grader/writer_to_zip.py, so a student's code is graded the same way:
 *   - each row is one student: Name, Student ID, Period, and one column per part ("Part a", "Part b", "Part 1a" …),
 *     or a "Session" column holding the whole session JSON
 *   - the Student ID matches the student to your Canvas gradebook for Canvas grades and Email students
 *     (js/email.js canvasIdFor); Sheets from before the FRQ Writer asked for it fall back to the name
 *   - a row whose FRQ column names a different FRQ is skipped (one Sheet can hold several FRQs)
 *   - the student's code for each part replaces the body of that part's method (or class) in the
 *     starter file, and Name / Period go into the starter's header
 *   - a later row from the same student replaces the earlier one, unless the later row is blank
 *     (an empty autosave submitted after the real one); then the earlier one is kept
 *   - a student's own braces never stop the CSV from loading: only the starter's braces are matched,
 *     and auto-fix (js/auto-fix.js partFixes) deals with missing or extra } in a part
 *
 * Which part fills which header comes from writer_to_zip.py itself (its FRQS table), read from the
 * frq-grader zip when it is loaded, so there is only one list to keep up to date.
 */

/** RFC 4180 CSV: quoted fields may hold commas, quotes ("") and line breaks. */
export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

/**
 * Reads the FRQS table in writer_to_zip.py.
 * @returns {{ [writerId]: [{ cls, parts: { partId: header } }] }}
 */
export function parseWriterTable(py) {
  const start = String(py || '').search(/^FRQS\s*=\s*\{/m);
  if (start < 0) return {};
  const body = py.slice(start);
  const heads = [...body.matchAll(/^\s+"(\w+)"\s*:\s*\[/gm)];
  const out = {};
  heads.forEach((h, i) => {
    const chunk = body.slice(h.index, i + 1 < heads.length ? heads[i + 1].index : undefined);
    const files = [];
    for (const m of chunk.matchAll(/"class"\s*:\s*"(\w+)"[\s\S]*?"parts"\s*:\s*\{([^}]*)\}/g)) {
      const parts = {};
      for (const p of m[2].matchAll(/"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) parts[p[1]] = p[2];
      files.push({ cls: m[1], parts });
    }
    if (files.length) out[h[1].toLowerCase()] = files;
  });
  return out;
}

/** The writer entry ({ id, parts }) that makes the given student class, or null. */
export function writerFor(table, studentClass) {
  for (const [id, files] of Object.entries(table || {})) {
    const f = files.find((x) => x.cls === studentClass);
    if (f) return { id, parts: f.parts };
  }
  return null;
}

/** (start, end) of the text between the header's { and its matching }. */
function bodySpan(src, header) {
  const i = src.indexOf(header);
  if (i < 0) throw new Error(`the starter file has no '${header}'`);
  const open = src.indexOf('{', i);
  let depth = 0;
  for (let k = open; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}' && --depth === 0) return [open + 1, k];
  }
  throw new Error(`unbalanced braces after '${header}'`);
}

/**
 * The student's whole .java file: the starter with each part's body and the header filled in.
 * Also returns where each part's code landed ({ id, header, first, last }, 1-based lines), worked
 * out while inserting, so a student's own braces (missing or extra, common in an in-class FRQ)
 * never stop the build. Only the starter's braces are matched.
 */
export function buildWithParts(starter, parts, name, period, bodies) {
  let src = String(starter);
  src = src.replace(/(\* Name:)[ \t]*/, (_, a) => `${a} ${name}`);
  src = src.replace(/(\* Period:)[ \t]*/, (_, a) => `${a} ${period}`);
  const spans = Object.entries(parts).map(([pid, header]) => {
    const [s, e] = bodySpan(src, header);
    const at = src.indexOf(header);
    const lineStart = src.lastIndexOf('\n', at - 1) + 1;
    return { pid, header, s, e, body: bodies[pid] || '', base: ' '.repeat(at - lineStart) };
  });
  // last one first so the earlier offsets stay right
  const placed = [];
  for (const { pid, header, s, e, body, base } of spans.sort((a, b) => b.s - a.s)) {
    const lines = body.trim() ? body.replace(/\r\n/g, '\n').replace(/\s+$/, '').split('\n') : [];
    const pad = `${base}    `;
    const indented = lines.map((l) => (l.trim() ? pad + l : '')).join('\n');
    const inserted = `\n${indented}${indented ? '\n' : ''}${base}`;
    const delta = inserted.split('\n').length - src.slice(s, e).split('\n').length;
    // the line after the header's {, counted before any earlier part goes in
    const first = src.slice(0, s).split('\n').length + 1;
    src = `${src.slice(0, s)}${inserted}${src.slice(e)}`;
    placed.push({ pid, header, s, first, count: lines.length, delta });
  }
  // earlier parts went in after this one was placed, so add the lines they added
  const where = placed.map(({ pid, header, s, first, count }) => {
    const shift = placed.filter((q) => q.s < s).reduce((n, q) => n + q.delta, 0);
    return { id: pid, header, first: first + shift, last: first + shift + count - 1 };
  }).sort((a, b) => a.first - b.first);
  return { text: src, parts: where };
}

/** The student's whole .java file: the starter with each part's body and the header filled in. */
export function buildSource(starter, parts, name, period, bodies) {
  return buildWithParts(starter, parts, name, period, bodies).text;
}

/**
 * Where each part's code sits in the built file: [{ id, first, last }] as 1-based line numbers,
 * so feedback can say "Part a, line 2" (the student typed the parts, never saw the whole file).
 */
export function partLines(src, parts) {
  const lineAt = (i) => src.slice(0, i).split('\n').length;
  return Object.entries(parts).map(([id, header]) => {
    const [s, e] = bodySpan(src, header);
    return { id, first: lineAt(s) + 1, last: lineAt(e) - 1 };
  });
}

const slug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]/g, '') || 'student';

/**
 * Students from an FRQ Writer CSV, shaped like readCanvasZip's (one .java file each).
 * @param writer { id, parts, starter, cls }   from the loaded FRQ (spec.writer)
 * @returns { students, skipped, duplicates: [names], blankLater: [names], problems: [text] }
 */
export function writerStudents(csvText, writer) {
  const rows = parseCsv(csvText);
  if (!rows.length) throw new Error('The CSV is empty.');
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (n) => head.indexOf(n);
  const partCols = head.map((h, i) => [h, i]).filter(([h]) => h.startsWith('part ')).map(([h, i]) => [h.slice(5).trim(), i]);
  if (col('name') < 0 && col('session') < 0) throw new Error('This CSV has no Name column. Download it from the FRQ Writer Submissions Sheet (File → Download → Comma-separated values).');
  if (!partCols.length && col('session') < 0) throw new Error('This CSV has no "Part …" columns, so it does not look like FRQ Writer submissions.');

  const byKey = new Map();
  const duplicates = [];
  const problems = [];
  const blankLater = [];
  let skipped = 0;
  for (const row of rows.slice(1)) {
    const cell = (i) => (i >= 0 ? (row[i] ?? '') : '');
    let name, period, bodies, frq, sid;
    const sess = cell(col('session')).trim();
    if (sess.startsWith('{')) {
      let o;
      try { o = JSON.parse(sess); } catch { problems.push(`a Session cell that is not valid JSON (${cell(col('name')) || 'no name'})`); continue; }
      name = o.name || ''; period = o.period || ''; bodies = o.final || {}; frq = o.frq || ''; sid = o.sid || '';
    } else {
      name = cell(col('name')); period = cell(col('period')); sid = cell(col('student id'));
      bodies = Object.fromEntries(partCols.map(([pid, i]) => [pid, cell(i)]));
      frq = cell(col('frq'));
    }
    if (String(frq).trim() && String(frq).trim().toLowerCase() !== writer.id) { skipped++; continue; }
    name = String(name).trim() || 'Student';
    // the student ID they signed in with (FRQ Writer asks for it); older Sheets have names only
    sid = String(sid || '').trim().replace(/\s+/g, '');
    const key = sid ? `writer:id:${sid.toLowerCase()}` : `writer:${slug(name)}`;
    const blank = !Object.values(bodies).some((b) => String(b || '').trim());
    if (byKey.has(key) && blank) { blankLater.push(name); continue; }
    if (byKey.has(key)) duplicates.push(name);
    let text, where;
    try { ({ text, parts: where } = buildWithParts(writer.starter, writer.parts, name, String(period).trim(), bodies)); } catch (err) {
      problems.push(`${name}: ${err.message}`); continue;
    }
    const fileName = `${writer.cls}.java`;
    byKey.set(key, {
      key, name, sid, late: false, period: String(period).trim(), writer: true, parts: where,
      files: [{ name: fileName, cleanName: fileName, ext: 'java', size: text.length, text, fromCanvas: '' }],
    });
  }
  const students = [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name));
  return { students, skipped, duplicates: [...new Set(duplicates)], blankLater: [...new Set(blankLater)], problems };
}
