// =====================================================================
// email.js — "Email students": sends each student their feedback and
// correction sheet through YOUR Google Apps Script mailer.
//
// The page can't send email by itself, so it hands each message to a small
// Apps Script web app that runs under your school Google account
// (apps-script/Mailer.gs; setup steps in EMAIL-SETUP.md).
//
// Nothing private lives in this public repo:
//   • the mailer URL is typed in once and kept in this browser
//   • the mailer key is typed in each session and never saved to disk
//   • the roster (Canvas ID -> email) is loaded from a Canvas gradebook
//     export and kept in this browser only
//
// Safeguards: test mode (on by default, sends to you), a preview of every
// address before anything is sent, roster/name checks, and a sent log on
// both sides so a student never gets the same email twice by accident.
// =====================================================================

import { CONFIG } from './config.js';

const ROSTER_KEY = 'grader:roster';
const FIX_KEY = 'grader:rosterFix';            // FRQ Writer student ID (or name) -> Canvas ID you picked
const URL_KEY = 'grader:mailerUrl';
const KEY_KEY = 'grader:mailerKey';          // sessionStorage only
const SENT_PREFIX = 'grader:sent:';

const E = CONFIG.email;

// The mailer refuses to send the same assignment slug to a student twice, so notices get their own
// slug: a "no .java" reminder never blocks the real correction sheet once the student resubmits.
const KIND_SUFFIX = { graded: '', nofile: ' (no .java)', missing: ' (no submission)' };

/**
 * @param {object} app
 *   getStudents(), getResult(key), getFinal(key), outSpec(),
 *   feedbackText(r, spec, final), studentPdf(r, spec) -> jsPDF doc,
 *   sheetFileName(r, spec), specSlug(spec), specTitle(spec), escapeHtml(s)
 */
