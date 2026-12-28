// Conversión con la tasa del presupuesto (colones por dólar).
export const toColones = (usd, fx) => Math.round(usd * fx);
export const toDollars = (crc, fx) => (fx > 0 ? Math.round(crc / fx * 100) / 100 : 0);

// Los montos que se escribieron en dólares (usd) recalculan sus colones con la tasa actual.
export const withDollars = (list, key, fx) => (list || []).map(x => (x.usd > 0 ? { ...x, [key]: toColones(x.usd, fx) } : x));
