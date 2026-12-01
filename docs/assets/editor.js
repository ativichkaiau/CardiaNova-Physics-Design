// Content editor for docs/content/site.json.
// Everything stays in this browser (localStorage) until the downloaded file is committed to GitHub.
import { CONTENT, DRAFT_KEY, SCORE_KEYS, SCORE_LABELS, ideasFrom, normalisedWeights } from './ideas.js';
import { physicsBlock } from './physics.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const HORIZON = { Near: 'Near-term', Medium: 'Medium-term', Long: 'Long-term' };
const published = CONTENT;
const clone = (o) => JSON.parse(JSON.stringify(o));
const serialise = (o) => `${JSON.stringify(o, null, 2)}\n`;

// ------------------------------------------------------------------ draft storage
let draft, restored = false, storageOk = true;
try {
  const raw = localStorage.getItem(DRAFT_KEY);
  if (raw) { draft = JSON.parse(raw); restored = true; }
} catch { storageOk = false; }
if (!draft || !Array.isArray(draft.ideas)) { draft = clone(published); restored = false; }
// A draft saved before a site update lacks the newer fields: fill them in from the published file.
for (const k of ['evidenceGrades', 'physicsTags']) if (published[k] && !draft[k]) draft[k] = clone(published[k]);
if (draft.references.length < published.references.length
  && draft.references.every((r, i) => r === published.references[i])) {
  draft.references.push(...published.references.slice(draft.references.length));
}
for (const idea of draft.ideas) {
  const pub = published.ideas.find((i) => i.n === idea.n);
  if (!pub) continue;
  for (const k of ['evidence', 'physics']) if (pub[k] && !idea[k]) idea[k] = clone(pub[k]);
}

let savedAt = null;
function save() {
  try { localStorage.setItem(DRAFT_KEY, serialise(draft)); savedAt = new Date(); storageOk = true; } catch { storageOk = false; }
}

const get = (obj, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
function set(obj, path, v) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, k) => (o[k] ??= {}), obj)[last] = v;
}

// Count leaf values that differ from the published file.
function countChanges(a, b) {
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return a === b ? 0 : 1;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  let n = 0;
  for (const k of keys) n += countChanges(a[k], b[k]);
  return n;
}

// ------------------------------------------------------------------ simple fields (page text)
for (const el of document.querySelectorAll('[data-path]')) {
  el.addEventListener('input', () => { set(draft, el.dataset.path, el.value); changed(); });
}

// ------------------------------------------------------------------ facts
function renderFacts() {
  $('facts').innerHTML = draft.facts.map((f, i) => `
    <div class="fact-edit">
      <div class="field-row">
        <label class="field">Number<input type="text" data-fact="${i}.value" value="${esc(f.value)}"></label>
        <label class="field grow">Unit<input type="text" data-fact="${i}.unit" value="${esc(f.unit)}"></label>
      </div>
      <label class="field">What it means<textarea rows="3" data-fact="${i}.text">${esc(f.text)}</textarea></label>
    </div>`).join('');
}
$('facts').addEventListener('input', (e) => {
  const p = e.target.dataset.fact;
  if (p) { set(draft.facts, p, e.target.value); changed(); }
});

// ------------------------------------------------------------------ weights
function renderWeights() {
  $('weights').innerHTML = SCORE_KEYS.map((k) => `
    <div class="slider"><label for="w-${k}">${SCORE_LABELS[k]} <output id="w-${k}-out"></output></label>
      <input type="range" id="w-${k}" data-weight="${k}" min="0" max="0.5" step="0.05" value="${+draft.weights[k] || 0}"></div>`).join('');
  weightOutputs();
}
function weightOutputs() {
  const n = normalisedWeights(draft.weights);
  for (const k of SCORE_KEYS) $(`w-${k}-out`).textContent = `${Math.round(100 * n[k])}%`;
}
$('weights').addEventListener('input', (e) => {
  const k = e.target.dataset.weight;
  if (k) { draft.weights[k] = Math.round(100 * +e.target.value) / 100; weightOutputs(); changed(); }
});

// ------------------------------------------------------------------ ideas
let cur = 0;
$('idea-domain').innerHTML = Object.entries(draft.domains).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
$('idea-scores').innerHTML = SCORE_KEYS.map((k) => `
  <label class="score-field">${SCORE_LABELS[k]}
    <input type="number" min="1" max="5" step="1" data-ipath="scores.${k}"></label>`).join('');