export function initEmail(app) {
  const $ = (id) => document.getElementById(id);
  const dlg = $('emailDialog');
  const els = {
    open: $('emailBtn'), url: $('mailerUrl'), key: $('mailerKey'), ping: $('mailerPing'), pingText: $('mailerPingText'),
    rosterText: $('rosterText'), rosterBtn: $('rosterBtn'), rosterInput: $('rosterInput'), rosterClear: $('rosterClear'),
    test: $('emailTest'), attach: $('emailAttach'), body: $('emailBody'), all: $('emailAll'),
    count: $('emailCount'), send: $('emailSend'), stop: $('emailStop'), close: $('emailClose'), note: $('emailNote'),
  };
  const esc = app.escapeHtml;
  let sending = false;
  let stopAsked = false;

  // Settings from mailer.js in the private assignments zip win; otherwise what was typed here.
  const courseEl = $('emailCourse');
  if (courseEl) courseEl.textContent = `[${E.course}]`;

  function fillSettings() {
    const pm = app.privateMailer?.();
    // A browser can autofill a saved login here; anything that isn't an https URL is dropped.
    const saved = localGet(URL_KEY) || '';
    els.url.value = pm?.url || (/^https:\/\//.test(saved) ? saved : '');
    els.key.value = pm?.key || sessionGet(KEY_KEY) || '';
    els.url.title = els.key.title = pm ? 'Filled in from mailer.js in your assignments zip' : '';
  }
  fillSettings();
  els.url.addEventListener('change', () => { localSet(URL_KEY, els.url.value.trim()); });
  els.key.addEventListener('change', () => { sessionSet(KEY_KEY, els.key.value); });

  els.open.addEventListener('click', () => {
    fillSettings();
    els.test.checked = true;                  // every time: a real send is a deliberate choice
    els.note.textContent = '';
    showRoster();
    renderRows();
    dlg.showModal();
  });
  els.close.addEventListener('click', () => { if (!sending) dlg.close(); });
  dlg.addEventListener('cancel', (e) => { if (sending) e.preventDefault(); });
  els.test.addEventListener('change', updateCount);
  wireRosterPicker(els.body, () => app.getStudents(), () => renderRows());
  els.all.addEventListener('change', () => {
    for (const cb of els.body.querySelectorAll('input[type=checkbox]:not(:disabled)')) cb.checked = els.all.checked;
    updateCount();
  });
  els.stop.addEventListener('click', () => { stopAsked = true; els.stop.disabled = true; });

  // ---------------- Roster ----------------
  els.rosterBtn.addEventListener('click', () => els.rosterInput.click());
  els.rosterInput.addEventListener('change', async () => {
    const f = els.rosterInput.files[0];
    els.rosterInput.value = '';
    if (!f) return;
    try {
      const roster = parseRoster(await f.text(), f.name);
      localSetJSON(ROSTER_KEY, roster);
      rosterChanged();
      els.note.textContent = '';
    } catch (err) {
      els.note.textContent = err.message;
    }
    showRoster();
    renderRows();
  });
  els.rosterClear.addEventListener('click', () => {
    localRemove(ROSTER_KEY);
    rosterChanged();
    showRoster();
    renderRows();
  });

  function showRoster() {
    const r = localGetJSON(ROSTER_KEY);
    els.rosterText.textContent = r
      ? `${Object.keys(r.rows).length} students from ${r.source}, loaded ${new Date(r.loadedAt).toLocaleDateString()}`
      : 'No roster yet. Canvas → Grades → Export → CSV, then load it here.';
    els.rosterClear.hidden = !r;
  }

  // ---------------- Connection test ----------------
  els.ping.addEventListener('click', async () => {
    els.pingText.textContent = 'Checking…';
    try {
      const res = await post({ action: 'ping' });
      els.pingText.textContent = `Connected. Sends from ${res.from} · ${res.quota} emails left today`;
    } catch (err) {
      els.pingText.textContent = err.message;
    }
  });

  // ---------------- Preview table ----------------
  function rowsData() {
    const roster = localGetJSON(ROSTER_KEY);
    const spec = app.outSpec();
    const logs = { graded: sentLog(spec, 'graded'), nofile: sentLog(spec, 'nofile'), missing: sentLog(spec, 'missing') };
    const addressProblem = (entry) => (!roster ? 'Load a roster'
      : !entry ? 'Not on roster'
      : !entry.email ? 'No email on roster'
      : !emailAllowed(entry.email) ? `Not an @${E.domain} address` : '');

    const students = app.getStudents();
    const rows = students.map((st) => {
      const r = app.getResult(st.key);
      const canvasId = canvasIdFor(st, roster);
      const entry = canvasId ? roster.rows[canvasId] : null;
      const kind = r && r.submission && !r.submission.hasJava ? 'nofile' : 'graded';
      const d = { st, r, entry, canvasId, kind, sentAt: logs[kind][st.key]?.at || null, problem: '', warn: '' };
      if (!r) d.problem = 'Not graded';
      else if (!r.scores) d.problem = 'Marked CHECK';
      else d.problem = !entry && roster && st.writer
        ? (st.sid ? `Student ID ${st.sid} not on roster` : 'No student ID, and the name matches no one on the roster')
        : addressProblem(entry);
      if (!d.problem && !sameName(st.name, entry.keys)) d.warn = 'Roster name differs';
      if (r?.scores && kind === 'graded') {
        const s = r.scores;
        const fin = app.getFinal(st.key);
        d.score = s.mode === 'points' ? `${fin ?? s.points}/${s.maxPoints}` : `${fin ?? s.suggested}/5`;
      }
      return d;
    });

    // On the roster, nothing in the zip. Only for a real Canvas zip (numeric Canvas IDs),
    // so a folder of loose files doesn't list the whole class as missing.
    // FRQ Writer submissions count too: their students are matched by student ID (canvasIdFor).
    const fromCanvas = students.some((st) => /^\d+$/.test(st.key) || st.writer);
    if (roster && fromCanvas) {
      const turnedIn = new Set(rows.map((d) => d.canvasId).filter(Boolean));
      const absent = Object.entries(roster.rows).filter(([id]) => !turnedIn.has(id))
        .sort((x, y) => (x[1].name || '').localeCompare(y[1].name || ''));
      for (const [id, entry] of absent) {
        rows.push({
          st: { key: id, name: entry.name || id, files: [] }, r: null, entry, canvasId: id, kind: 'missing',
          sentAt: logs.missing[id]?.at || null, problem: addressProblem(entry), warn: '',
        });
      }
    }
    return rows;
  }

  function renderRows() {
    const data = rowsData();
    els.body.innerHTML = '';
    for (const d of data) {
      const tr = document.createElement('tr');
      tr.dataset.key = d.st.key;
      tr.dataset.kind = d.kind;
      const can = !d.problem;
      // "No submission" reminders start unchecked: the roster can hold students who dropped or are excused.
      const checked = can && !d.warn && !d.sentAt && d.kind !== 'missing';
      const showRosterName = d.entry?.name && d.kind !== 'missing';
      tr.innerHTML = `<td><input type="checkbox" ${can ? '' : 'disabled'} ${checked ? 'checked' : ''} aria-label="Send to ${esc(d.st.name)}"></td>`
        + `<td class="em-name">${esc(d.st.name)}${showRosterName ? `<div class="muted small">${esc(d.entry.name)}</div>` : ''}`
        + `${d.kind !== 'missing' ? rosterPickerHtml(d.st, localGetJSON(ROSTER_KEY), esc) : ''}</td>`
        + `<td class="em-addr">${esc(d.entry?.email || '—')}</td>`
        + `<td>${esc(d.score || '—')}</td>`
        + `<td class="em-status">${statusHtml(d)}</td>`;
      tr.querySelector('input').addEventListener('change', updateCount);
      els.body.append(tr);
    }
    els.all.checked = false;
    updateCount();
  }

  function statusHtml(d) {
    const tag = d.kind === 'nofile' ? 'No .java file' : d.kind === 'missing' ? 'No submission' : '';
    if (d.problem) return `<span class="em-bad">${tag ? `${esc(tag)} · ` : ''}${esc(d.problem)}</span>`;
    if (d.warn) return `<span class="em-warn" title="Check that this is the same student before sending">${esc(d.warn)}</span>`;
    if (d.sentAt) return `<span class="muted">${tag ? `${esc(tag)} · ` : ''}Sent ${esc(new Date(d.sentAt).toLocaleDateString())}</span>`;
    if (d.kind === 'nofile') return '<span class="em-warn">No .java file: resubmit email</span>';
    if (d.kind === 'missing') return '<span class="em-warn">No submission: reminder email</span>';
    return '<span class="muted">Ready</span>';
  }

  function selectedKeys() {
    return [...els.body.querySelectorAll('tr')].filter((tr) => tr.querySelector('input:checked')).map((tr) => `${tr.dataset.kind}:${tr.dataset.key}`);
  }

  function updateCount() {
    const n = selectedKeys().length;
    const test = els.test.checked;
    const goes = test ? Math.min(n, E.testLimit) : n;
    els.count.textContent = test
      ? `${n} selected · test run sends the first ${goes} to you, not the students`
      : `${n} selected · sends to the students`;
    els.send.textContent = test ? `Send ${goes} test email${goes === 1 ? '' : 's'} to me` : `Send ${n} email${n === 1 ? '' : 's'} to students`;
    els.send.classList.toggle('btn-danger', !test);
    els.send.disabled = sending || !n;
  }

  function rowFor(id) {
    const [kind, key] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)];
    return els.body.querySelector(`tr[data-kind="${kind}"][data-key="${cssEscape(key)}"]`);
  }
  function setStatus(id, html) {
    const cell = rowFor(id)?.querySelector('.em-status');
    if (cell) cell.innerHTML = html;
  }

  // ---------------- Sending ----------------
  els.send.addEventListener('click', async () => {
    const test = els.test.checked;
    let keys = selectedKeys();
    if (!keys.length) return;
    if (!els.url.value.trim() || !els.key.value) { els.note.textContent = 'Enter the mailer URL and key first (see EMAIL-SETUP.md).'; return; }
    if (test) keys = keys.slice(0, E.testLimit);
    else if (!confirm(`Send ${keys.length} email${keys.length === 1 ? '' : 's'} to students now?`)) return;

    const spec = app.outSpec();
    const roster = localGetJSON(ROSTER_KEY);
    const data = new Map(rowsData().map((d) => [`${d.kind}:${d.st.key}`, d]));
    sending = true; stopAsked = false;
    els.stop.hidden = false; els.stop.disabled = false; els.close.disabled = true;
    updateCount();
    let ok = 0; let failed = 0; let skipped = 0;

    for (const id of keys) {
      if (stopAsked) break;
      const d = data.get(id);
      if (!d || d.problem) continue;
      const key = d.st.key;
      const entry = roster.rows[d.canvasId];
      setStatus(id, '<span class="spinner"></span>Sending…');
      try {
        const msg = buildMessage(d, entry, spec, test);
        const res = await post(msg);
        if (res.status === 'duplicate') {
          skipped++;
          setStatus(id, `<span class="muted">Already sent ${esc(res.sentAt ? new Date(res.sentAt).toLocaleDateString() : '')} (skipped)</span>`);
          markSent(spec, key, entry.email, res.sentAt, d.kind);
        } else if (res.status === 'test') {
          ok++;
          setStatus(id, `<span class="em-ok">Test sent to ${esc(res.to)}</span>`);
        } else {
          ok++;
          markSent(spec, key, entry.email, null, d.kind);
          setStatus(id, '<span class="em-ok">Sent</span>');
          const cb = rowFor(id)?.querySelector('input');
          if (cb) cb.checked = false;
        }
      } catch (err) {
        failed++;
        setStatus(id, `<span class="em-bad">${esc(err.message)}</span>`);
        if (err.fatal) break;                  // wrong key / bad URL: don't keep trying
      }
    }

    sending = false;
    els.stop.hidden = true; els.close.disabled = false;
    updateCount();
    els.note.textContent = `${test ? 'Test: ' : ''}${ok} sent${skipped ? `, ${skipped} already sent before` : ''}${failed ? `, ${failed} failed` : ''}${stopAsked ? ' (stopped)' : ''}.`
      + (test && ok ? ' Check your inbox, then uncheck “Test run” to send to students.' : '');
  });

  function buildMessage(d, entry, spec, test) {
    const { r, kind } = d;
    const vars = {
      first: entry.first || 'there',
      name: entry.name || d.st.name,
      assignment: app.specTitle(spec),
      course: E.course,
      score: d.score || '',
      files: (d.st.files || []).map((f) => f.name).join(', ') || 'other files',
    };
    const fill = (t) => t.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
    const msg = {
      action: 'send',
      test,
      course: E.course,
      assignment: app.specSlug(spec) + KIND_SUFFIX[kind],
      canvasId: d.canvasId || d.st.key,
      student: vars.name,
      to: entry.email,
    };
    if (kind !== 'graded') {
      const t = kind === 'nofile' ? E.noFile : E.missing;
      msg.subject = fill(t.subject);
      msg.body = fill(t.intro);
      return msg;                                // nothing to attach
    }
    const fin = app.getFinal(r.key);
    msg.subject = fill(E.subject);
    msg.body = `${fill(E.intro)}\n\n${app.feedbackText(r, spec, fin)}`;
    if (els.attach.checked) {
      const uri = app.studentPdf(r, spec).output('datauristring');
      msg.pdfName = app.sheetFileName(r, spec).replace(/^[^_]+_(?:late_)?\d+_\d+_/i, '');
      msg.pdfBase64 = uri.slice(uri.indexOf('base64,') + 7);
    }
    return msg;
  }

  async function post(payload) {
    const url = els.url.value.trim();
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) {
      throw fatal('The mailer URL should look like https://script.google.com/macros/s/…/exec');
    }
    let res;
    try {
      // A plain-text body keeps this a "simple" request, so Apps Script needs no CORS preflight.
      res = await fetch(url, { method: 'POST', body: JSON.stringify({ ...payload, key: els.key.value }) });
    } catch {
      throw fatal('Could not reach the mailer. Check the URL, and that the deployment allows “Anyone”.');
    }
    let json;
    try { json = await res.json(); } catch { throw fatal('The mailer did not answer with JSON. Is the URL the /exec link of the deployment?'); }
    if (!json.ok) {
      const err = new Error(json.error || 'Mailer error');
      err.fatal = !!json.fatal;
      throw err;
    }
    return json;
  }

  return { refresh: () => { if (dlg.open && !sending) renderRows(); } };
}

