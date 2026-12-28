// Gráficos en SVG, sin librerías. Cada función recibe datos ya calculados y devuelve HTML.
// Todo monto llega como { c: colones, u: dólares }; la altura siempre usa colones.
import { esc, colones, dollars } from './format.js';

const W = 340, H = 190, LEFT = 44, RIGHT = 8, TOP = 14, BOTTOM = 22;
const innerW = W - LEFT - RIGHT, innerH = H - TOP - BOTTOM;
const n1 = n => +n.toFixed(1);
const money = m => `${colones(m.c)} (${dollars(m.u)})`;

export const compact = n => {
  const short = (v, unit) => `${String(+v.toFixed(1)).replace('.', ',')} ${unit}`;
  return n >= 1e6 ? short(n / 1e6, 'M') : n >= 1000 ? short(n / 1000, 'mil') : String(Math.round(n));
};

// Marcas redondas para el eje: 0, paso, 2·paso... hasta cubrir el máximo.
export function ticks(max) {
  if (!(max > 0)) return [0, 1];
  const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find(k => k * mag >= raw) * mag;
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => i * step);
}

function frame(max) {
  const marks = ticks(max), top = marks.at(-1), y = v => TOP + innerH * (1 - v / top);
  const grid = marks.map(t => `<line class="grid-line" x1="${LEFT}" x2="${W - RIGHT}" y1="${n1(y(t))}" y2="${n1(y(t))}"/><text class="axis" x="${LEFT - 6}" y="${n1(y(t) + 4)}" text-anchor="end">${compact(t)}</text>`).join('');
  return { y, grid };
}

// Columna con las puntas de arriba redondeadas y la base recta.
function column(x, w, y0, y1, cls, rounded = true) {
  const h = y0 - y1, r = rounded ? Math.min(4, w / 2, h) : 0;
  return h > 0 ? `<path class="${cls}" d="M${n1(x)} ${n1(y0)}V${n1(y1 + r)}q0 ${-r} ${r} ${-r}h${n1(w - 2 * r)}q${r} 0 ${r} ${r}V${n1(y0)}z"/>` : '';
}

const hit = (x, w, tip, inner) => `<g class="hit" data-tip="${esc(tip)}" tabindex="0" role="img" aria-label="${esc(tip)}"><rect x="${n1(x)}" y="${TOP}" width="${n1(w)}" height="${innerH}" fill="transparent"/>${inner}</g>`;

function figure({ title, note, svg, legend = '', table = '', cls = '' }) {
  return `<figure class="chart ${cls}"><h2>${title}</h2><p class="readout" aria-live="polite">${note}</p>${legend}${svg}${table}</figure>`;
}

const svg = (label, body, h = H) => `<svg viewBox="0 0 ${W} ${h}" role="group" aria-label="${esc(label)}">${body}</svg>`;
const key = items => `<div class="legend">${items.map(([cls, name]) => `<span><i class="${cls}"></i>${esc(name)}</span>`).join('')}</div>`;
const dataTable = (head, rows) => `<details class="data"><summary>Ver datos</summary><table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table></details>`;

// Dona. parts: [{ name, slot, value }] en el orden fijo de las categorías; slot 0 es gris ("Otros").
// Muestra las 6 mayores y suma el resto en Otros.
export function foldParts(parts, keep = 6) {
  const shown = parts.filter(p => p.value.c > 0), big = new Set(shown.filter(p => p.slot).sort((a, b) => b.value.c - a.value.c).slice(0, keep));
  const rest = shown.filter(p => !big.has(p));
  const out = shown.filter(p => big.has(p));
  if (rest.length) out.push({ name: rest.length === 1 ? rest[0].name : 'Otros', slot: 0, value: { c: rest.reduce((s, p) => s + p.value.c, 0), u: rest.reduce((s, p) => s + p.value.u, 0) } });
  return out;
}

