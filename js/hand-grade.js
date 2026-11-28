/**
 * Hand grading for FRQs: one student at a time, their code on the left and every rubric point on
 * the right, each marked ✓ or ✗ with a reason the student will see. Built for in-class FRQ Writer
 * responses, where most code doesn't compile and the automatic checks can't run.
 *
 *   - A point you mark replaces the automatic result; "Auto" puts the automatic result back.
 *   - Reasons are saved per FRQ and per rubric point, so the same reason is one click next time.
 *   - Marks are kept in the student's result (result.hand), so the score, Copy for Canvas,
 *     correction sheets, the class summary, Canvas grades, Email students and Export CSV all
 *     use them, and they're saved in this browser with the rest of the results.
 *   - Regrade keeps the marks (js/app.js).
 */
import { score } from './grader.js';

const REASON_KEY = 'grader:reasons:';
const MAX_REASONS = 15;

/** Rubric point id from a check label like "A1 · Returns 0 for …". */
const idOf = (label) => String(label || '').split(' · ')[0].trim();

/** Each rubric point's automatic result { pass, detail }, from the grader's checks. */
function autoResults(r, spec) {
  const found = new Map();
  for (const run of r.runs || []) {
    if (run.hand) continue;
    for (const c of run.checks || []) found.set(idOf(c.label), { pass: c.pass, detail: c.detail || '' });
  }
  const why = !r.compile?.ok ? 'Code does not compile, so this point could not be tested. Check by hand.'
    : 'No automatic result for this point. Check by hand.';
  return Object.fromEntries(spec.rubric.flatMap((part) => part.points)
    .map((p) => [p.id, found.get(p.id) || { pass: null, detail: why }]));
}

/**
 * Puts the hand marks (r.hand) into the result and rescores it. Safe to call again:
 * the automatic results are kept in r.autoPoints the first time.
 */
export function applyMarks(r, spec) {
  if (!spec?.rubric || !r || !r.scores || !r.compile) return r;
  if (!r.autoPoints) r.autoPoints = autoResults(r, spec);
  const hand = r.hand || {};
  const checks = spec.rubric.flatMap((part) => part.points).map((p) => {
    const auto = r.autoPoints[p.id] || { pass: null, detail: '' };
    const m = hand[p.id];
    if (!m) return { label: p.label, pass: auto.pass, detail: auto.detail };
    return { label: p.label, pass: m.pass, detail: m.reason || (m.pass ? '' : 'Not earned.'), byTeacher: true };
  });
  // the grader's own run is kept for its output; the rubric points live in one run marked hand
  const runs = (r.runs || []).filter((x) => !x.hand).map((x) => (x.driver === undefined && x.label === 'Rubric checks' ? { ...x, checks: [] } : x));
  runs.push({ label: 'Rubric', hand: true, stdin: '', output: { stdout: '', stderr: '', status: 'hand', ms: 0 }, checks });
  r.runs = runs;
  r.scores = score(r, spec);
  return r;
}

/** True when some rubric point has no ✓ or ✗ yet (didn't compile, or the grader couldn't finish). */
export function needsHand(r, spec) {
  if (!spec?.rubric || !r?.scores || !r.compile) return false;
  const auto = r.autoPoints || autoResults(r, spec);
  return spec.rubric.flatMap((part) => part.points).some((p) => !r.hand?.[p.id] && auto[p.id]?.pass == null);
}

/** Every point has a ✓ or ✗ (automatic or yours). */
function finished(r, spec) { return r?.scores && !needsHand(r, spec); }

// ---------------------------------------------------------------------
// Saved reasons
// ---------------------------------------------------------------------

function readReasons(specId) {
  try { return JSON.parse(localStorage.getItem(REASON_KEY + specId)) || {}; } catch { return {}; }
}
function saveReason(specId, pointId, reason) {
  const text = String(reason || '').trim();
  if (!text) return;
  const all = readReasons(specId);
  all[pointId] = [text, ...(all[pointId] || []).filter((x) => x !== text)].slice(0, MAX_REASONS);
  try { localStorage.setItem(REASON_KEY + specId, JSON.stringify(all)); } catch { /* storage full */ }
}
function forgetReason(specId, pointId, reason) {
  const all = readReasons(specId);
  all[pointId] = (all[pointId] || []).filter((x) => x !== reason);
  try { localStorage.setItem(REASON_KEY + specId, JSON.stringify(all)); } catch { /* storage full */ }
}

// ---------------------------------------------------------------------
// The hand-grading window
// ---------------------------------------------------------------------

/**
 * @param ctx { getStudents, getResult, setResult(key, r), getSpec, outSpec, onChange(student), escapeHtml }
 * @returns { open(key?) }
 */