// ---------------------------------------------------------------------
// Roster: a Canvas gradebook export (Grades → Export → Export Current
// Gradebook View), or any CSV with an ID column and an Email column.
// ---------------------------------------------------------------------

export function parseRoster(text, source = 'roster.csv') {
  const rows = parseCsv(text.replace(/^﻿/, ''));
  if (rows.length < 2) throw new Error('That roster file is empty.');
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names) => names.map((n) => head.indexOf(n.toLowerCase())).find((i) => i >= 0) ?? -1;

  const idCol = col('ID', 'Canvas ID', 'Canvas User ID', 'User ID');
  const nameCol = col('Student', 'Name', 'Student Name');
  const emailCol = col('Email', 'Email Address', 'E-mail');
  const sisCol = col(E.idColumn);
  if (idCol < 0) throw new Error('No “ID” column found. Use Canvas → Grades → Export → Export Current Gradebook View.');
  if (emailCol < 0 && sisCol < 0) throw new Error(`No “Email” or “${E.idColumn}” column found in the roster.`);

  // Kept for the Canvas grade import (js/canvas-grades.js).
  const sisUserCol = col('SIS User ID');
  const sisLoginCol = col('SIS Login ID');
  const sectionCol = col('Section');
  const cell = (row, i) => (i >= 0 ? (row[i] || '').trim() : '');

  // Assignment columns look like "1.11.2 Race Car (123456)". The "Points Possible" row holds their points.
  const pointsRow = rows.slice(1).find((r) => /points possible/i.test(cell(r, nameCol >= 0 ? nameCol : 0)));
  const assignments = [];
  rows[0].forEach((h, i) => {
    const m = String(h).trim().match(/^(.*\S)\s*\((\d+)\)$/);
    if (!m || i === idCol) return;
    const pts = pointsRow ? parseFloat(cell(pointsRow, i)) : NaN;
    assignments.push({ header: String(h).trim(), name: m[1], canvasId: m[2], points: Number.isFinite(pts) ? pts : null });
  });

  const out = {};
  for (const row of rows.slice(1)) {
    const id = (row[idCol] || '').trim();
    if (!/^\d+$/.test(id)) continue;            // skips Canvas's "Points Possible" row and blanks
    const name = nameCol >= 0 ? (row[nameCol] || '').trim() : '';
    let email = emailCol >= 0 ? (row[emailCol] || '').trim() : '';
    if (!email && sisCol >= 0) {
      const v = (row[sisCol] || '').trim();
      email = v.includes('@') ? v : v ? `${v}@${E.domain}` : '';
    }
    out[id] = {
      name: displayName(name), first: firstName(name), keys: nameKeys(name), email: email.toLowerCase(),
      canvas: { student: name, sisUser: cell(row, sisUserCol), sisLogin: cell(row, sisLoginCol), section: cell(row, sectionCol) },
    };
  }
  if (!Object.keys(out).length) throw new Error('No students found in that roster.');
  return { source, loadedAt: Date.now(), rows: out, assignments };
}