export function donut(title, all) {
  const parts = foldParts(all), sumOf = k => parts.reduce((s, p) => s + p.value[k], 0), whole = { c: sumOf('c'), u: sumOf('u') };
  if (!parts.length) return '';
  const cx = W / 2, cy = 100, R = 92, r = 58, point = (a, rad) => `${n1(cx + rad * Math.sin(a))} ${n1(cy - rad * Math.cos(a))}`;
  let a = 0;
  const slices = parts.map(p => {
    const share = p.value.c / whole.c, from = a, to = a + share * 2 * Math.PI, tip = `${p.name}: ${money(p.value)}, ${Math.round(share * 100)}%`;
    a = to;
    const end = share > 0.9999 ? to - 0.001 : to, large = end - from > Math.PI ? 1 : 0, mid = (from + to) / 2, [tx, ty] = point(mid, (R + r) / 2).split(' ');
    return `<g class="hit" data-tip="${esc(tip)}" tabindex="0" role="img" aria-label="${esc(tip)}"><path class="slice s${p.slot}" d="M${point(from, R)}A${R} ${R} 0 ${large} 1 ${point(end, R)}L${point(end, r)}A${r} ${r} 0 ${large} 0 ${point(from, r)}z"/>${share >= 0.08 ? `<text class="on-fill" x="${tx}" y="${+ty + 4}" text-anchor="middle">${Math.round(share * 100)}%</text>` : ''}</g>`;
  }).join('');
  const rows = parts.map(p => `<li><i class="s${p.slot}"></i><span>${esc(p.name)}</span><span class="num both"><span>${colones(p.value.c)}</span><span class="muted">${dollars(p.value.u)}</span></span></li>`).join('');
  return figure({
    title, note: 'Toca una parte para ver su detalle.',
    svg: svg(title, `${slices}<text class="center" x="${cx}" y="${cy}" text-anchor="middle">${colones(whole.c)}</text><text class="axis" x="${cx}" y="${cy + 18}" text-anchor="middle">${dollars(whole.u)}</text>`, 200),
    table: `<ul class="parts">${rows}</ul>`,
  });
}

// Gasto acumulado por día contra el ritmo parejo del presupuesto.
// days: gasto de cada día transcurrido; length: días del mes.
export function pace(title, days, length, budget, monthName) {
  const total = [];
  days.reduce((s, d) => { const t = { c: s.c + d.c, u: s.u + d.u }; total.push(t); return t; }, { c: 0, u: 0 });
  const { y, grid } = frame(Math.max(budget.c, ...total.map(t => t.c))), x = i => LEFT + innerW * (length > 1 ? i / (length - 1) : 0);
  const line = total.map((t, i) => `${i ? 'L' : 'M'}${n1(x(i))} ${n1(y(Math.max(0, t.c)))}`).join(''), last = total.length - 1, step = innerW / (length - 1);
  const even = i => budget.c * (i + 1) / length, end = total[last], diff = end.c - even(last);
  const hits = total.map((t, i) => hit(x(i) - step / 2, step, `${i + 1} de ${monthName}: llevabas ${money(t)}`,
    `<line class="cross" x1="${n1(x(i))}" x2="${n1(x(i))}" y1="${TOP}" y2="${TOP + innerH}"/><circle class="dot" cx="${n1(x(i))}" cy="${n1(y(Math.max(0, t.c)))}" r="5"/>`)).join('');
  const labels = [0, 9, 19, length - 1].map(i => `<text class="axis" x="${n1(x(i))}" y="${H - 6}" text-anchor="${i === length - 1 ? 'end' : 'middle'}">${i + 1}</text>`).join('');
  return figure({
    title,
    note: `Vas ${colones(Math.abs(diff))} (${dollars(Math.abs(end.u - budget.u * (last + 1) / length))}) por ${diff > 0 ? 'encima' : 'debajo'} del ritmo parejo.`,
    legend: key([['line-key', 'Tu gasto acumulado'], ['dash-key', `Ritmo parejo hasta ${compact(budget.c)} (${dollars(budget.u)})`]]),
    svg: svg(title, `${grid}${labels}<path class="wash" d="${line}L${n1(x(last))} ${n1(y(0))}L${n1(x(0))} ${n1(y(0))}z"/><line class="reference" x1="${n1(x(0))}" y1="${n1(y(even(0)))}" x2="${n1(x(length - 1))}" y2="${n1(y(budget.c))}"/><path class="data-line" d="${line}"/><circle class="end-dot" cx="${n1(x(last))}" cy="${n1(y(Math.max(0, end.c)))}" r="4.5"/>${hits}`),
    table: dataTable(['Día', 'Colones', 'Dólares'], total.map((t, i) => [i + 1, colones(t.c), dollars(t.u)])),
  });
}

