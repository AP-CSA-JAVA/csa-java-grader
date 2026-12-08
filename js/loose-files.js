// =====================================================================
// loose-files.js — lets the drop box take loose files or folders
// (not just a zip). The files are packed into a zip in the browser
// and read the same way as a Canvas zip (js/canvas-zip.js).
//
// How students are told apart (canvas-zip.js groups by top folder):
//   Dog.java, Main.java (no folder)       -> one student, "Student"
//   DogPizza/Dog.java ...                  -> one student, "DogPizza"
//   AidenFoster/DogPizza/Dog.java ...      -> one student, "AidenFoster"
//   Period3/AidenFoster/..., Period3/Maya/ -> one student per folder
//   Canvas-named files (smithjordan_123_456_Main.java) keep their names.
// =====================================================================

/** True when the drop or pick is one Canvas .zip or FRQ Writer .csv (the old way). */
export function isSingleZipOrCsv(list) {
  return list.length === 1 && /\.(zip|csv)$/i.test(list[0].file.name);
}

/**
 * Drops the shared top folder when it holds several student folders,
 * so "Period3/Aiden/..." and "Period3/Maya/..." become two students.
 * @param {string[]} paths  relative paths with "/"
 * @returns {string[]}
 */
export function tidyPaths(paths) {
  let out = paths.map((p) => p.replace(/\\/g, '/').replace(/^\/+/, ''));
  for (;;) {
    const split = out.map((p) => p.split('/'));
    const top = split[0]?.[0];
    if (!top || !split.every((s) => s.length >= 3 && s[0] === top)) break;
    const seconds = new Set(split.map((s) => s[1]));
    if (seconds.size < 2) break;            // one folder inside: the top folder is the student
    out = split.map((s) => s.slice(1).join('/'));
  }
  return out;
}

/**
 * Packs loose files into one zip File.
 * @param {{file: File, path: string}[]} list
 * @param {typeof JSZip} JSZipLib
 * @returns {Promise<File>}
 */
export async function zipLooseFiles(list, JSZipLib) {
  const paths = tidyPaths(list.map((x) => x.path || x.file.name));
  const zip = new JSZipLib();
  // fixed date so the same files make the same zip (saved results find it again)
  const date = new Date(2000, 0, 1);
  for (let i = 0; i < list.length; i++) {
    zip.file(paths[i], await list[i].file.arrayBuffer(), { date, createFolders: false });
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const tops = new Set(paths.map((p) => (p.includes('/') ? p.split('/')[0] : '')));
  const label = tops.size === 1 && [...tops][0] ? [...tops][0] : 'files';
  return new File([blob], `${label}.zip`, { type: 'application/zip' });
}

/** Files from an <input type=file> (with or without a folder). */
export function fromInput(fileList) {
  return [...fileList].map((file) => ({ file, path: file.webkitRelativePath || file.name }));
}

/** Files from a drag and drop, opening any dropped folders. */
export async function fromDrop(dataTransfer) {
  const entries = [...(dataTransfer.items || [])]
    .filter((it) => it.kind === 'file')
    .map((it) => (it.webkitGetAsEntry ? it.webkitGetAsEntry() : null));
  if (!entries.length || entries.some((e) => !e)) {
    return [...dataTransfer.files].map((file) => ({ file, path: file.name }));
  }
  const out = [];
  for (const e of entries) await walk(e, '', out);
  return out;
}

async function walk(entry, prefix, out) {
  if (entry.isFile) {
    const file = await new Promise((res, rej) => entry.file(res, rej));
    out.push({ file, path: prefix + file.name });
  } else if (entry.isDirectory) {
    const reader = entry.createReader();
    for (;;) {
      const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
      if (!batch.length) break;                 // readEntries returns at most 100 at a time
      for (const child of batch) await walk(child, `${prefix}${entry.name}/`, out);
    }
  }
}
