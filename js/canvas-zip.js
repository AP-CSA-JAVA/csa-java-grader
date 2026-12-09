// =====================================================================
// canvas-zip.js — turns a Canvas "Download Submissions" zip into
// one entry per student.
//
// Canvas names files like:
//   smithjordan_123456_7890123_Main.java
//   smithjordan_LATE_123456_7890123_Main-1.java   (resubmitted / late)
// A student's own .zip inside the Canvas zip is opened too.
// =====================================================================

import { readHeader } from './header.js';

const CANVAS_NAME = /^([^_/]+?)(_late)?_(\d+)_(\d+)_(.+)$/i;
const TEXT_EXT = new Set(['java', 'txt', 'md']);

/**
 * @param {ArrayBuffer|Blob} data  the Canvas zip
 * @param {typeof JSZip} JSZipLib
 * @returns {Promise<Student[]>}
 *   Student = { key, name, late, files: File[] }
 *   File    = { name, ext, size, text|null, fromCanvas: string }
 */
export async function readCanvasZip(data, JSZipLib) {
  const zip = await JSZipLib.loadAsync(data);
  const students = new Map();
  const entries = Object.values(zip.files).filter((e) => !e.dir && !isJunk(e.name));

  for (const entry of entries) {
    const base = entry.name.split('/').pop();
    const m = base.match(CANVAS_NAME);
    let key;
    let name;
    let late = false;
    let original;

    if (m) {
      key = m[3];                              // Canvas user id
      name = prettyName(m[1]);
      late = !!m[2];
      original = m[5];
    } else {
      // Not Canvas-named: group by top folder, or treat as one student.
      const parts = entry.name.split('/');
      key = parts.length > 1 ? parts[0] : 'student';
      name = parts.length > 1 ? parts[0] : 'Student';
      original = base;
    }

    if (!students.has(key)) students.set(key, m ? { key, name, late, files: [] } : { key, name, late, files: [], loose: true, label: name });
    const student = students.get(key);
    student.late = student.late || late;

    if (/\.zip$/i.test(original)) {
      // a student zipped their project folder
      const inner = await JSZipLib.loadAsync(await entry.async('arraybuffer'));
      for (const ie of Object.values(inner.files)) {
        if (ie.dir || isJunk(ie.name)) continue;
        student.files.push(await toFile(ie, ie.name.split('/').pop(), base));
      }
    } else {
      student.files.push(await toFile(entry, original, base));
    }
  }

  const list = [...students.values()];
  for (const s of list) {
    s.files = dedupeResubmissions(s.files);
    if (s.loose) {
      // No Canvas ID in the file names: the roster is matched by the header name (js/email.js canvasIdFor),
      // and a pick made by hand is remembered for these exact files (fingerprint).
      s.headerName = headerNameOf(s.files);
      s.fingerprint = fingerprint(s.files);
    }
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

async function toFile(entry, original, fromCanvas) {
  const name = original;
  const ext = (name.split('.').pop() || '').toLowerCase();
  const isText = TEXT_EXT.has(ext);
  const text = isText ? await entry.async('string') : null;
  const size = entry._data?.uncompressedSize ?? (text ? text.length : 0);
  return { name, ext, size, text, fromCanvas };
}

/**
 * Canvas adds "-1", "-2" to a resubmitted file (Main-1.java).
 * Keep the highest-numbered copy of each .java file; other files are kept as-is.
 */
function dedupeResubmissions(files) {
  const best = new Map();
  const others = [];
  for (const f of files) {
    if (f.ext !== 'java') { others.push(f); continue; }   // only .java names matter to javac
    const m = f.name.match(/^(.*?)(?:-(\d+))?(\.[^.]+)$/);
    const stem = m ? m[1] + m[3] : f.name;
    const ver = m && m[2] ? parseInt(m[2], 10) : 0;
    const prev = best.get(stem.toLowerCase());
    if (!prev || ver >= prev.ver) best.set(stem.toLowerCase(), { ver, file: { ...f, cleanName: stem } });
  }
  return [...[...best.values()].map((b) => b.file), ...others];
}

/** The Name (or @author) from the first .java file whose header has one filled in, or ''. */
export function headerNameOf(files) {
  for (const f of files) {
    if (f.ext !== 'java' || !f.text) continue;
    const field = readHeader(f.text).fields.find((x) => x.key === 'name');
    if (field?.filled && field.value) return clean(field.value);
    // a lone "Name: ..." or "@author ..." comment, which readHeader doesn't count as a header
    const top = f.text.split('\n').slice(0, 40).join('\n');
    const m = top.match(/^\s*(?:\/\/|\/?\*+)?\s*(?:@author\s+|(?:student\s+)?name\s*[:=-]\s*)([^\n*]+)/im);
    if (m && !/\[|your\s+name|todo/i.test(m[1]) && clean(m[1])) return clean(m[1]);
  }
  return '';
}
function clean(v) { return String(v).replace(/[\s|*/=]+$/, '').trim(); }

/** Short hash of the student's .java files, so a roster pick is remembered for these files only. */
function fingerprint(files) {
  let h = 5381;
  const text = files.filter((f) => f.text != null).map((f) => `${f.cleanName || f.name}\n${f.text}`).sort().join('\u0000');
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

function isJunk(path) {
  return /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|\.git|\.vscode|\.idea)(\/|$)/.test(path)
      || /(^|\/)\._/.test(path)
      || /\.class$/i.test(path);
}

/** "smithjordan" -> "Smithjordan"; Canvas joins last+first with no separator. */
function prettyName(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