// Columnas: gasto de cada día.
export function daily(title, days, length, monthName) {
  const best = days.reduce((b, d, i) => (d.c > days[b].c ? i : b), 0);
  if (!(days[best].c > 0)) return '';
  const { y, grid } = frame(days[best].c), slot = innerW / length, w = Math.min(24, slot - 2);
  const bars = days.map((d, i) => hit(LEFT + i * slot, slot, `${i + 1} de ${monthName}: ${money(d)}`, column(LEFT + i * slot + (slot - w) / 2, w, y(0), y(Math.max(0, d.c)), 'one'))).join('');
  const labels = [0, 9, 19, length - 1].map(i => `<text class="axis" x="${n1(LEFT + (i + 0.5) * slot)}" y="${H - 6}" text-anchor="middle">${i + 1}</text>`).join('');
  return figure({
    title, note: `Tu día más alto fue el ${best + 1}: ${money(days[best])}.`,
    svg: svg(title, grid + labels + bars),
    table: dataTable(['Día', 'Colones', 'Dólares'], days.map((d, i) => [i + 1, colones(d.c), dollars(d.u)]).filter((_, i) => days[i].c)),
  });
}

// Columnas apiladas: fijos y variables de cada mes contra el ingreso.
// months: [{ label, name, fixed, variable, all, income }]
export function monthly(title, months) {
  const last = months.at(-1), { y, grid } = frame(Math.max(...months.map(m => Math.max(m.all.c, m.income.c))));
  const slot = innerW / Math.max(months.length, 6), w = Math.min(24, slot - 8);
  const bars = months.map((m, i) => {
    const x = LEFT + i * slot, bx = x + (slot - w) / 2, split = y(m.fixed.c), gap = m.fixed.c > 0 && m.variable.c > 0 ? 2 : 0;
    return hit(x, slot, `${m.name}: fijos ${money(m.fixed)}, variables ${money(m.variable)}, total ${money(m.all)}, ingreso ${money(m.income)}`,
      column(bx, w, y(0), split, 's1', !gap) + column(bx, w, split - gap, y(m.fixed.c + Math.max(0, m.variable.c)), 's2'))
      + `<text class="axis" x="${n1(x + slot / 2)}" y="${H - 6}" text-anchor="middle">${esc(m.label)}</text><line class="reference" x1="${n1(x + 2)}" x2="${n1(x + slot - 2)}" y1="${n1(y(m.income.c))}" y2="${n1(y(m.income.c))}"/>`;
  }).join('');
  return figure({
    title, cls: 'tall',
    note: months.length > 1 ? 'Toca un mes para ver su detalle.' : 'Por ahora hay un mes. Cada mes nuevo agrega una columna.',
    legend: key([['s1', 'Fijos'], ['s2', 'Variables'], ['dash-key', `Ingreso, ${compact(last.income.c)} (${dollars(last.income.u)})`]]),
    svg: svg(title, grid + bars),
    table: dataTable(['Mes', 'Fijos', 'Variables', 'Total'], months.map(m => [m.name, money(m.fixed), money(m.variable), money(m.all)])),
  });
}

// Al tocar, pasar el cursor o enfocar una marca, su detalle aparece bajo el título.
export function enableCharts(root) {
  const show = e => {
    const mark = e.target.closest?.('[data-tip]'), box = mark?.closest('.chart');
    if (!box) return;
    box.querySelector('.on')?.classList.remove('on');
    mark.classList.add('on');
    box.querySelector('.readout').textContent = mark.dataset.tip;
  };
  for (const type of ['pointerover', 'click', 'focusin']) root.addEventListener(type, show);
}