function renderPicker() {
  $('idea-pick').innerHTML = draft.ideas.map((i, k) => `<option value="${k}">Idea ${i.n}: ${esc(i.title || '(no title)')}</option>`).join('');
  $('idea-pick').value = String(cur);
}
// ---- physics fields: plain-text forms of idea.physics
const TAGS = ['model', 'placeholder', 'assumed', 'literature'];
const eqsToText = (eqs) => (eqs || []).map((e) => `${e.tex}\n${e.plain || ''}`.trimEnd()).join('\n\n');
const textToEqs = (t) => t.split(/\n\s*\n/).map((b) => b.split('\n')).filter((l) => l[0].trim())
  .map(([tex, ...rest]) => ({ tex: tex.trim(), plain: rest.join(' ').trim() }));
const paramsToText = (ps) => (ps || []).map((p) => `${p.sym} = ${p.value}${p.tag ? ` [${p.tag}${p.ref ? ` ${p.ref}` : ''}]` : ''}`).join('\n');
const textToParams = (t) => t.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
  const m = l.match(/^(.+?)\s*=\s*(.+?)\s*(?:\[(\w+)(?:\s+(\d+))?\])?$/);
  if (!m) return { sym: l, value: '', tag: 'assumed' };
  const p = { sym: m[1], value: m[2], tag: TAGS.includes(m[3]) ? m[3] : 'assumed' };
  if (m[4]) p.ref = Number(m[4]);
  return p;
});
function fillPhysics() {
  const ph = draft.ideas[cur].physics || {};
  $('ph-eqs').value = eqsToText(ph.equations);
  $('ph-worked').value = ph.worked || '';
  $('ph-params').value = paramsToText(ph.params);
}
for (const [id, apply] of [
  ['ph-eqs', (ph, v) => { ph.equations = textToEqs(v); }],
  ['ph-worked', (ph, v) => { ph.worked = v; }],
  ['ph-params', (ph, v) => { ph.params = textToParams(v); }],
]) {
  $(id).addEventListener('input', () => {
    const idea = draft.ideas[cur];
    idea.physics ||= { equations: [], worked: '', params: [], refs: [] };
    apply(idea.physics, $(id).value);
    renderIdeaPreview();
    changed();
  });
}

function fillIdea() {
  const idea = draft.ideas[cur];
  for (const el of document.querySelectorAll('[data-ipath]')) {
    const p = el.dataset.ipath;
    const v = get(idea, p);
    el.value = p === 'refs' ? (v || []).join(', ') : (v ?? '');
  }
  fillPhysics();
  renderIdeaPreview();
}
$('idea-pick').addEventListener('change', () => { cur = +$('idea-pick').value; fillIdea(); });
for (const el of document.querySelectorAll('[data-ipath]')) {
  el.addEventListener('input', () => {
    const p = el.dataset.ipath;
    let v = el.value;
    if (p === 'refs') v = v.split(/[^0-9]+/).filter(Boolean).map(Number);
    else if (p.startsWith('scores.') || p === 'evidence.grade') v = v === '' ? 0 : Number(v);
    set(draft.ideas[cur], p, v);
    // The evidence score follows the evidence grade
    if (p === 'evidence.grade') {
      draft.ideas[cur].scores.evidence = v;
      const box = document.querySelector('[data-ipath="scores.evidence"]');
      if (box) box.value = v;
    }
    if (p === 'title') $('idea-pick').options[cur].textContent = `Idea ${draft.ideas[cur].n}: ${v || '(no title)'}`;
    renderIdeaPreview();
    changed();
  });
}

function renderIdeaPreview() {
  const all = ideasFrom(draft);
  const i = all[cur];
  const top5 = new Set([...all].sort((a, b) => b.weighted - a.weighted).slice(0, 5).map((x) => x.n));
  $('idea-preview').innerHTML = `
    <details class="idea${top5.has(i.n) ? ' top5' : ''}" open>
      <summary>
        <span class="n">${i.n}</span>
        <span><h3>${esc(i.title)}</h3><span class="meta">${esc(draft.domains[i.domain])} · ${HORIZON[i.horizon] || esc(i.horizon)}${top5.has(i.n) ? ' · in the top five' : ''}</span></span>
        <span class="bars" aria-hidden="true">${i.scores.map((s) => `<span class="${s >= 4 ? 'hi' : ''}" style="height:${Math.max(0, Math.min(5, s)) * 20}%"></span>`).join('')}</span>
        <span class="total">${i.weighted.toFixed(2)}</span>
      </summary>
      <div class="idea-body">
        <h4>Clinical problem</h4><p>${esc(i.problem)}</p>
        <h4>How it works</h4><p>${esc(i.how)}</p>
        <h4>What to build and test</h4><p>${esc(i.build)}</p>
        ${i.evidence ? `<div class="evidence" data-grade="${i.evidence.grade}">
          <h4>Evidence <span class="ev-badge">${i.evidence.grade}/5 · ${esc((draft.evidenceGrades || {})[i.evidence.grade] || '')}</span></h4>
          <p>${esc(i.evidence.summary || '')}</p>
          ${i.evidence.gap ? `<p class="ev-gap"><b>Still missing:</b> ${esc(i.evidence.gap)}</p>` : ''}
        </div>` : ''}
        ${physicsBlock(i.physics, { tags: draft.physicsTags || {} })}
        <div class="scoreline">${i.scores.map((s, k) => `<span>${SCORE_LABELS[SCORE_KEYS[k]]} <b>${s}</b>/5</span>`).join('')}<span>Sources ${(i.refs || []).map((r) => `[${r}]`).join(' ')}</span></div>
      </div>
    </details>`;
}

