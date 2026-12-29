import {
  configured, onUser, askAccess, hasAccess, logout, googleGet, openStore, GoogleError, GMAIL, SHEETS,
} from './firebase.js';
import { toDollars, toColones, rateOn, txMoney, priced, total, plus, minus, times } from './money.js';
import { donut, pace, daily, monthly, enableCharts } from './charts.js';
import { MONTHS, ymd, today, amount, grouped, esc, colones, rate, dollars } from './format.js';
import { classify, paysBill, ruleKey } from './classify.js';
import { billsIn, appliesIn, changeFrom, endBefore, retarget, definedAmount, withoutRulesFor, withoutBill } from './bills.js';
import { readNotices } from './gmail.js';
import { readBanks, readSheet, parseBancoNacional } from './rates.js';

const $ = id => document.getElementById(id);
const EXTRA = [{ id: 'fijo', name: 'Pago fijo' }, { id: 'ignorar', name: 'No contar' }];
const TABS = ['hoy', 'gastos', 'fijos', 'cambio', 'reportes', 'plan'];

let store, cfg, fx;
let bills = [], paid = {}, rules = {}, txs = new Map();
let month = today().slice(0, 7);
let syncing = false, importing = false, started = false, fxSide = 'usd', cashSide = 'crc', monthNeed = 0, csv = '';
const ready = new Set(); // documentos ya confirmados por el servidor

const setText = (id, text) => { $(id).textContent = text; };
const spentIn = t => txMoney(t, cfg.fx);
const fxOn = date => rateOn(fx?.days, date, cfg.fx);
const clamp = p => Math.max(0, Math.min(100, p || 0));
const isVariable = t => t.cat !== 'fijo' && t.cat !== 'ignorar';
const monthName = m => `${MONTHS[+m.slice(5) - 1]} ${m.slice(0, 4)}`;

/* ---------- Cálculos ---------- */
// Los meses pasados conservan su última tasa anotada; el actual y los que vienen usan la vigente.
const monthFx = m => (m < today().slice(0, 7) ? rateOn(fx?.days, `${m}-31`, cfg.fx) : cfg.fx);
const activeBills = m => priced(billsIn(bills, m), 'amt', monthFx(m));
const firstMonth = () => cfg.start.slice(0, 7);
const incomeOf = m => ({ c: cfg.income * monthFx(m), u: +cfg.income, set: 'u' });
const monthTxs = m => [...txs].map(([id, t]) => ({ id, ...t })).filter(t => t.d.slice(0, 7) === m).sort((a, b) => b.d.localeCompare(a.d));
const paymentsOf = (bill, list) => list.filter(t => t.a > 0 && t.cat === 'fijo' && (t.bill ? t.bill === bill.id : paysBill(bill, t)));
const isPaid = (bill, list, m) => paid[m]?.[bill.id] ?? paymentsOf(bill, list).length > 0;
// Con varios montos posibles una transferencia puede cubrir dos fijos, así que se usa el monto previsto.
const realAmount = (bill, list) => (bill.near?.length > 1 ? null : total(paymentsOf(bill, list), spentIn));

/* ---------- Vistas ---------- */
// Todo monto se muestra en las dos monedas. money = { c: colones, u: dólares, set: la que se definió }.
// El definido va en negrita; el otro es calculado. Los totales no tienen uno definido.
const inline = m => `${colones(m.c)} (${dollars(m.u)})`;
const stacked = m => `<span class="num both"><span${m.set === 'c' ? ' class="set"' : ''}>${colones(m.c)}</span><span class="muted${m.set === 'u' ? ' set' : ''}">${dollars(m.u)}</span></span>`;
const abs = m => ({ c: Math.abs(m.c), u: Math.abs(m.u) });

// Dos campos enlazados: al escribir en uno, el otro se calcula con la tasa del renglón (own).
const moneyFields = (id, data, name, money, own) => `<div class="pair" data-fx="${own}">
  <label><span>₡</span><input id="${id}" ${data} data-money="crc"${money.set === 'c' ? ' class="set"' : ''} inputmode="decimal" enterkeyhint="done" aria-label="${name}, en colones" value="${grouped(money.c)}"></label>
  <label><span>$</span><input id="${id}-usd" ${data} data-money="usd"${money.set === 'u' ? ' class="set"' : ''} inputmode="decimal" enterkeyhint="done" aria-label="${name}, en dólares" value="${+money.u.toFixed(2)}"></label></div>`;
const BOLD_NOTE = 'En <b>negrita</b>, el monto definido; el otro es calculado.';
const rateNote = () => {
  const bank = month >= today().slice(0, 7) && fx?.banks.find(b => b.id === cfg.fxBank);
  return `Dólar a ${rate(+monthFx(month))}${bank ? `, compra de ${esc(bank.name)}` : ''}.`;
};

const bar = (pct, over) => `<div class="bar"><i class="${over ? 'over' : ''}" style="width:${clamp(pct)}%"></i></div>`;
const barRow = (name, value, pct, over) =>
  `<div class="item"><div class="line"><b>${name}</b><span class="num both${over ? ' bad' : ''}">${value}</span></div>${bar(pct, over)}</div>`;
// "₡a de ₡b" y, debajo, lo mismo en dólares.
const outOf = (a, b) => `<span>${colones(a.c)} <span class="muted">de ${colones(b.c)}</span></span><span class="muted">${dollars(a.u)} de ${dollars(b.u)}</span>`;
const both = m => `<span>${colones(m.c)}</span><span class="muted">${dollars(m.u)}</span>`;
const options = (list, value) => list.map(c => `<option value="${esc(c.id)}"${c.id === value ? ' selected' : ''}>${esc(c.name)}</option>`).join('');

// Reemplaza el contenido sin interrumpir a quien está escribiendo ni perder el foco.
function put(id, html) {
  const box = $(id), active = document.activeElement;
  const inside = box.contains(active);
  if (inside && active.matches('input:not([type=checkbox]), select')) {
    active.addEventListener('blur', () => setTimeout(render), { once: true });
    return;
  }
  const focusId = inside && active.id;
  box.innerHTML = html;
  if (focusId) $(focusId)?.focus();
}

