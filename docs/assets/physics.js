// Renders an idea's physics block: equations (KaTeX), a plain-English line under each,
// a worked example with inline $...$ maths and [n] citations, and tagged parameters.
// KaTeX is loaded as a classic script (assets/katex/katex.min.js) and read from window.katex.

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function tex(src, display = false) {
  const k = globalThis.katex;
  if (!k) return `<code>${esc(src)}</code>`;
  try {
    return k.renderToString(String(src), { displayMode: display, throwOnError: true, output: 'htmlAndMathml', strict: 'ignore' });
  } catch (e) {
    return `<code class="tex-error" title="${esc(e.message)}">${esc(src)}</code>`;
  }
}

// Plain text with $inline maths$ and [n] citations. Citations become links when refHref is given.
export function rich(text, refHref) {
  const parts = String(text ?? '').split(/(\$[^$]+\$)/g);
  return parts.map((p) => {
    if (p.length > 2 && p.startsWith('$') && p.endsWith('$')) return tex(p.slice(1, -1));
    let h = esc(p);
    if (refHref) {
      h = h.replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g, (m, inner) =>
        '[' + inner.split(/\s*,\s*/).map((r) => `<a href="${refHref(r)}">${r}</a>`).join(', ') + ']');
    }
    return h;
  }).join('');
}

// "r_2" -> r<sub>2</sub>, "k_anchor/k_skin" -> k<sub>anchor</sub>/k<sub>skin</sub>
const sym = (s) => esc(s).replace(/_([A-Za-z0-9*.]+)/g, '<sub>$1</sub>');

export const TAG_LABEL = { model: 'model', placeholder: 'placeholder', assumed: 'assumed', literature: 'published' };

export function physicsBlock(ph, { refHref, tags = {} } = {}) {
  if (!ph || !(ph.equations || []).length) return '';
  const eqs = ph.equations.map((e) => `
      <div class="eq">
        <div class="eq-tex">${tex(e.tex, true)}</div>
        ${e.plain ? `<p class="eq-plain">${rich(e.plain, refHref)}</p>` : ''}
      </div>`).join('');
  const params = (ph.params || []).map((p) => {
    const flag = p.tag === 'placeholder' || p.tag === 'assumed';
    const ref = p.ref && refHref ? ` <a href="${refHref(p.ref)}">[${p.ref}]</a>` : '';
    return `<li class="param${flag ? ' flag' : ''}" title="${esc(tags[p.tag] || '')}">
        <span class="p-sym">${sym(p.sym)}</span> = ${esc(p.value)}${ref}
        <span class="p-tag tag-${esc(p.tag)}">${esc(TAG_LABEL[p.tag] || p.tag)}</span></li>`;
  }).join('');
  return `
    <div class="physics">
      <h4>Physics</h4>
      ${eqs}
      ${ph.worked ? `<p class="worked"><b>Worked example.</b> ${rich(ph.worked, refHref)}</p>` : ''}
      ${params ? `<ul class="params" aria-label="Parameters used">${params}</ul>` : ''}
    </div>`;
}