// ------------------------------------------------------------------ references
function renderRefs() {
  $('refs').innerHTML = draft.references.map((r, k) => `
    <li><label class="sr-only" for="ref-${k}">Reference ${k + 1}</label><textarea id="ref-${k}" rows="2" data-ref="${k}">${esc(r)}</textarea></li>`).join('');
  refButtons();
}
function citedBy(n) { return draft.ideas.filter((i) => (i.refs || []).includes(n)).map((i) => i.n); }
function refButtons() {
  const n = draft.references.length;
  const users = citedBy(n);
  $('ref-remove').disabled = n === 0 || users.length > 0;
  $('ref-remove').title = users.length ? `Reference ${n} is cited by idea ${users.join(', ')}` : '';
}
$('refs').addEventListener('input', (e) => {
  const k = e.target.dataset.ref;
  if (k != null) { draft.references[+k] = e.target.value; changed(); }
});
$('ref-add').addEventListener('click', () => {
  draft.references.push('');
  renderRefs();
  changed();
  $(`ref-${draft.references.length - 1}`).focus();
});
$('ref-remove').addEventListener('click', () => {
  if (citedBy(draft.references.length).length) return;
  draft.references.pop();
  renderRefs();
  changed();
});

// ------------------------------------------------------------------ checks, top five, status
function checks() {
  const out = [];
  const nRefs = draft.references.length;
  if (!draft.hero.title.trim()) out.push('The home page headline is empty.');
  draft.facts.forEach((f, k) => { if (!String(f.value).trim()) out.push(`Key fact ${k + 1} has no number.`); });
  if (SCORE_KEYS.every((k) => !(+draft.weights[k] > 0))) out.push('All scoring weights are zero.');
  for (const i of draft.ideas) {
    if (!i.title.trim()) out.push(`Idea ${i.n} has no title.`);
    const bad = SCORE_KEYS.filter((k) => !Number.isInteger(i.scores[k]) || i.scores[k] < 1 || i.scores[k] > 5);
    if (bad.length) out.push(`Idea ${i.n}: ${bad.map((k) => SCORE_LABELS[k].toLowerCase()).join(', ')} must be a whole number from 1 to 5.`);
    const missing = (i.refs || []).filter((r) => r < 1 || r > nRefs);
    if (missing.length) out.push(`Idea ${i.n} cites ${missing.map((r) => `[${r}]`).join(', ')}, which ${missing.length > 1 ? 'do' : 'does'} not exist.`);
    if (!(i.refs || []).length) out.push(`Idea ${i.n} cites no sources.`);
    if (i.evidence) {
      const cited = [...String(i.evidence.summary || '').matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)].flatMap((m) => m[1].split(/\s*,\s*/).map(Number));
      const bad = cited.filter((r) => r < 1 || r > nRefs);
      if (bad.length) out.push(`Idea ${i.n}'s evidence cites ${bad.map((r) => `[${r}]`).join(', ')}, which ${bad.length > 1 ? 'do' : 'does'} not exist.`);
      if (i.evidence.grade !== i.scores.evidence) out.push(`Idea ${i.n}: the evidence score (${i.scores.evidence}) does not match its evidence grade (${i.evidence.grade}).`);
    }
  }
  for (const i of draft.ideas) {
    const ph = i.physics;
    if (!ph) continue;
    (ph.equations || []).forEach((e, k) => {
      try { globalThis.katex?.renderToString(e.tex, { throwOnError: true, strict: 'ignore' }); } catch (err) {
        out.push(`Idea ${i.n}, equation ${k + 1}: ${err.message.replace(/^KaTeX parse error: /, '')}`);
      }
    });
    for (const m of String(ph.worked || '').matchAll(/\$([^$]+)\$/g)) {
      try { globalThis.katex?.renderToString(m[1], { throwOnError: true, strict: 'ignore' }); } catch (err) {
        out.push(`Idea ${i.n}, worked example: ${err.message.replace(/^KaTeX parse error: /, '')}`);
      }
    }
    if ((String(ph.worked || '').match(/\$/g) || []).length % 2) out.push(`Idea ${i.n}: the worked example has an unmatched $.`);
    const cited = [...String(ph.worked || '').matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)].flatMap((m) => m[1].split(/\s*,\s*/).map(Number));
    const bad = cited.filter((r) => r < 1 || r > nRefs);
    if (bad.length) out.push(`Idea ${i.n}'s physics cites ${bad.map((r) => `[${r}]`).join(', ')}, which ${bad.length > 1 ? 'do' : 'does'} not exist.`);
  }
  draft.references.forEach((r, k) => { if (!r.trim()) out.push(`Reference ${k + 1} is empty.`); });
  return out;
}