function render() {
  if (!cfg) return;
  const [year, mon] = month.split('-').map(Number);
  setText('month', `${MONTHS[mon - 1].slice(0, 3)} ${year}`);
  $('month').setAttribute('aria-label', monthName(month));
  const list = monthTxs(month), own = monthFx(month), active = activeBills(month).sort((a, b) => a.day - b.day);
  const cats = priced(cfg.cats, 'budget', own), money = x => x.money;
  const budget = total(cats, money), spent = total(list.filter(isVariable), spentIn), left = minus(budget, spent), over = left.c < 0;
  const due = active.filter(b => !isPaid(b, list, month)), dueTotal = total(due, money), billsTotal = total(active, money);
  monthNeed = dueTotal.c + Math.max(0, left.c);

  const now = new Date(), current = ymd(now).slice(0, 7), daysLeft = new Date(year, mon, 0).getDate() - now.getDate() + 1;
  setText('label', over ? 'Te pasaste del presupuesto variable por' : month < current ? 'Te sobró del presupuesto variable' : 'Te queda para gastar este mes');
  setText('big', colones(Math.abs(left.c)));
  setText('bigUsd', dollars(Math.abs(left.u)));
  setText('mini', `${over ? '−' : ''}${colones(Math.abs(left.c))} · ${over ? '−' : ''}${dollars(Math.abs(left.u))}`);
  $('mini').title = $('label').textContent;
  $('mini').classList.toggle('over', over);
  $('big').classList.toggle('over', over);
  setText('detail', month === current
    ? (over ? '' : `Son ${inline(times(left, 1 / daysLeft))} por día durante ${daysLeft} ${daysLeft === 1 ? 'día' : 'días'}. `) + `Llevas ${inline(spent)} de ${inline(budget)}.`
    : `Gastaste ${inline(spent)} de ${inline(budget)}.`);
  $('progress').style.width = clamp(budget.c ? spent.c / budget.c * 100 : 0) + '%';

  renderToday(cats, list, due, dueTotal);
  renderExpenses(cats, list, active, mon);
  renderBills(active, list, billsTotal, dueTotal, own);
  renderRates();
  renderReport(cats, list);
  renderPlan(cats, billsTotal, budget, own);
  renderRules(cats);
}

function renderToday(cats, list, due, dueTotal) {
  const spentOn = id => total(list.filter(t => t.cat === id), spentIn), loose = spentOn('sinpe');
  const rows = cats.map(c => {
    const v = spentOn(c.id), pct = c.money.c ? v.c / c.money.c * 100 : v.c > 0 ? 101 : 0;
    return barRow(esc(c.name), outOf(v, c.money), pct, pct > 100);
  }).join('');
  put('s-hoy', `<h2>Gastos variables</h2>${rows}`
    + (loose.c > 0 ? `<div class="note">Tienes ${inline(loose)} en SINPE sin clasificar. <a href="#gastos">Indica en qué se fue</a>.</div>` : '')
    + '<h2>Pagos fijos pendientes</h2>'
    + (due.length
      ? due.map(b => `<div class="item line"><span><b>${esc(b.name)}</b> <span class="muted">día ${+b.day}</span></span>${stacked(b.money)}</div>`).join('')
        + `<div class="item line"><b>Total pendiente</b>${stacked(dueTotal)}</div>`
      : '<p>Ya pagaste todo este mes.</p>'));
}

function renderExpenses(cats, list, active, mon) {
  if (!$('cashCat').options.length) $('cashCat').innerHTML = options(cats, 'personal');
  const billOptions = active.map(b => ({ id: `fijo:${b.id}`, name: b.name }));
  let day = '';
  put('list', '<h2>Gastos del mes</h2>' + (list.length ? `<p class="muted">${BOLD_NOTE}</p>` : '<p>Todavía no hay gastos en este mes.</p>') + list.map(t => {
    const id = esc(t.id), value = t.cat === 'fijo' && t.bill ? `fijo:${t.bill}` : t.cat, own = t.fx || cfg.fx;
    const heading = t.d === day ? '' : `<p class="muted day">${+t.d.slice(8)} de ${MONTHS[mon - 1]}</p>`;
    day = t.d;
    return `${heading}<div class="item tx"><div class="head"><span><b>${esc(t.m)}</b><br><span class="muted">Cambio: ${rate(own)}</span></span>
      <select id="c-${id}" data-tx="${id}" aria-label="Categoría de ${esc(t.m)}">${options([...cats, ...EXTRA], value)}<optgroup label="Pagos fijos">${options(billOptions, value)}</optgroup></select></div>
      ${moneyFields(`m-${id}`, `data-amount="${id}"`, esc(t.m), spentIn(t), own)}
      <div class="actions">${t.cat !== 'fijo' && t.a > 0 ? `<button class="plain" data-repeat="${id}">Repetir cada mes</button>` : ''}
      ${t.src === 'manual' ? `<button class="plain bad" data-delete="${id}">Borrar</button>` : ''}</div></div>`;
  }).join(''));
}

const span = b => [b.from && `desde ${monthName(b.from)}`, b.until && `hasta ${monthName(b.until)}`].filter(Boolean).join(' ');

function renderBills(active, list, all, dueTotal, own) {
  const done = minus(all, dueTotal), others = bills.filter(b => !appliesIn(b, month)).sort((a, b) => a.name.localeCompare(b.name));
  put('s-fijos', `<h2>${colones(done.c)} pagados de ${colones(all.c)}</h2>
    <p>${dollars(done.u)} de ${dollars(all.u)}</p>
    <p class="muted">Se marcan solos los que llegan por correo. Marca a mano los demás. ${rateNote()} ${BOLD_NOTE}</p>
    <p class="muted">Si cambias un monto, vale desde ${monthName(month)} en adelante.</p>
    <button class="main wide" id="newBill">+ Agregar un pago fijo</button>` + active.map(b => {
    const id = esc(b.id), real = realAmount(b, list), differs = real?.c && Math.abs(real.c - b.money.c) > b.money.c * 0.05;
    return `<div class="item money"><label class="check"><input type="checkbox" id="p-${id}" data-paid="${id}"${isPaid(b, list, month) ? ' checked' : ''}>
      <span><b>${esc(b.name)}</b><br><span class="muted">día ${+b.day}${b.until ? `, hasta ${monthName(b.until)}` : ''}${differs ? `, real ${inline(real)}` : ''}</span></span></label>
      ${moneyFields(`a-${id}`, `data-bill="${id}"`, esc(b.name), b.money, own)}
      <button class="plain" id="e-${id}" data-edit="${id}" aria-label="Editar ${esc(b.name)}">Editar</button></div>`;
  }).join('') + (others.length ? `<h2>No aplican este mes</h2>${others.map(b => `<div class="item line"><span><b>${esc(b.name)}</b><br><span class="muted">${span(b)}</span></span>
    <button class="plain" id="e-${esc(b.id)}" data-edit="${esc(b.id)}" aria-label="Editar ${esc(b.name)}">Editar</button></div>`).join('')}` : ''));
}

