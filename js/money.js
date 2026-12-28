// Conversión con la tasa del presupuesto (colones por dólar).
export const toColones = (usd, fx) => Math.round(usd * fx);
export const toDollars = (crc, fx) => (fx > 0 ? Math.round(crc / fx * 100) / 100 : 0);

// Los montos que se escribieron en dólares (usd) recalculan sus colones con la tasa actual.
export const withDollars = (list, key, fx) => (list || []).map(x => (x.usd > 0 ? { ...x, [key]: toColones(x.usd, fx) } : x));

// Tasa guardada de una fecha: la de ese día o la última anterior. Sin historial, la actual.
export function rateOn(days, date, current) {
  const day = Object.keys(days || {}).filter(d => d <= date).sort().pop();
  return day ? days[day] : current;
}

// Cada gasto guarda su monto (a), su moneda (cur) y el cambio de su fecha (fx).
export const txColones = (t, current) => (t.cur === 'USD' ? t.a * (t.fx || current) : t.a);
export const txDollars = (t, current) => (t.cur === 'USD' ? t.a : toDollars(t.a, t.fx || current));