/** "Smith, Jordan" -> "Jordan Smith" */
function displayName(n) {
  const m = n.match(/^([^,]+),\s*(.+)$/);
  return m ? `${m[2]} ${m[1]}` : n;
}
function firstName(n) {
  const m = n.match(/^[^,]+,\s*(\S+)/);
  return m ? m[1] : (n.split(/\s+/)[0] || '');
}

/** Ways the roster name could appear in a Canvas file name (last+first squashed). */
function nameKeys(n) {
  const m = n.match(/^([^,]+),\s*(.+)$/);
  if (m) return [letters(m[1]) + letters(m[2])];               // "Smith, Jordan Lee" -> smithjordanlee
  const parts = n.split(/\s+/).filter(Boolean);
  if (!parts.length) return [];
  const keys = [];
  for (let i = 1; i < parts.length; i++) {                       // "Jordan Lee Smith": try each split
    keys.push(letters(parts.slice(i).join('')) + letters(parts.slice(0, i).join('')));
  }
  keys.push(letters(n));
  return keys;
}

/**
 * True when the submission's name fits the roster name. No roster name: nothing to check.
 * Canvas zips give "Smithjordan" (last + first); FRQ Writer gives what the student typed,
 * usually "Jordan Smith", so the last word moved to the front is tried too.
 */