export function initHandGrade(ctx) {
  const esc = ctx.escapeHtml;
  const dlg = document.getElementById('handDialog');
  const $ = (id) => document.getElementById(id);
  const els = {
    title: $('handTitle'), pick: $('handPick'), prev: $('handPrev'), next: $('handNext'), only: $('handOnly'),
    close: $('handClose'), code: $('handCode'), compile: $('handCompile'), rubric: $('handRubric'), score: $('handScore'),
    count: $('handCount'),
  };
  let current = null;

  const spec = () => ctx.getSpec();
  const list = () => ctx.getStudents().filter((st) => ctx.getResult(st.key)?.scores && ctx.getResult(st.key)?.compile);
  const shown = () => (els.only.checked ? list().filter((st) => st.key === current || needsHand(ctx.getResult(st.key), spec())) : list());

  function fillPick() {
    const sts = shown();
    els.pick.innerHTML = sts.map((st) => {
      const r = ctx.getResult(st.key);
      const mark = finished(r, spec()) ? '✓' : '•';
      return `<option value="${esc(st.key)}">${mark} ${esc(st.name)} — ${r.scores.points}/${r.scores.maxPoints}</option>`;
    }).join('');
    els.pick.value = current;
    const left = list().filter((st) => needsHand(ctx.getResult(st.key), spec())).length;
    els.count.textContent = left ? `${left} student${left === 1 ? ' still needs' : 's still need'} hand grading` : 'Every student has a ✓ or ✗ on every point';
  }

  function show(key) {
    const sts = shown();
    if (!sts.length) { els.rubric.innerHTML = '<p class="muted">Nobody left to hand grade. Untick the box to see everyone.</p>'; els.code.innerHTML = ''; return; }
    current = sts.some((s) => s.key === key) ? key : sts[0].key;
    const st = ctx.getStudents().find((s) => s.key === current);
    const r = ctx.getResult(current);
    els.title.textContent = `Hand grade — ${st.name}`;
    // code with line numbers
    const file = st.files.find((f) => f.ext === 'java' && f.text != null && (f.cleanName || f.name) === `${spec().mainClass}.java`)
      || st.files.find((f) => f.ext === 'java' && f.text != null);
    const lines = String(file?.text || '(no .java file)').replace(/\r\n/g, '\n').split('\n');
    const errLines = new Set();
    for (const m of String(r.compile?.messages || '').matchAll(/(?:^|\n)[^\n]*?\.java:(\d+):/g)) errLines.add(Number(m[1]));
    const af = r.autoFix;
    const fixedLines = new Map((af?.fixes || []).map((f) => [f.line, f]));
    els.code.innerHTML = lines.map((l, i) => {
      const f = fixedLines.get(i + 1);
      const cls = f ? (af.ok ? ' fixed' : ' err') : errLines.has(i + 1) ? ' err' : '';
      return `<div class="hl${cls}"${f ? ` title="${esc(`${af.ok ? 'Auto-fixed' : 'Auto-fix tried'}: ${f.why}\nfixed: ${f.after.trim()}`)}"` : ''}><span class="ln">${i + 1}</span>${esc(l) || ' '}</div>`;
    }).join('');
    const fixList = (list) => `<table class="af-list">${list.map((f) => `<tr><td class="ln">${f.line}</td><td><div class="af-why">${f.where ? `${esc(f.where)} · ` : ''}${esc(f.why)}</div>`
      + `<code class="af-old">${esc(f.before.trim())}</code><code class="af-new">${esc(f.after.trim())}</code></td></tr>`).join('')}</table>`;
    if (af?.ok) {
      els.compile.innerHTML = `<details open><summary><b class="ok">Compiles after auto-fix</b> — ${af.fixes.length} small slip${af.fixes.length === 1 ? '' : 's'} fixed (marked in the code); the automatic results below are from the fixed code</summary>${fixList(af.fixes)}</details>`;
    } else if (r.compile?.ok) {
      els.compile.innerHTML = `<span class="ok">Compiles</span>${r.newerJava?.compiled ? ' (as Java 17)' : ''}`;
    } else {
      els.compile.innerHTML = `<details><summary><b>Does not compile</b> (${r.compile.errors} error${r.compile.errors === 1 ? '' : 's'}) — lines with errors are marked`
        + `${af?.fixes?.length ? `; auto-fix tried ${af.fixes.length} fix${af.fixes.length === 1 ? '' : 'es'}, but it still doesn't compile` : ''}</summary>`
        + `${af?.fixes?.length ? fixList(af.fixes) : ''}<pre class="out">${esc(r.compile.messages)}</pre></details>`;
    }
    renderRubric();
    fillPick();
    const i = sts.findIndex((s) => s.key === current);
    els.prev.disabled = i <= 0;
    els.next.disabled = i >= sts.length - 1;
  }

  function renderRubric() {
    const r = ctx.getResult(current);
    const sp = spec();
    const auto = r.autoPoints || {};
    const reasons = readReasons(sp.id);
    const mark = (pass) => (pass === true ? '✓' : pass === false ? '✗' : '?');
    els.score.innerHTML = `<b>${r.scores.points}</b> / ${r.scores.maxPoints}`
      + `${r.scores.headerDeduction ? ` <span class="muted small">(header −${r.scores.headerDeduction})</span>` : ''}`;
    els.rubric.innerHTML = sp.rubric.map((part) => `<h4>${esc(part.name)}</h4>${part.points.map((p) => {
      const m = r.hand?.[p.id];
      const a = auto[p.id] || { pass: null, detail: '' };
      const eff = m ? m.pass : a.pass;
      const saved = reasons[p.id] || [];
      return `<div class="hp ${eff === true ? 'pass' : eff === false ? 'fail' : 'skip'}" data-id="${esc(p.id)}">
        <div class="hp-head"><span class="hp-id">${esc(p.id)}</span><span class="hp-crit">${esc(p.criterion)}</span></div>
        <div class="hp-auto muted small">Auto${r.autoFix?.ok ? ' (after auto-fix)' : ''}: ${mark(a.pass)}${a.detail ? ` — ${esc(a.detail)}` : ''}</div>
        <div class="hp-btns">
          <button type="button" class="btn btn-small hp-yes${m?.pass === true ? ' on' : ''}" data-mark="yes" title="Earned (keyboard: Y)">✓ Earned</button>
          <button type="button" class="btn btn-small hp-no${m?.pass === false ? ' on' : ''}" data-mark="no" title="Not earned (keyboard: N)">✗ Not earned</button>
          <button type="button" class="btn btn-small btn-quiet" data-mark="auto" ${m ? '' : 'disabled'} title="Use the automatic result again">Auto</button>
        </div>
        <input class="hp-reason" type="text" list="hr-${esc(p.id)}" placeholder="Reason the student sees (picking one marks ✗)" value="${esc(m?.reason || '')}">
        <datalist id="hr-${esc(p.id)}">${saved.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
        ${saved.length ? `<div class="hp-chips">${saved.slice(0, 6).map((x) => `<span class="hp-chip"><button type="button" data-reason="${esc(x)}">${esc(x)}</button><button type="button" class="hp-x" data-forget="${esc(x)}" aria-label="Forget this reason" title="Forget this reason">×</button></span>`).join('')}</div>` : ''}
      </div>`;
    }).join('')}`).join('');
  }

  function setMark(id, value, reason) {
    const r = ctx.getResult(current);
    r.hand = { ...(r.hand || {}) };
    if (value === 'auto') delete r.hand[id];
    else r.hand[id] = { pass: value === 'yes', reason: reason ?? r.hand[id]?.reason ?? '' };
    if (value === 'no' && r.hand[id].reason) saveReason(spec().id, id, r.hand[id].reason);
    applyMarks(r, spec());
    ctx.setResult(current, r);
    renderRubric();
    fillPick();
  }

  els.rubric.addEventListener('click', (e) => {
    const box = e.target.closest('.hp');
    if (!box) return;
    const id = box.dataset.id;
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.mark) {
      const reason = box.querySelector('.hp-reason').value.trim();
      setMark(id, b.dataset.mark, b.dataset.mark === 'auto' ? undefined : reason);
    } else if (b.dataset.forget !== undefined) {
      forgetReason(spec().id, id, b.dataset.forget);
      renderRubric();
    } else if (b.dataset.reason !== undefined) {
      setMark(id, 'no', b.dataset.reason);
    }
  });
  // a typed or picked reason marks the point ✗ (a ✓ keeps its note)
  els.rubric.addEventListener('change', (e) => {
    if (!e.target.classList.contains('hp-reason')) return;
    const id = e.target.closest('.hp').dataset.id;
    const reason = e.target.value.trim();
    const m = ctx.getResult(current).hand?.[id];
    if (m?.pass === true) setMark(id, 'yes', reason);
    else if (reason || m) setMark(id, 'no', reason);
  });

  const step = (d) => {
    const sts = shown();
    const i = sts.findIndex((s) => s.key === current);
    const next = sts[i + d];
    if (next) show(next.key);
  };
  els.prev.addEventListener('click', () => step(-1));
  els.next.addEventListener('click', () => step(1));
  els.pick.addEventListener('change', () => show(els.pick.value));
  els.only.addEventListener('change', () => show(current));
  els.close.addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => ctx.onChange?.());
  dlg.addEventListener('keydown', (e) => {
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    else if (/^[yn]$/i.test(e.key)) {
      // Y / N marks the first point that has no ✓ or ✗ yet
      const r = ctx.getResult(current);
      const open = spec().rubric.flatMap((p) => p.points).find((p) => !r.hand?.[p.id] && (r.autoPoints?.[p.id]?.pass ?? null) === null);
      if (open) { e.preventDefault(); setMark(open.id, e.key.toLowerCase() === 'y' ? 'yes' : 'no'); }
    }
  });

  return {
    open(key) {
      if (!spec()?.rubric) return;
      for (const st of list()) applyMarks(ctx.getResult(st.key), spec());   // make sure autoPoints exist
      if (key) els.only.checked = false;
      current = key || null;
      if (!current) current = (list().find((st) => needsHand(ctx.getResult(st.key), spec())) || list()[0])?.key;
      dlg.showModal();
      show(current);
    },
  };
}
