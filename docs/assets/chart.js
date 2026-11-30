// Minimal SVG line charts for the telemetry traces. No dependencies.

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function niceTicks(min, max, count = 4) {
  const span = max - min || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count + 0.5) || raw;
  const ticks = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

/**
 * @param {HTMLElement} el target
 * @param {object} o
 *   title, unit, xMax, yMin, yMax, xLabel
 *   series: [{x, y, color, width?, dash?, label?}]
 *   limits: [{y, label, color}]   horizontal reference lines
 *   events: [{x, label}]          vertical markers
 *   upTo: only draw points with x <= upTo (for the reveal)
 */
export function lineChart(el, o) {
  const W = o.width ?? 640, H = o.height ?? 190;
  const m = { l: 40, r: 14, t: 24, b: o.xLabel ? 30 : 20 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const X = (x) => m.l + (x / o.xMax) * iw;
  const Y = (y) => m.t + ih - ((Math.min(o.yMax, Math.max(o.yMin, y)) - o.yMin) / (o.yMax - o.yMin)) * ih;
  const parts = [];
  parts.push(`<text class="title" x="${m.l}" y="14">${esc(o.title)}${o.unit ? ` <tspan>(${esc(o.unit)})</tspan>` : ''}</text>`);
  for (const t of niceTicks(o.yMin, o.yMax)) {
    parts.push(`<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}"/>`);
    parts.push(`<text x="${m.l - 6}" y="${Y(t) + 4}" text-anchor="end">${t}</text>`);
  }
  for (const t of niceTicks(0, o.xMax, 6)) {
    parts.push(`<text x="${X(t)}" y="${H - (o.xLabel ? 16 : 4)}" text-anchor="middle">${t}</text>`);
  }
  if (o.xLabel) parts.push(`<text x="${m.l + iw / 2}" y="${H - 2}" text-anchor="middle">${esc(o.xLabel)}</text>`);
  parts.push(`<line class="axis" x1="${m.l}" x2="${W - m.r}" y1="${m.t + ih}" y2="${m.t + ih}"/>`);
  for (const ev of o.events || []) {
    parts.push(`<line class="event" x1="${X(ev.x)}" x2="${X(ev.x)}" y1="${m.t}" y2="${m.t + ih}"/>`);
    if (ev.label) parts.push(`<text x="${X(ev.x) + 4}" y="${m.t + 10 + (ev.dy ?? 0)}">${esc(ev.label)}</text>`);
  }
  for (const lim of o.limits || []) {
    if (lim.y < o.yMin || lim.y > o.yMax) continue;
    parts.push(`<line class="limit" stroke="${lim.color}" x1="${m.l}" x2="${W - m.r}" y1="${Y(lim.y)}" y2="${Y(lim.y)}"/>`);
    const atStart = lim.anchor === 'start';
    parts.push(`<text x="${atStart ? m.l + 4 : W - m.r - 2}" y="${Y(lim.y) - 4}" text-anchor="${atStart ? 'start' : 'end'}" style="fill:${lim.color}">${esc(lim.label)}</text>`);
  }
  for (const s of o.series) {
    let d = '';
    for (let i = 0; i < s.x.length; i++) {
      if (o.upTo != null && s.x[i] > o.upTo) break;
      d += `${i ? 'L' : 'M'}${X(s.x[i]).toFixed(1)} ${Y(s.y[i]).toFixed(1)}`;
    }
    if (d) {
      parts.push(`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width ?? 2}" stroke-linejoin="round" stroke-linecap="round"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/>`);
    }
  }
  const label = o.ariaLabel || o.title;
  el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${parts.join('')}</svg>`;
}