export function sameName(zipName, keys = []) {
  const words = String(zipName || '').trim().split(/\s+/).filter(Boolean);
  const tries = [letters(zipName)];
  if (words.length > 1) tries.push(letters(words.slice(-1).concat(words.slice(0, -1)).join('')));
  if (!tries[0] || !keys.length) return true;
  return tries.some((z) => keys.some((k) => k && (k === z || k.startsWith(z) || z.startsWith(k))));
}

/**
 * The roster's Canvas ID for a student, or null.
 *  - Canvas zips: the Canvas ID is the student's key.
 *  - FRQ Writer CSVs (st.writer): the student ID they signed in with, matched against the roster's
 *    SIS User ID, SIS Login ID, or the part of their email before the @ (in Long Beach these are the student ID).
 *    Without a student ID (older submissions), a name that fits exactly one roster student.
 *    A student ID that isn't in the roster matches no one (shown as a problem to fix).
 */
export function canvasIdFor(st, roster) {
  return rosterMatch(st, roster).id;
}

/**
 * The roster match and how it was made: { id, how } with how one of
 * 'canvas' (Canvas zip ID), 'picked' (you chose), 'sid' (FRQ Writer student ID),
 * 'name' (FRQ Writer name), 'header' (the Name line in a loose file's header),
 * 'folder' (a loose student's folder name, like AidenFoster). { id: null } when none.
 *
 * Loose files (dropped .java files or folders, not a Canvas zip) have no Canvas ID.
 * They match the one roster student whose name fits the header's Name line
 * (or the folder name); otherwise you pick the student from the dropdown.
 */
