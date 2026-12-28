// Conversión con la tasa del presupuesto (colones por dólar).
export const toColones = (usd, fx) => Math.round(usd * fx);
export const toDollars = (crc, fx) => (fx > 0 ? Math.round(crc / fx * 100) / 100 : 0);

// Tasa guardada de una fecha: la de ese día o la última anterior. Sin historial, la actual.
export function rateOn(days, date, current) {
  const day = Object.keys(days || {}).filter(d => d <= date).sort().pop();
  return day ? days[day] : current;
}

/* Un monto en las dos monedas: { c: colones, u: dólares }. Los que alguien definió llevan set: 'c' o 'u'. */

// Cada gasto guarda su monto (a), su moneda (cur) y el cambio de su fecha (fx).
export const txMoney = (t, current) => {
  const fx = t.fx || current;
  return t.cur === 'USD' ? { c: t.a * fx, u: t.a, set: 'u' } : { c: t.a, u: t.a / fx, set: 'c' };
};

// Agrega money a cada renglón. Lo que se escribió en dólares (usd) sigue la tasa; lo escrito en colones queda fijo.
export const priced = (list, key, fx) => (list || []).map(x => ({ ...x, money: x.usd > 0 ? { c: toColones(x.usd, fx), u: x.usd, set: 'u' } : { c: x[key], u: x[key] / fx, set: 'c' } }));

export const plus = (...ms) => ({ c: ms.reduce((s, m) => s + m.c, 0), u: ms.reduce((s, m) => s + m.u, 0) });
export const minus = (a, ...ms) => plus(a, times(plus(...ms), -1));
export const times = (m, n) => ({ c: m.c * n, u: m.u * n });
export const total = (list, fn) => plus(...list.map(fn));
