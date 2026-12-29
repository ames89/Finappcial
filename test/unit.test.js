import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { parseNotice, decodePart } from '../js/gmail.js';
import { classify, paysBill } from '../js/classify.js';
import { parseBac, parseDavibank, parseBancoNacional, validRate } from '../js/rates.js';
import { priced, toDollars, toColones, rateOn, txMoney, minus, total } from '../js/money.js';
import { ticks, compact, foldParts, donut, pace, daily, monthly } from '../js/charts.js';
import { billsIn, changeFrom, endBefore, retarget, withoutRulesFor, monthBefore } from '../js/bills.js';
import { amount, grouped } from '../js/format.js';

const card = (type, amount, date = 'Dic 23, 2026, 10:43') =>
  `Comercio:\n\t TIENDA EJEMPLO \n Ciudad y país: San José, Costa Rica Fecha: ${date} MASTER: ************0000 Autorización: 1 Referencia: 2 Tipo de Transacción: ${type} Monto: ${amount}  ¿Tiene dudas?`;

test('compra con tarjeta', () => {
  assert.deepEqual(parseNotice(card('COMPRA', 'CRC 36,550.00')), { d: '2026-12-23', m: 'TIENDA EJEMPLO', a: 36550, cur: 'CRC', src: 'tarjeta' });
  assert.equal(parseNotice(card('COMPRA', 'USD 14.51', 'Set 4, 2026, 08:00')).d, '2026-09-04');
});
test('reversión resta', () => assert.equal(parseNotice(card('REVERSION', 'CRC 1,000.00')).a, -1000));
test('moneda desconocida no se registra', () => assert.equal(parseNotice(card('COMPRA', 'EUR 10.00')), null));

const sinpe = concept => `BAC le comunica que realizó una transferencia SINPE Móvil desde su cuenta: CR00 al teléfono 8******0 por un monto de 5,500.00 Colones con el número de referencia 1 por concepto de  ${concept}, la cual se aplicó  correctamente el 26/12/2026 a las 13:23.`;
test('SINPE Móvil', () => {
  assert.deepEqual(parseNotice(sinpe('Sin Descripcion')), { d: '2026-12-26', m: 'SINPE Móvil', a: 5500, cur: 'CRC', src: 'sinpe' });
  assert.equal(parseNotice(sinpe('corte_de_pelo')).m, 'SINPE Móvil: corte de pelo');
});
test('otros correos se ignoran', () => assert.equal(parseNotice('Su estado de cuenta está listo 01/12/2026'), null));

test('decodifica UTF-8 y latin1', () => {
  const part = (buf, charset) => ({ headers: [{ name: 'Content-Type', value: `text/html; charset=${charset}` }], body: { data: buf.toString('base64url') } });
  assert.equal(decodePart(part(Buffer.from('país ₡'), 'UTF-8')), 'país ₡');
  assert.equal(decodePart(part(Buffer.from('país', 'latin1'), 'iso-8859-1')), 'país');
});

test('clasificación', () => {
  const bills = [{ id: 'x', match: 'INTERNET' }, { id: 'y', near: [{ cur: 'USD', amt: 100 }] }];
  const tx = (m, o = {}) => ({ m, a: 1, cur: 'CRC', src: 'tarjeta', ...o });
  assert.deepEqual(classify(tx('INTERNET SA'), bills, {}), { cat: 'fijo' });
  assert.deepEqual(classify(tx('INTERNET SA'), bills, { 'INTERNET SA': 'personal' }), { cat: 'personal' });
  assert.deepEqual(classify(tx('POLLO RICO'), bills, {}), { cat: 'comida' });
  assert.deepEqual(classify(tx('POLLO RICO'), bills, { 'POLLO RICO': 'fijo:y' }), { cat: 'fijo', bill: 'y' });
  // Si ese fijo no aplica este mes, se clasifica como siempre.
  assert.deepEqual(classify(tx('POLLO RICO'), bills, { 'POLLO RICO': 'fijo:z' }), { cat: 'comida' });
  assert.deepEqual(classify(tx('SINPE Móvil', { src: 'sinpe' }), bills, {}), { cat: 'sinpe' });
  assert.deepEqual(classify(tx('ALGO RARO'), bills, {}), { cat: 'otros' });
  assert.ok(paysBill(bills[1], tx('T', { src: 'sinpe', cur: 'USD', a: 101.5 })));
  assert.ok(!paysBill(bills[1], tx('T', { src: 'sinpe', cur: 'USD', a: 103 })));
});

test('tasas', () => {
  const xml = '<countries><country><name>Panama</name><buyRateUSD>1.0</buyRateUSD><saleRateUSD>1.0</saleRateUSD></country><country>\n<name>Costa Rica</name><buyRateUSD>442.000000</buyRateUSD><saleRateUSD>456.000000</saleRateUSD></country></countries>';
  assert.deepEqual(parseBac(xml), { buy: 442, sell: 456 });
  assert.deepEqual(parseDavibank('Tipo de cambio Compra: ₡437,00 Venta: ₡455,00'), { buy: 437, sell: 455 });
  assert.deepEqual(parseBancoNacional('{"result":{"tipoCompraDolares":440,"tipoVentaDolares":454}}'), { buy: 440, sell: 454 });
  assert.equal(validRate(456, 442), null);
  assert.equal(validRate(undefined, 5), null);
});