export function rosterMatch(st, roster) {
  const none = { id: null, how: null };
  if (!roster?.rows || !st) return none;
  if (!st.loose && roster.rows[st.key]) return { id: st.key, how: 'canvas' };
  if (!st.writer && !st.loose) return none;
  const picked = rosterFixes()[fixKey(st)];          // you picked this student by hand (rosterPickerHtml)
  if (picked && roster.rows[picked]) return { id: picked, how: 'picked' };
  if (st.loose) {
    for (const [name, how] of [[st.headerName, 'header'], [st.label, 'folder']]) {
      if (!name || /^student$/i.test(name)) continue;
      const fits = Object.entries(roster.rows).filter(([, e]) => fitsLoose(name, e));
      if (fits.length === 1) return { id: fits[0][0], how };
    }
    return none;
  }
  return { id: writerMatch(st, roster), how: st.sid ? 'sid' : 'name' };
}

function writerMatch(st, roster) {
  const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const sid = norm(st.sid);
  if (sid) {
    const hit = Object.entries(roster.rows).find(([, e]) => [e.canvas?.sisUser, e.canvas?.sisLogin, String(e.email || '').split('@')[0]]
      .some((v) => norm(v) === sid));
    // a student ID that isn't in the gradebook is shown as a problem rather than guessed from the name,
    // so a mistyped ID gets noticed
    return hit ? hit[0] : null;
  }
  const fits = Object.entries(roster.rows).filter(([, e]) => e.keys?.length && sameExact(st.name, e.keys));
  return fits.length === 1 ? fits[0][0] : null;
}

