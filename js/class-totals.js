/**
 * Class totals for FRQs: how many students earned each rubric point, saved to the "CSA Class Totals" Google Sheet
 * so the next quiz can be built from the skills most students missed.
 *
 *   - Only counts leave the browser: the FRQ's name, each point's criterion, earned, out of. Never a name, ID or score.
 *   - They save by themselves once every student has a ✓ or ✗ on every point, and again if a mark changes.
 *   - The MCQ Exam Apps Script writes the Sheet (frq-toolkit's McqExam.gs). Connect once per browser with the teacher email and
 *     passcode; the browser then keeps a key that can only save class totals. The passcode isn't kept.
 *   - Test students are left out, and fewer than 5 students are never sent (small counts could point to one person).
 */
import { CONFIG } from './config.js';
import { needsHand } from './hand-grade.js';

const KEY = 'grader:totalsKey';
const SENT = 'grader:totalsSent:';
const MIN = 5;
const TEST_NAME = /^(test|extra)[\s,]+(kid|student)$|^(kid|student)[\s,]+(test|extra)$/i;
const idOf = (label) => String(label || '').split(' · ')[0].trim();

/** Counts each rubric point. { items: [{ q, skill, earned, outOf }], done, waiting }; students still waiting aren't counted. */
export function tally(students, getResult, spec) {
  const points = spec.rubric.flatMap((part) => part.points);
  const earned = Object.fromEntries(points.map((p) => [p.id, 0]));
  let done = 0; let waiting = 0;
  for (const st of students) {
    if (TEST_NAME.test(String(st.name).trim())) continue;
    const r = getResult(st.key);
    if (r && !r.stuck && (!r.scores || !r.compile)) continue;                      // no .java file: nothing to count
    if (!r || r.stuck || needsHand(r, spec)) { waiting++; continue; }
    const pass = new Map(r.runs.flatMap((run) => run.checks || []).map((c) => [idOf(c.label), c.pass]));
    done++;
    for (const p of points) if (pass.get(p.id) === true) earned[p.id]++;
  }
  return { items: points.map((p) => ({ q: p.id, skill: p.criterion, earned: earned[p.id], outOf: done })), done, waiting };
}

/** @param app { getStudents(), getResult(key), getSpec(), isGrading() } */
export function initClassTotals(app) {
  const $ = (id) => document.getElementById(id);
  const btn = $('totalsBtn'); const text = $('totalsText'); const dlg = $('totalsDialog'); const note = $('totalsNote');
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const set = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* blocked */ } };
  let timer = null; let busy = false;

  async function post(body) {
    let res;
    try { res = await fetch(CONFIG.classTotalsUrl, { method: 'POST', body: JSON.stringify(body) }); }   // plain text: no preflight
    catch { throw new Error('could not reach the quiz script. Check the internet connection'); }
    try { return await res.json(); } catch { throw new Error('the quiz script did not answer properly. Deploy its new version, then try again'); }
  }

  const say = (msg, bad) => { text.textContent = msg; text.classList.toggle('totals-bad', !!bad); };

  async function save(spec, t, force) {
    if (busy) return;
    busy = true; btn.disabled = true;
    const body = JSON.stringify(t.items);
    try {
      say('Saving class totals…');
      const j = await post({ action: 'classTotals', key: get(KEY), assessment: spec.title, items: t.items, force });
      if (j.badKey) { set(KEY, null); say('Class totals not saved: click Save class totals to connect again.', true); return; }
      if (!j.ok) throw new Error(j.error === 'Unknown request.' ? 'the quiz script needs its new version deployed' : j.error);
      if (j.smaller) {
        say(`Class totals not saved: the Sheet already has ${j.had} students for this FRQ, and this file has ${j.now}. Click Save class totals to replace them.`, true);
        btn.dataset.replace = body;
        return;
      }
      delete btn.dataset.replace;
      set(SENT + spec.id, body);
      say(`Class totals saved ✓ ${t.done} students, no names`);
    } catch (err) {
      say(`Class totals not saved: ${err.message}.`, true);
    } finally { busy = false; btn.disabled = app.isGrading(); }
  }

  /** Runs after grading and hand grading. Saves when everyone is finished and something changed. */
  function check() {
    const spec = app.getSpec(); const on = !!(spec?.rubric && app.getStudents().length);
    btn.hidden = text.hidden = !on;
    if (!on || busy) return;
    btn.disabled = app.isGrading();
    if (app.isGrading()) { say(''); return; }
    const t = tally(app.getStudents(), app.getResult, spec);
    if (!get(KEY)) { say('Class totals: click Save class totals once to connect. After that they save by themselves.'); return; }
    if (t.waiting) { say(`Class totals will save by themselves when every point has a ✓ or ✗ (${t.waiting} student${t.waiting === 1 ? '' : 's'} left).`); return; }
    if (t.done < MIN) { say(`Class totals not saved: they need at least ${MIN} students.`); return; }
    const body = JSON.stringify(t.items);
    if (get(SENT + spec.id) === body) { say(`Class totals saved ✓ ${t.done} students, no names`); return; }
    if (btn.dataset.replace === body) return;                                       // waiting for you to decide
    save(spec, t, false);
  }

  btn.addEventListener('click', () => {
    if (!get(KEY)) { note.textContent = ''; dlg.showModal(); return; }
    const spec = app.getSpec(); const t = tally(app.getStudents(), app.getResult, spec);
    if (t.done < MIN) { say(`Class totals not saved: they need at least ${MIN} finished students.`, true); return; }
    if (t.waiting && !confirm(`${t.waiting} student${t.waiting === 1 ? " isn't" : "s aren't"} finished. Save totals for the ${t.done} who are?`)) return;
    const replace = btn.dataset.replace === JSON.stringify(t.items);
    if (replace && !confirm('Replace the totals already in the Sheet for this FRQ with this smaller group?')) return;
    save(spec, t, replace);
  });

  $('totalsClose').addEventListener('click', () => dlg.close());
  $('totalsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    note.textContent = 'Connecting…';
    try {
      const j = await post({ action: 'teacherTotalsKey', email: $('totalsEmail').value.trim(), code: $('totalsCode').value });
      if (!j.ok || !j.key) throw new Error(j.error === 'Unknown request.' ? 'the quiz script needs its new version deployed' : j.error || 'no answer');
      set(KEY, j.key);
      $('totalsCode').value = '';
      dlg.close();
      check();
    } catch (err) { note.textContent = `Not connected: ${err.message}`; }
  });

  return { refresh() { clearTimeout(timer); timer = setTimeout(check, 400); } };
}