function renderTower() {
  const top = ideasFrom(draft).sort((a, b) => b.weighted - a.weighted || a.n - b.n).slice(0, 5);
  const pubTop = ideasFrom(published).sort((a, b) => b.weighted - a.weighted || a.n - b.n).slice(0, 5).map((i) => i.n);
  $('tower').innerHTML = top.map((i, k) => {
    const was = pubTop.indexOf(i.n);
    const move = was < 0 ? '<span class="mv up">new</span>' : was > k ? `<span class="mv up">up ${was - k}</span>` : was < k ? `<span class="mv down">down ${k - was}</span>` : '';
    return `<li><span class="pos">P${k + 1}</span><span class="who">Idea ${i.n}: ${esc(i.title)}</span><span class="score">${i.weighted.toFixed(2)}${move}</span></li>`;
  }).join('');
}

function status() {
  const n = countChanges(draft, published);
  const time = savedAt ? savedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;
  let s;
  if (!storageOk) s = 'This browser is blocking storage, so the draft will be lost when you close the tab. Download it before you leave.';
  else if (n === 0) s = 'No changes. The draft matches the published site.';
  else s = `${n} ${n === 1 ? 'change' : 'changes'} from the published site${time ? `, saved in this browser at ${time}` : restored ? ', restored from this browser' : ''}.`;
  $('draft-status').textContent = s;
  $('reset').disabled = n === 0;
  const c = checks();
  $('checks').innerHTML = c.length
    ? c.slice(0, 8).map((x) => `<li>${esc(x)}</li>`).join('') + (c.length > 8 ? `<li>And ${c.length - 8} more.</li>` : '')
    : '<li class="ok">Everything checks out.</li>';
}

function changed() {
  save();
  renderTower();
  refButtons();
  status();
}

// ------------------------------------------------------------------ actions
$('download').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([serialise(draft)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'site.json' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  flash($('download'), 'Downloaded');
});
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(serialise(draft)); flash($('copy'), 'Copied'); } catch { flash($('copy'), 'Copy blocked: use Download'); }
});
$('load').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.ideas) || !Array.isArray(data.references) || !data.hero) throw new Error('shape');
    draft = data;
    cur = 0;
    renderAll();
    changed();
    $('draft-status').textContent = `Loaded ${file.name}. ` + $('draft-status').textContent;
  } catch {
    $('draft-status').textContent = `${file.name} is not a CardiaNova site.json. Nothing was changed.`;
  }
});
let resetArmed = 0;
$('reset').addEventListener('click', () => {
  const b = $('reset');
  if (!resetArmed) {
    b.textContent = `Discard ${countChanges(draft, published)} changes?`;
    b.classList.add('danger');
    resetArmed = setTimeout(() => { resetArmed = 0; b.textContent = 'Reset to published'; b.classList.remove('danger'); }, 4000);
    return;
  }
  clearTimeout(resetArmed); resetArmed = 0;
  b.textContent = 'Reset to published'; b.classList.remove('danger');
  draft = clone(published);
  try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
  savedAt = null; restored = false;
  renderAll();
  renderTower(); refButtons(); status();
});
function flash(btn, text) {
  const old = btn.dataset.label || btn.textContent;
  btn.dataset.label = old;
  btn.textContent = text;
  setTimeout(() => { btn.textContent = old; }, 1600);
}

// ------------------------------------------------------------------ start
function renderAll() {
  for (const el of document.querySelectorAll('[data-path]')) el.value = get(draft, el.dataset.path) ?? '';
  renderFacts();
  renderWeights();
  renderPicker();
  fillIdea();
  renderRefs();
}
renderAll();
renderTower();
status();