function renderPlan(cats, billsTotal, budget, own) {
  const income = incomeOf(month), prov = priced(cfg.prov, 'amt', own), savings = total(prov, p => p.money);
  const free = minus(income, billsTotal, budget, savings), bank = fx?.banks.find(b => b.id === cfg.fxBank);
  const share = (name, m) => {
    const pct = m.c / income.c * 100;
    return barRow(name, `<span>${colones(m.c)} <span class="muted">${Math.round(pct)}%</span></span><span class="muted">${dollars(m.u)}</span>`, pct);
  };
  const field = (kind, x) => `<div class="item money"><b>${esc(x.name)}</b>${moneyFields(`${kind}-${esc(x.id)}`, `data-${kind}="${esc(x.id)}"`, esc(x.name), x.money, own)}</div>`;
  put('plan', `<h2>A dónde va tu ingreso</h2>${share('Pagos fijos', billsTotal)}${share('Gastos variables', budget)}${share('Ahorro y pagos anuales', savings)}
    <div class="note">${free.c < 0 ? `<b class="bad">El plan se pasa por ${inline(abs(free))}.</b> Baja algún monto para que cierre.` : `Quedan <b>${inline(free)}</b> sin asignar.`}</div>
    <div class="item money"><b>Ingreso neto</b>${moneyFields('income', 'data-income', 'Ingreso neto', income, own)}</div>
    <div class="grid"><label class="full">Tipo de cambio actual${bank ? ` (${esc(bank.name)})` : ''}<input id="fxRate" data-cfg="fx" inputmode="decimal" value="${+cfg.fx}"></label></div>
    <h2>Presupuesto variable</h2><p class="muted">${rateNote()} ${BOLD_NOTE}</p>${cats.map(c => field('cat', c)).join('')}
    <h2>Ahorro y pagos anuales</h2>${prov.map(p => field('prov', p)).join('')}`);
}

function renderRules(cats) {
  const nameOf = v => (v.startsWith('fijo:') ? `Pago fijo: ${bills.find(b => b.id === v.slice(5))?.name || 'ya no existe'}` : [...cats, ...EXTRA].find(c => c.id === v)?.name || v);
  const list = Object.entries(rules).sort(([a], [b]) => a.localeCompare(b));
  put('rules', `<h2>Lo que aprendió la app</h2>
    <p class="muted">Cuando cambias la categoría de una compra con tarjeta, la app la recuerda para ese comercio. Si borras una regla, los gastos ya guardados no cambian.</p>`
    + (list.map(([k, v], i) => `<div class="item line"><span><b>${esc(k)}</b><br><span class="muted">${esc(nameOf(v))}</span></span><button class="plain bad" id="rule-${i}" data-forget="${esc(k)}" aria-label="Borrar la regla de ${esc(k)}">Borrar</button></div>`).join('') || '<p>Todavía no hay reglas.</p>'));
}

function renderReport(cats, list) {
  const now = today().slice(0, 7), first = cfg.start.slice(0, 7), income = incomeOf(month);
  const months = [...new Set([...[...txs.values()].map(t => t.d.slice(0, 7)).filter(m => m >= first), now])].sort().slice(-12);
  const totals = m => {
    const l = monthTxs(m), variable = total(l.filter(isVariable), spentIn);
    const fixed = total(activeBills(m).filter(b => isPaid(b, l, m)), b => { const real = realAmount(b, l); return real?.c ? real : b.money; });
    return { m, variable, fixed, all: plus(variable, fixed), income: incomeOf(m) };
  };
  const all = months.map(totals), me = totals(month), left = minus(income, me.all);

  const merchants = {};
  for (const t of list.filter(isVariable)) merchants[t.m] = plus(merchants[t.m] || { c: 0, u: 0 }, spentIn(t));
  const top = Object.entries(merchants).filter(([, v]) => v.c > 0).sort((a, b) => b[1].c - a[1].c).slice(0, 7);

  // Cada categoría conserva su color aunque cambie el mes; "Otros" siempre es gris.
  const colored = cfg.cats.filter(c => c.id !== 'otros').slice(0, 8).map(c => c.id);
  const parts = cats.map(c => ({ name: c.name, slot: colored.indexOf(c.id) + 1, value: total(list.filter(t => t.cat === c.id), spentIn) }));
  const [year, mon] = month.split('-').map(Number), length = new Date(year, mon, 0).getDate(), name = MONTHS[mon - 1];
  const elapsed = month < now ? length : month === now ? new Date().getDate() : 0;
  const days = Array.from({ length: elapsed }, (_, i) => total(list.filter(t => isVariable(t) && +t.d.slice(8) === i + 1), spentIn));
  const charts = elapsed ? donut('En qué se fue', parts) + pace('Tu ritmo del mes', days, length, total(cats, c => c.money), name) + daily('Gasto por día', days, length, name) : '';

  put('s-reportes', `<h2>${left.c < 0 ? `En ${monthName(month)} gastaste ${colones(-left.c)} más de lo que ganaste` : `En ${monthName(month)} ${month === now ? 'llevas' : 'quedaron'} ${colones(left.c)} sin gastar`}</h2>
    <p>Son ${dollars(Math.abs(left.u))}.</p>
    <p class="muted">Con un ingreso de ${inline(income)}. Cuenta los pagos fijos ya marcados y los gastos variables.</p>
    ${barRow('Pagos fijos hechos', both(me.fixed), me.fixed.c / income.c * 100)}${barRow('Gastos variables', both(me.variable), me.variable.c / income.c * 100)}
    ${charts}
    <h2>Donde más gastaste</h2>${top.map(([n, v]) => barRow(esc(n), both(v), v.c / top[0][1].c * 100)).join('') || '<p>Todavía no hay gastos en este mes.</p>'}
    ${monthly('Mes a mes', all.map(t => ({ ...t, name: monthName(t.m), label: MONTHS[+t.m.slice(5) - 1].slice(0, 3) })))}
    <p><button id="copy">Copiar los gastos del mes para una hoja</button> <span id="copyStatus" class="muted" role="status"></span></p>`);

  // El apóstrofo evita que la hoja interprete el texto como una fórmula.
  const cell = x => { const s = String(x).replace(/[\t\r\n]/g, ' '); return /^[=+@-]/.test(s) ? `'${s}` : s; };
  const catName = t => [...cats, ...EXTRA].find(c => c.id === t.cat)?.name || t.cat;
  csv = ['Fecha\tDescripción\tCategoría\tColones\tDólares\tCambio', ...list.slice().reverse().map(t => {
    const m = spentIn(t);
    return [t.d, cell(t.m), cell(catName(t)), Math.round(m.c), m.u.toFixed(2), t.fx || cfg.fx].join('\t');
  })].join('\n');
}