test('colones y dólares', () => {
  assert.equal(toColones(800, 442), 353600);
  assert.equal(toDollars(100000, 442), 226.24);
  assert.equal(toDollars(100, 0), 0);
  // Lo escrito en dólares sigue la tasa; lo escrito en colones no cambia.
  assert.deepEqual(priced([{ amt: 1, usd: 100 }, { amt: 4500, usd: null }], 'amt', 450).map(x => x.money), [{ c: 45000, u: 100, set: 'u' }, { c: 4500, u: 10, set: 'c' }]);
  assert.deepEqual(minus({ c: 10, u: 5 }, { c: 3, u: 1 }, { c: 2, u: 1 }), { c: 5, u: 3 });
  assert.deepEqual(total([], x => x), { c: 0, u: 0 });
});

test('todos los módulos llevan versión', () => {
  const listed = readFileSync('index.html', 'utf8').match(/MODULES = \[(.*?)\]/)[1].match(/\w+/g);
  assert.deepEqual(listed, readdirSync('js').map(f => f.replace('.js', '')).sort());
});

test('cambio por fecha', () => {
  const days = { '2026-12-27': 442, '2026-12-30': 450 };
  assert.equal(rateOn(days, '2026-12-28', 460), 442);
  assert.equal(rateOn(days, '2026-12-30', 460), 450);
  assert.equal(rateOn(days, '2026-12-01', 460), 460);
  assert.equal(rateOn(undefined, '2026-12-01', 460), 460);
  // El cambio guardado manda sobre el actual.
  assert.deepEqual(txMoney({ a: 10, cur: 'USD', fx: 400 }, 460), { c: 4000, u: 10, set: 'u' });
  assert.deepEqual(txMoney({ a: 4000, cur: 'CRC', fx: 400 }, 460), { c: 4000, u: 10, set: 'c' });
  assert.deepEqual(txMoney({ a: 4600, cur: 'CRC' }, 460), { c: 4600, u: 10, set: 'c' });
});

test('montos escritos a mano', () => {
  const cases = { '1500': 1500, '1,500': 1500, '1.500': 1500, '1 209\u00a0174': 1209174, '12,50': 12.5, '12.5': 12.5, '1.234,56': 1234.56, '1,234.56': 1234.56, '442': 442, '-1000': -1000, '-0.50': -0.5, '': 0, 'abc': 0, '.5': 0.5 };
  for (const [text, value] of Object.entries(cases)) assert.equal(amount(text), value, text);
  assert.equal(grouped(1209174.4), '1\u00a0209\u00a0174');
  assert.equal(amount(grouped(-49900)), -49900);
});

test('gráficos', () => {
  assert.deepEqual(ticks(710000), [0, 200000, 400000, 600000, 800000]);
  assert.deepEqual(ticks(100), [0, 25, 50, 75, 100]);
  assert.equal(compact(1500000), '1,5 M');
  assert.equal(compact(200000), '200 mil');
  const m = c => ({ c, u: c / 450 }), part = (name, slot, c) => ({ name, slot, value: m(c) });
  const parts = foldParts([1, 2, 3, 4, 5, 6, 7, 8].map(i => part(`c${i}`, i, i * 100)).concat(part('Otros', 0, 50), part('nada', 0, -20)));
  assert.deepEqual(parts.map(p => p.name), ['c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'Otros']);
  assert.equal(parts.at(-1).value.c, 350);
  assert.equal(donut('x', []), '');
  assert.equal(daily('x', [m(0)], 31, 'enero'), '');
  const month = { label: 'ene', name: 'enero', fixed: m(0), variable: m(-5), all: m(-5), income: m(1000) };
  const html = [donut('x', [part('<b>', 1, 5)]), pace('x', [m(0)], 31, m(0), 'enero'), pace('x', [m(5), m(-9)], 28, m(100), 'febrero'), daily('x', [m(5), m(-3)], 31, 'enero'), monthly('x', [month])].join('');
  assert.doesNotMatch(html, /NaN|undefined|Infinity|<b>/);
});

test('fijos por mes', () => {
  assert.equal(monthBefore('2027-01'), '2026-12');
  const first = '2026-12', at = (b, m) => billsIn([b], m)[0]?.amt;
  let b = { id: 'a', amt: 100, near: [{ cur: 'CRC', amt: 100 }] };
  // En el primer mes no hay historia que conservar.
  assert.deepEqual(changeFrom(b, '2026-12', { amt: 100 }, first), {});
  assert.equal(changeFrom(b, '2026-12', { amt: 120 }, first).past, undefined);
  b = { ...b, ...changeFrom(b, '2027-02', { amt: 200, near: retarget(b.near, { cur: 'CRC', amt: 100 }, { cur: 'CRC', amt: 200 }) }, first) };
  assert.deepEqual(['2026-12', '2027-01', '2027-02', '2027-09'].map(m => at(b, m)), [100, 100, 200, 200]);
  assert.equal(billsIn([b], '2027-01')[0].near[0].amt, 100);
  assert.equal(billsIn([b], '2027-02')[0].near[0].amt, 200);
  b = { ...b, ...changeFrom(b, '2027-02', { amt: 250 }, first) };
  assert.equal(b.past.length, 1);
  b = { ...b, ...changeFrom(b, '2027-01', { amt: 150 }, first) };
  assert.deepEqual(['2026-12', '2027-01', '2027-02'].map(m => at(b, m)), [100, 150, 250]);
  assert.deepEqual(endBefore(b, '2027-03', first), { until: '2027-02' });
  assert.equal(at({ ...b, until: '2027-02' }, '2027-03'), undefined);
  assert.equal(endBefore({ from: '2027-03' }, '2027-03', first), null);
  assert.equal(endBefore({}, '2026-12', first), null);
  assert.deepEqual(withoutRulesFor({ 'DLC*STAR NET': 'x', OTRO: 'y' }, 'star'), { OTRO: 'y' });
});