/**
 * A loose file's name fits a roster student exactly: "Maria Garcia", "Garcia, Maria", "Garcia Maria",
 * or squashed like a folder name ("MariaGarcia", "GarciaMaria"). A middle name may be left off.
 */
function fitsLoose(name, e) {
  const full = e?.canvas?.student || '';
  const m = full.match(/^([^,]+),\s*(.+)$/);
  if (!m) return !!e?.keys?.length && sameExact(name, e.keys);
  const last = letters(m[1]);
  const firsts = m[2].trim().split(/\s+/);
  const forms = new Set();
  for (const f of [letters(firsts[0]), letters(firsts.join(''))]) { forms.add(last + f); forms.add(f + last); }
  const z = letters(String(name).replace(/,/g, ' '));
  return z.length > 2 && forms.has(z);
}

// ---------------------------------------------------------------------
// Fixing a match by hand: an FRQ Writer student whose ID isn't in the gradebook (a typo) gets a
// dropdown of the roster in Canvas grades and Email students. The pick is remembered for that
// student ID (or name, when there's no ID), so it's fixed once for every FRQ.
// ---------------------------------------------------------------------

function fixKey(st) {
  if (st.loose) return `file:${st.fingerprint || letters(st.headerName || st.label || st.name)}`;
  const sid = String(st.sid || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return sid ? `sid:${sid}` : `name:${letters(st.name)}`;
}
function rosterFixes() { try { return JSON.parse(localStorage.getItem(FIX_KEY)) || {}; } catch { return {}; } }

/** Remembers (or with id = '' forgets) which roster student this FRQ Writer student is. */
export function setRosterFix(st, id) {
  const all = rosterFixes();
  if (id) all[fixKey(st)] = id; else delete all[fixKey(st)];
  try { localStorage.setItem(FIX_KEY, JSON.stringify(all)); } catch { /* storage full */ }
  rosterChanged();
}

/** Tells the page a roster or a pick changed, so loose students' names update in the table. */
export function rosterChanged() {
  if (typeof window !== 'undefined' && window.dispatchEvent) window.dispatchEvent(new Event('grader:roster-changed'));
}

/** True when this student's match came from your pick. */
export function isRosterFix(st, roster) {
  const id = rosterFixes()[fixKey(st)];
  if (st?.loose) return !!(id && roster?.rows?.[id]);
  return !!(st?.writer && id && roster?.rows?.[id] && !roster.rows[st.key]);
}

/**
 * The cell content for a match you can fix: a dropdown of the roster for an unmatched FRQ Writer student,
 * or "picked by you · undo" for one you matched. '' for everyone else. Wire it with wireRosterPicker.
 */
export function rosterPickerHtml(st, roster, esc) {
  if (!(st?.writer || st?.loose) || !roster?.rows) return '';
  if (isRosterFix(st, roster)) return `<div class="muted small">Matched by you · <button type="button" class="btn-link" data-unfix="${esc(st.key)}">undo</button></div>`;
  const { id, how } = rosterMatch(st, roster);
  const select = (hidden) => {
    const opts = Object.entries(roster.rows).map(([rid, e]) => [rid, e.canvas?.student || e.name || rid])
      .sort((a, b) => a[1].localeCompare(b[1]))
      .map(([rid, n]) => `<option value="${esc(rid)}"${rid === id ? ' selected' : ''}>${esc(n)}</option>`).join('');
    return `<select class="select fix-pick" data-fix="${esc(st.key)}"${hidden ? ' hidden' : ''} aria-label="Pick who ${esc(st.label || st.name)} is">`
      + `<option value="">Pick the student…</option>${opts}</select>`;
  };
  if (id && (how === 'header' || how === 'folder')) {
    // matched automatically: say how, and let you change it
    return `<div class="muted small fix-how">Matched by ${how === 'header' ? 'the header name' : 'the folder name'} · `
      + `<button type="button" class="btn-link" data-change="${esc(st.key)}">change</button></div>${select(true)}`;
  }
  if (id) return '';
  return (st.loose ? `<div class="muted small">No Canvas ID${st.headerName ? `; header says “${esc(st.headerName)}”` : ''}</div>` : '') + select(false);
}

/** One listener for a table that shows rosterPickerHtml cells. onChange re-renders. */
export function wireRosterPicker(tbody, getStudents, onChange) {
  const find = (key) => getStudents().find((s) => s.key === key);
  tbody.addEventListener('change', (e) => {
    const sel = e.target.closest('select[data-fix]');
    if (!sel || !sel.value) return;
    const st = find(sel.dataset.fix);
    if (st) { setRosterFix(st, sel.value); onChange(); }
  });
  tbody.addEventListener('click', (e) => {
    const ch = e.target.closest('[data-change]');
    if (ch) {
      const sel = ch.parentElement?.nextElementSibling;
      if (sel?.matches('select[data-fix]')) { ch.parentElement.hidden = true; sel.hidden = false; sel.focus(); }
      return;
    }
    const b = e.target.closest('[data-unfix]');
    if (!b) return;
    const st = find(b.dataset.unfix);
    if (st) { setRosterFix(st, ''); onChange(); }
  });
}

/** Whole-name match (first last or last first), for students with no student ID. */
function sameExact(name, keys) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return false;
  const tries = [letters(name), letters(words.slice(-1).concat(words.slice(0, -1)).join(''))];
  return tries.some((z) => keys.includes(z));
}
function letters(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z]/g, ''); }

