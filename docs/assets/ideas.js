// Loads the editable site content from docs/content/site.json.
// With ?preview=draft in the URL, a draft saved by edit.html in this browser is shown instead,
// so changes can be checked on the real pages before they are committed.

export const DRAFT_KEY = 'cardianova-draft';
export const SCORE_KEYS = ['impact', 'feasibility', 'novelty', 'evidence', 'business'];
export const SCORE_LABELS = { impact: 'Impact', feasibility: 'Feasibility', novelty: 'Novelty', evidence: 'Evidence', business: 'Business' };

const wantsDraft = typeof location !== 'undefined' && new URLSearchParams(location.search).get('preview') === 'draft';

async function load() {
  if (wantsDraft) {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) return { data: JSON.parse(raw), draft: true };
    } catch { /* storage unavailable: fall back to the published content */ }
  }
  const res = await fetch(new URL('../content/site.json', import.meta.url), { cache: 'no-cache' });
  return { data: await res.json(), draft: false };
}

const { data, draft } = await load();

export const CONTENT = data;
export const IS_DRAFT = draft;
export const DOMAINS = data.domains;
export const REFERENCES = data.references;

export function normalisedWeights(w) {
  const total = SCORE_KEYS.reduce((s, k) => s + (+w[k] || 0), 0) || 1;
  return Object.fromEntries(SCORE_KEYS.map((k) => [k, (+w[k] || 0) / total]));
}
export const WEIGHTS = normalisedWeights(data.weights);

export function weightedScore(scores, weights = WEIGHTS) {
  return Math.round(100 * SCORE_KEYS.reduce((s, k) => s + (+scores[k] || 0) * weights[k], 0)) / 100;
}

export function ideasFrom(content) {
  const w = normalisedWeights(content.weights);
  return content.ideas.map((i) => ({
    ...i,
    scoreObj: i.scores,
    scores: SCORE_KEYS.map((k) => +i.scores[k] || 0),
    weighted: weightedScore(i.scores, w),
  }));
}
export const IDEAS = ideasFrom(data);

const get = (obj, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);

// Fill every [data-content="path"] element with that text, and mark the page when it shows a draft.
export function applyContent(root = document) {
  for (const el of root.querySelectorAll('[data-content]')) {
    const v = get(data, el.dataset.content);
    if (typeof v === 'string') el.textContent = v;
  }
  if (!IS_DRAFT) return;
  const bar = document.createElement('div');
  bar.className = 'draft-bar';
  bar.innerHTML = 'You are previewing an unpublished draft from the editor. <a href="edit.html">Back to the editor</a> · <a href="?">Show the published site</a>';
  document.body.prepend(bar);
  for (const a of document.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href');
    if (/^(\.\/|[\w-]+\.html)(#.*)?$/.test(href) && !href.startsWith('edit.html')) {
      const [path, hash] = href.split('#');
      a.setAttribute('href', `${path}?preview=draft${hash ? '#' + hash : ''}`);
    }
  }
}