/* ---------- Cambio de divisas ----------
   Compra es lo que el banco paga por tu dólar; venta es lo que te cobra. */
const SOURCE = { banco: 'del banco', hoja: 'de tu hoja', mano: 'a mano' };

function renderRates() {
  const banks = fx?.banks || [];
  if (!banks.length) { put('rates', '<p>Todavía no hay tasas guardadas.</p>'); return; }
  const bestBuy = Math.max(...banks.map(b => b.buy)), bestSell = Math.min(...banks.map(b => b.sell));
  const average = (Math.min(...banks.map(b => b.buy)) + Math.max(...banks.map(b => b.sell))) / 2;
  const cell = (b, key, best) => `<td><input class="amount rate${best ? ' best' : ''}" id="r-${esc(b.id)}-${key}" data-rate="${esc(b.id)}.${key}" inputmode="decimal" aria-label="${esc(b.name)}, ${key === 'buy' ? 'compra' : 'venta'}${best ? ', mejor tasa' : ''}" value="${+b[key]}"></td>`;
  put('rates', `<h2>Tasas por banco</h2><p class="muted">Compra es lo que el banco te paga por un dólar. Venta es lo que te cobra. La mejor de cada columna va resaltada.</p>
    <table><tr><th>Banco</th><th>Compra</th><th>Venta</th></tr>${banks.map(b => `<tr><td><b>${esc(b.name)}</b><br>
      <span class="muted${b.at < today() ? ' bad' : ''}">${SOURCE[b.src] ? SOURCE[b.src] + ', ' : ''}${+b.at.slice(8)} de ${MONTHS[+b.at.slice(5, 7) - 1].slice(0, 3)}.</span>
      ${/^https:\/\//.test(b.url || '') ? `<br><a class="muted" href="${esc(b.url)}" target="_blank" rel="noopener">Ver tasa de hoy</a>` : ''}</td>${cell(b, 'buy', b.buy === bestBuy)}${cell(b, 'sell', b.sell === bestSell)}</tr>`).join('')}</table>
    <p>Cambio promedio: <b>${rate(average)}</b>.</p>
    <div class="grid"><label class="full">Tasa que usa tu presupuesto<select id="fxBank"><option value="">Fija: ${rate(+cfg.fx)}</option>${options(banks.map(b => ({ id: b.id, name: `Compra de ${b.name}: ${rate(b.buy)}` })), cfg.fxBank)}</select></label></div>`);
  calculate();
}

function calculate() {
  const banks = fx?.banks || [];
  if (!banks.length) return;
  const selling = $('fxMode').value === 'sell', key = selling ? 'buy' : 'sell', usd = fxSide === 'usd';
  const ranked = [...banks].sort((a, b) => (selling ? b.buy - a.buy : a.sell - b.sell)), best = ranked[0];
  const from = $(usd ? 'fxUsd' : 'fxCrc'), to = $(usd ? 'fxCrc' : 'fxUsd'), v = amount(from.value);
  const convert = b => (usd ? v * b[key] : v / b[key]), show = usd ? colones : dollars, top = convert(best);
  if (document.activeElement !== to || !v) to.value = v ? (usd ? Math.round(top) : top.toFixed(2)) : '';

  const phrase = selling
    ? (usd ? `Recibes <b>${show(top)}</b> por ${dollars(v)}.` : `Vendes <b>${show(top)}</b> para recibir ${colones(v)}.`)
    : (usd ? `Pagas <b>${show(top)}</b> por ${dollars(v)}.` : `Compras <b>${show(top)}</b> con ${colones(v)}.`);
  const worse = selling ? (usd ? 'menos' : 'más por vender') : (usd ? 'más' : 'menos');
  $('fxResult').innerHTML = `<div class="note"><b>${esc(best.name)}</b> es el mejor: ${rate(best[key])} por dólar.${v ? `<br>${phrase}` : ''}</div>`
    + (v ? ranked.map(b => {
      const diff = Math.abs(convert(b) - top);
      return `<div class="item"><div class="line"><b>${esc(b.name)}</b><span class="num">${show(convert(b))}</span></div><span class="muted">${diff >= (usd ? 1 : 0.01) ? `${show(diff)} ${worse}` : 'Mejor opción'}</span></div>`;
    }).join('') : '');
}

async function saveBanks(banks) {
  if (JSON.stringify(banks) !== JSON.stringify(fx.banks)) await store.set('rates/main', { ...fx, banks });
  const chosen = banks.find(b => b.id === cfg.fxBank);
  if (chosen && chosen.buy !== cfg.fx) await store.update('config/main', { fx: chosen.buy });
}

const withRates = (found, src) => fx.banks.map(b => (found[b.id] ? { ...b, ...found[b.id], src, at: today() } : b));

async function updateFromBanks() {
  if (!fx) return;
  $('ratesBanks').disabled = true;
  setText('ratesStatus', 'Consultando a los bancos…');
  try {
    const { found, failed } = await readBanks();
    let banks = withRates(found, 'banco');
    // Para los que no respondieron, la hoja sirve de respaldo. La del Banco Nacional se llena a mano, así que no cuenta.
    let sheet = {};
    if (fx.banks.some(b => !found[b.id] && b.id !== 'bn') && cfg.sheet && hasAccess(SHEETS)) {
      sheet = await readSheet(googleGet, cfg.sheet, fx.banks).catch(e => { console.warn(e); return {}; });
      banks = banks.map(b => (!found[b.id] && sheet[b.id] && b.id !== 'bn' ? { ...b, ...sheet[b.id], src: 'hoja', at: today() } : b));
    }
    await saveBanks(banks);
    const names = list => list.map(b => b.name).join(', ');
    const direct = fx.banks.filter(b => found[b.id]), viaSheet = banks.filter(b => !found[b.id] && b.id !== 'bn' && sheet[b.id]);
    const missing = fx.banks.filter(b => !found[b.id] && !viaSheet.some(x => x.id === b.id));
    setText('ratesStatus', [
      direct.length && `Directo del banco: ${names(direct)}.`,
      viaSheet.length && `De tu hoja: ${names(viaSheet)}.`,
      ...missing.map(b => `${b.name}: ${{
        bloqueado: 'el banco no permite que otras páginas lean su tasa',
        formato: 'respondió, pero sin una tasa que la app reconozca',
        'sin respuesta': 'no respondió',
      }[failed[b.id]]}. ${b.id === 'bn' ? 'Actualízala con los pasos de abajo.' : 'Escríbela en la tabla.'}`),
    ].filter(Boolean).join(' '));
  } catch (e) {
    console.error(e);
    setText('ratesStatus', 'No se pudieron guardar las tasas. Prueba de nuevo.');
  }
  $('ratesBanks').disabled = false;
}

// Anota la tasa de hoy y completa los gastos viejos que no tienen cambio guardado.
async function keepRates() {
  if (!fx || !(cfg.fx > 0)) return;
  try {
    if (fx.days?.[today()] !== cfg.fx) await store.update('rates/main', { days: { ...fx.days, [today()]: cfg.fx } });
    const missing = [...txs].filter(([, t]) => !(t.fx > 0)).map(([id]) => `tx/${id}`);
    if (missing.length) await store.updateMany(missing, { fx: cfg.fx });
  } catch (e) { saveFailed(e); }
}

async function updateFromSheet() {
  try {
    if (!hasAccess(SHEETS)) await askAccess([GMAIL, SHEETS]);
    setText('ratesStatus', 'Leyendo tu hoja…');
    const found = await readSheet(googleGet, cfg.sheet, fx.banks);
    delete found.bn;
    const names = fx.banks.filter(b => found[b.id]).map(b => b.name).join(', ');
    await saveBanks(withRates(found, 'hoja'));
    setText('ratesStatus', names ? `Tasas leídas de tu hoja: ${names}.` : 'Tu hoja no trae tasas válidas ahora.');
  } catch (e) {
    setText('ratesStatus', explain(e, 'tu hoja', 'Google Sheets API'));
  }
}

/* ---------- Correos ---------- */
function explain(e, what, api) {
  console.error(e);
  if (/popup-closed|cancelled-popup/.test(e?.code || '')) return 'Cerraste la ventana de Google antes de terminar.';
  if (e?.code === 'auth/popup-blocked') return 'El navegador bloqueó la ventana de Google. Permítela y toca de nuevo.';
  if (e?.code === 'auth/user-mismatch') return 'Elige la misma cuenta de Google con la que entraste.';
  if (e instanceof GoogleError) {
    if (/SERVICE_DISABLED|accessNotConfigured/i.test(e.reason)) return `Falta activar ${api} en Google Cloud.`;
    if (e.status === 401 || /SCOPE|insufficientPermissions/i.test(e.reason)) return `Falta el permiso para leer ${what}. Toca de nuevo y marca la casilla.`;
  }
  return `No se pudo leer ${what}. Prueba de nuevo en un momento.`;
}

async function sync() {
  if (syncing || importing || !['config', 'tx', 'bills', 'rules'].every(k => ready.has(k))) return;
  syncing = true;
  $('sync').disabled = true;
  try {
    if (!hasAccess(GMAIL)) await askAccess(localStorage.useSheet ? [GMAIL, SHEETS] : [GMAIL]);
    setText('status', 'Buscando avisos del BAC…');
    const from = new Date(`${cfg.lastSync || cfg.start}T12:00`);
    if (cfg.lastSync) from.setDate(from.getDate() - 3); // por si algún aviso llegó tarde
    const { added, unreadable } = await readNotices({
      get: googleGet,
      since: ymd(from),
      known: id => txs.has(id),
      onTx: (id, t) => store.set(`tx/${id}`, { ...t, ...classify(t, billsIn(bills, t.d.slice(0, 7)), rules), fx: fxOn(t.d) }),
      onProgress: n => setText('status', `Leyendo correos: ${n} listos`),
    });
    await store.update('config/main', { lastSync: today() });
    setText('status', (added ? `${added} ${added === 1 ? 'gasto nuevo' : 'gastos nuevos'}` : 'Todo al día')
      + (unreadable ? `. ${unreadable} ${unreadable === 1 ? 'aviso no se pudo leer' : 'avisos no se pudieron leer'}` : ''));
  } catch (e) {
    setText('status', explain(e, 'tus correos', 'Gmail API'));
  }
  syncing = false;
  $('sync').disabled = false;
}

/* ---------- Guardar cambios ---------- */
function toast(text) {
  setText('toast', text);
  $('toast').hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { $('toast').hidden = true; }, 5000);
}
const saveFailed = e => { console.error(e); toast('No se pudo guardar. Prueba de nuevo.'); render(); };

function linkMoney({ target: t }) {
  if (!cfg || !t.dataset.money) return;
  const usd = t.dataset.money === 'usd', other = t.closest('.pair').querySelector(`[data-money=${usd ? 'crc' : 'usd'}]`), v = amount(t.value);
  const inCash = t.closest('#cash'), own = inCash ? fxOn($('cashDate').value || today()) : Number(t.closest('.pair').dataset.fx) || cfg.fx;
  other.value = t.value.trim() === '' ? '' : usd ? grouped(toColones(v, own)) : toDollars(v, own);
  t.classList.add('set');
  other.classList.remove('set');
  if (inCash) cashSide = t.dataset.money;
}

function onEdit({ target: t }) {
  if (!store || !cfg) return;
  const d = t.dataset, value = amount(t.value);
  // Un monto escrito en dólares se guarda así, y sus colones siguen la tasa.
  const usd = d.money === 'usd' ? value : null, own = Number(t.closest('.pair')?.dataset.fx) || cfg.fx, crc = usd === null ? value : toColones(usd, own);
  let job;
  if (d.amount) {
    // Se guarda lo que se escribió, en su moneda, junto con el cambio de su fecha.
    if (t.value.trim() === '') { setTimeout(render); return; }
    const x = txs.get(d.amount);
    job = store.update(`tx/${d.amount}`, { a: value, cur: usd === null ? 'CRC' : 'USD', fx: x.fx || cfg.fx });
  } else if (d.tx) {
    const x = txs.get(d.tx), bill = t.value.startsWith('fijo:') ? t.value.slice(5) : null;
    job = store.update(`tx/${d.tx}`, { cat: bill ? 'fijo' : t.value, bill });
    // La app aprende la categoría de cada comercio para los próximos gastos.
    const known = bill && bills.some(b => b.id === bill && paysBill(b, x));
    if (x.src === 'tarjeta' && !known && ready.has('rules')) {
      const map = { ...rules, [ruleKey(x.m)]: t.value }, label = t.selectedOptions[0].textContent;
      job = job.then(() => store.set('rules/main', { map })).then(() => toast(`Los próximos de ${x.m} irán en ${label}.`));
    }
  } else if (d.paid) job = store.set(`paid/${month}`, { ...(paid[month] || {}), [d.paid]: t.checked });
  else if (d.bill) {
    const now = billsIn(bills, month).find(b => b.id === d.bill), values = { amt: crc, usd: usd || null };
    values.near = retarget(now.near, definedAmount(now), definedAmount(values));
    job = store.update(`bills/${d.bill}`, changeFrom(bills.find(b => b.id === d.bill), month, values, firstMonth()));
  }
  else if (d.cat) job = store.update('config/main', { cats: cfg.cats.map(c => (c.id === d.cat ? { ...c, budget: crc, usd } : c)) });
  else if (d.prov) job = store.update('config/main', { prov: cfg.prov.map(p => (p.id === d.prov ? { ...p, amt: crc, usd } : p)) });
  else if ('income' in d && value > 0) job = store.update('config/main', { income: usd ?? toDollars(value, own) });
  else if (d.cfg && value > 0) job = store.update('config/main', { [d.cfg]: value, ...(d.cfg === 'fx' ? { fxBank: null } : {}) });
  else if (d.rate && value > 0) {
    const [id, key] = d.rate.split('.');
    job = saveBanks(fx.banks.map(b => (b.id === id ? { ...b, [key]: value, src: 'mano', at: today() } : b)));
  } else if (t.id === 'fxBank') {
    const bank = fx.banks.find(b => b.id === t.value);
    job = store.update('config/main', bank ? { fxBank: bank.id, fx: bank.buy } : { fxBank: null });
  }
  job?.catch(saveFailed);
}

/* ---------- Formulario de pagos fijos ---------- */
let form = null; // { bill, tx } de lo que se está editando
const nearLabel = n => `Transferencias de ${n.cur === 'USD' ? dollars(n.amt) : colones(n.amt)}`;
const formAmount = () => {
  const usd = $('billUsd').classList.contains('set'), v = amount($(usd ? 'billUsd' : 'billCrc').value), own = monthFx(month);
  return usd ? { amt: toColones(v, own), usd: v } : { amt: v, usd: null };
};

function openBill({ bill = null, tx = null } = {}) {
  const now = bill && (billsIn(bills, month).find(b => b.id === bill.id) || bill), own = monthFx(month);
  const base = now || (tx ? { name: tx.m, day: +tx.d.slice(8), from: tx.d.slice(0, 7), match: tx.src === 'tarjeta' ? tx.m : '', ...(tx.cur === 'USD' ? { amt: toColones(tx.a, own), usd: tx.a } : { amt: tx.a }) } : { from: month });
  const money = base.amt ? priced([base], 'amt', own)[0].money : null, main = definedAmount(base);
  form = { bill, tx };
  setText('billTitle', bill ? 'Editar pago fijo' : 'Nuevo pago fijo');
  setText('billNote', bill ? `El monto y la forma de reconocerlo cambian desde ${monthName(month)}. Los meses anteriores quedan igual.` : '');
  $('billName').value = base.name || '';
  $('billPair').dataset.fx = own;
  $('billCrc').value = money ? grouped(money.c) : '';
  $('billUsd').value = money ? +money.u.toFixed(2) : '';
  $('billCrc').classList.toggle('set', money?.set !== 'u');
  $('billUsd').classList.toggle('set', money?.set === 'u');
  $('billDay').value = base.day || '';
  $('billFrom').value = base.from || '';
  $('billUntil').value = base.until || '';
  $('billMatch').value = base.match || '';
  // Los otros montos con que ya se reconoce van aparte; el principal sigue al campo de arriba.
  const near = base.near || [], isMain = n => n.cur === main.cur && n.amt === main.amt;
  $('billByAmount').checked = near.some(isMain) || tx?.src === 'sinpe';
  $('billNear').innerHTML = near.map((n, i) => (isMain(n) ? '' : `<label class="check"><input type="checkbox" data-near="${i}" checked><span>${nearLabel(n)}</span></label>`)).join('');
  Object.assign(form, { near, match: bill ? base.match : null });
  $('billRemove').hidden = !bill || bill.until < month; // si ya terminó, no hay nada que quitar
  setText('billError', '');
  $('billDialog').showModal();
}

async function saveBill() {
  const name = $('billName').value.trim(), money = formAmount(), day = Math.round(amount($('billDay').value));
  const from = $('billFrom').value || null, until = $('billUntil').value || null, bad = m => m && !/^\d{4}-(0[1-9]|1[0-2])$/.test(m);
  const error = !name ? 'Escribe un nombre.' : !(money.amt > 0) ? 'Escribe un monto.' : !(day >= 1 && day <= 31) ? 'El día va de 1 a 31.'
    : bad(from) || bad(until) ? 'Escribe los meses como 2027-01.' : from && until && until < from ? 'El último mes va antes del primero.' : '';
  if (error) { setText('billError', error); return; }
  const { bill, tx } = form, match = $('billMatch').value.trim().toUpperCase() || null;
  const near = [...document.querySelectorAll('[data-near]:checked')].map(i => form.near[+i.dataset.near]);
  if ($('billByAmount').checked) near.push(definedAmount(money));
  const values = { ...money, near, match }, shared = { name, day, from, until };
  $('billSave').disabled = true;
  try {
    // Antes de guardar: qué gastos estaban clasificados solos, para no tocar los que elegiste a mano.
    const since = from > month ? from : month, was = t => classify(t, billsIn(bills, t.d.slice(0, 7)), {}).cat;
    const automatic = [...txs].filter(([id, t]) => id !== tx?.id && t.d.slice(0, 7) >= since && (!until || t.d.slice(0, 7) <= until) && t.a > 0
      && t.src !== 'manual' && t.cat !== 'fijo' && !rules[ruleKey(t.m)] && t.cat === was(t) && paysBill(values, t)).map(([id]) => `tx/${id}`);
    let id = bill?.id;
    if (bill) await store.update(`bills/${id}`, { ...shared, ...changeFrom({ ...bill, from }, month, values, firstMonth()) });
    else id = (await store.add('bills', { ...shared, ...values })).id;
    if (tx) await store.update(`tx/${tx.id}`, { cat: 'fijo', bill: id });
    if (automatic.length) await store.updateMany(automatic, { cat: 'fijo', bill: id });
    if (match && match !== form.match) {
      const map = withoutRulesFor(rules, match);
      if (Object.keys(map).length < Object.keys(rules).length) await store.set('rules/main', { map });
    }
    $('billDialog').close();
    const n = automatic.length;
    toast(`Guardado${n ? `. ${n} ${n === 1 ? 'gasto se marcó' : 'gastos se marcaron'} como este pago` : ''}.`);
  } catch (e) {
    console.error(e);
    setText('billError', 'No se pudo guardar. Prueba de nuevo.');
  }
  $('billSave').disabled = false;
}

async function removeBill() {
  const { bill } = form, end = endBefore(bill, month, firstMonth());
  if (!confirm(end ? `${bill.name} deja de aparecer desde ${monthName(month)}. Los meses anteriores no cambian. ¿Quitarlo?` : `${bill.name} se borra por completo. ¿Quitarlo?`)) return;
  try {
    if (end) await store.update(`bills/${bill.id}`, end);
    else await store.remove(`bills/${bill.id}`);
    const map = withoutBill(rules, bill.id);
    if (Object.keys(map).length < Object.keys(rules).length) await store.set('rules/main', { map });
    $('billDialog').close();
    toast(`${bill.name} se quitó.`);
  } catch (e) {
    console.error(e);
    setText('billError', 'No se pudo quitar. Prueba de nuevo.');
  }
}

async function pasteRates(text, typing) {
  const json = text.match(/\{[\s\S]*\}/)?.[0];
  if (!fx) return;
  if (!json) { if (!typing) setText('bnStatus', 'Lo copiado no es la tasa. Abre la página, copia todo el texto y prueba de nuevo.'); return; }
  let bn;
  try { bn = parseBancoNacional(json); } catch { if (typing) return; } // todavía incompleto
  if (!bn) { setText('bnStatus', 'No encontré tasas válidas en ese texto.'); return; }
  try {
    await saveBanks(withRates({ bn }, 'mano'));
    $('ratesPaste').value = '';
    setText('bnStatus', `Listo: compra ${rate(bn.buy)}, venta ${rate(bn.sell)}.`);
  } catch (err) { saveFailed(err); }
}

async function importFile(e) {
  const file = e.target.files[0], say = text => setText(cfg ? 'status' : 'gateText', text);
  e.target.value = '';
  if (!file) return;
  if (cfg && !confirm('La copia va a reemplazar los datos que tengan el mismo nombre. ¿Continuar?')) return;
  say('Importando…');
  importing = true; // los datos llegan por partes: no mostrar ni calcular nada hasta tenerlos todos
  try {
    await store.importAll(JSON.parse(await file.text()));
    location.reload();
  } catch (err) {
    console.error(err);
    importing = false;
    say('No se pudo importar ese archivo. Revisa que sea la copia de Mis finanzas.');
  }
}

async function exportFile() {
  try {
    const url = URL.createObjectURL(new Blob([JSON.stringify(await store.exportAll())], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `mis-finanzas-${today()}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (e) { saveFailed(e); }
}

/* ---------- Arranque ---------- */
function showTab() {
  const hash = location.hash.slice(1), current = TABS.includes(hash) ? hash : 'hoy';
  for (const id of TABS) $(`s-${id}`).hidden = id !== current;
  document.body.dataset.tab = current;
  scrollTo(0, 0);
  for (const a of document.querySelectorAll('nav a')) a.toggleAttribute('aria-current', a.hash === `#${current}`);
}

function moveMonth(n) {
  const [y, m] = month.split('-').map(Number);
  month = ymd(new Date(y, m - 1 + n, 1)).slice(0, 7);
  render();
}

function gate(text, ...buttons) {
  setText('gateText', text);
  for (const id of ['login', 'import', 'gateLogout']) $(id).hidden = !buttons.includes(id);
}

function refresh() {
  if (importing) return;
  const open = Boolean(cfg);
  $('gate').hidden = open;
  for (const id of ['summary', 'app', 'monthPicker']) $(id).hidden = !open;
  if (!open) {
    if (ready.has('config')) gate('Todavía no hay datos en esta cuenta. Importa tu archivo de Mis finanzas para empezar.', 'import', 'gateLogout');
    return;
  }
  render();
  $('ratesSheet').hidden = !cfg.sheet;
  if (!started && ['config', 'tx', 'bills', 'rules', 'rates'].every(k => ready.has(k))) {
    started = true;
    updateFromBanks().then(keepRates);
    if (hasAccess(GMAIL)) sync();
    else setText('status', 'Toca para buscar gastos nuevos.');
  }
}

function openData(user) {
  store = openStore(user.uid);
  const fail = e => {
    console.error(e);
    const text = e.code === 'permission-denied' ? 'Firestore no permite leer tus datos. Revisa que las reglas estén publicadas.' : 'No se pudo abrir la base de datos. Revisa que Firestore esté creado y vuelve a abrir la página.';
    if (cfg) setText('status', text); else gate(text, 'gateLogout');
  };
  const on = (key, apply) => (data, confirmed) => { apply(data); if (confirmed) ready.add(key); refresh(); };
  const yearAgo = new Date();
  yearAgo.setMonth(yearAgo.getMonth() - 13);
  store.watchDoc('config/main', on('config', d => { cfg = d; }), fail);
  store.watchDoc('rules/main', on('rules', d => { rules = d?.map || {}; }), fail);
  store.watchDoc('rates/main', on('rates', d => { fx = d; }), fail);
  store.watchAll('bills', on('bills', l => { bills = l.map(([id, d]) => ({ id, ...d })); }), fail);
  store.watchAll('paid', on('paid', l => { paid = Object.fromEntries(l); }), fail);
  store.watchAll('tx', on('tx', l => { txs = new Map(l); }), fail, ymd(yearAgo));
}

enableCharts($('s-reportes'));
document.addEventListener('input', linkMoney);
document.addEventListener('change', onEdit);
// Al tocar un monto se selecciona completo, para reemplazarlo sin borrar. "Listo" en el teclado lo guarda.
document.addEventListener('focusin', e => { if (e.target.matches('input[inputmode=decimal]')) e.target.select(); });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('main input') && !e.target.form) e.target.blur(); });
document.addEventListener('click', e => {
  const t = e.target;
  if (t.dataset.delete) store.remove(`tx/${t.dataset.delete}`).catch(saveFailed);
  if (t.id === 'newBill') openBill();
  if (t.dataset.edit) openBill({ bill: bills.find(b => b.id === t.dataset.edit) });
  if (t.dataset.repeat) openBill({ tx: { id: t.dataset.repeat, ...txs.get(t.dataset.repeat) } });
  if (t.dataset.forget) {
    const map = Object.fromEntries(Object.entries(rules).filter(([k]) => k !== t.dataset.forget));
    store.set('rules/main', { map }).then(() => toast('Regla borrada.'), saveFailed);
  }
  if ('logout' in t.dataset) logout().finally(() => location.reload());
  if (t.id === 'copy') navigator.clipboard.writeText(csv).then(() => setText('copyStatus', 'Copiado. Pégalo en tu hoja.'), () => setText('copyStatus', 'El navegador no permitió copiar.'));
});
$('cash').addEventListener('submit', e => {
  e.preventDefault();
  const usd = cashSide === 'usd', a = amount($(usd ? 'cashUsd' : 'cashAmount').value);
  if (!a) return;
  const d = $('cashDate').value || today();
  const t = { d, m: $('cashName').value.trim(), a, cur: usd ? 'USD' : 'CRC', fx: fxOn(d), cat: $('cashCat').value, src: 'manual' };
  store.add('tx', t).then(() => { $('cashName').value = $('cashAmount').value = $('cashUsd').value = $('cashDate').value = ''; $('add').open = false; toast('Gasto guardado.'); }, saveFailed);
});
$('billForm').addEventListener('submit', e => { e.preventDefault(); saveBill(); });
$('billRemove').onclick = removeBill;
$('billCancel').onclick = () => $('billDialog').close();
$('cashDate').addEventListener('change', () => linkMoney({ target: $(cashSide === 'usd' ? 'cashUsd' : 'cashAmount') }));
$('fxForm').addEventListener('submit', e => e.preventDefault());
$('fxUsd').addEventListener('input', () => { fxSide = 'usd'; calculate(); });
$('fxCrc').addEventListener('input', () => { fxSide = 'crc'; calculate(); });
$('fxMode').addEventListener('change', calculate);
$('fxNeed').onclick = () => { $('fxMode').value = 'sell'; fxSide = 'crc'; $('fxCrc').value = Math.round(monthNeed); $('fxUsd').value = ''; calculate(); };
$('ratesBanks').onclick = () => updateFromBanks().then(keepRates);
$('ratesSheet').onclick = () => { localStorage.useSheet = '1'; updateFromSheet().then(keepRates); };
$('ratesPaste').addEventListener('input', e => pasteRates(e.target.value, true));
$('bnPaste').onclick = async () => {
  try {
    await pasteRates(await navigator.clipboard.readText());
  } catch {
    setText('bnStatus', 'El navegador no dejó pegar con el botón. Pega el texto en el campo.');
    $('ratesPaste').focus();
  }
};
$('prev').onclick = () => moveMonth(-1);
$('next').onclick = () => moveMonth(1);
$('sync').onclick = sync;
$('import').onclick = $('restore').onclick = () => $('file').click();
$('file').addEventListener('change', importFile);
$('export').onclick = exportFile;
$('login').onclick = () => askAccess([GMAIL]).catch(e => {
  setText('gateText', e.code === 'auth/unauthorized-domain' ? `Falta autorizar ${location.hostname} en Firebase Authentication.`
    : e.code === 'auth/admin-restricted-operation' ? 'Esta app es personal y no acepta cuentas nuevas.'
    : /popup/.test(e.code || '') ? explain(e) : `No se pudo entrar (${e.code || 'error'}). Prueba de nuevo.`);
});
addEventListener('hashchange', showTab);
showTab();

if (!configured) gate('Falta conectar Firebase: completa js/config.js.');
else onUser(user => {
  if (user && !store) { gate('Abriendo tus datos…'); openData(user); }
  else if (!user) gate('Entra con tu cuenta de Google para ver tus finanzas.', 'login');
});