function emailAllowed(email) {
  return new RegExp(`^[^@\\s]+@${E.domain.replace(/\./g, '\\.')}$`, 'i').test(email);
}

function parseCsv(text) {
  const rows = [];
  let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim()));
}

// ---------------------------------------------------------------------
// Local sent log (the mailer keeps the real one in its Google Sheet)
// ---------------------------------------------------------------------

function sentLog(spec, kind = 'graded') { return localGetJSON(SENT_PREFIX + slugOf(spec, kind)) || {}; }
function markSent(spec, key, to, at = null, kind = 'graded') {
  const log = sentLog(spec, kind);
  log[key] = { to, at: at || new Date().toISOString() };
  localSetJSON(SENT_PREFIX + slugOf(spec, kind), log);
}
function slugOf(spec, kind = 'graded') { return String(spec.displayTitle || spec.id) + KIND_SUFFIX[kind]; }

function fatal(msg) { const e = new Error(msg); e.fatal = true; return e; }
function cssEscape(s) { return window.CSS?.escape ? CSS.escape(s) : String(s).replace(/"/g, '\\"'); }
function localGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function localSet(k, v) { try { localStorage.setItem(k, v); } catch { /* blocked */ } }
function localRemove(k) { try { localStorage.removeItem(k); } catch { /* blocked */ } }
function localGetJSON(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
function localSetJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } }
function sessionGet(k) { try { return sessionStorage.getItem(k); } catch { return null; } }
function sessionSet(k, v) { try { sessionStorage.setItem(k, v); } catch { /* blocked */ } }
