// Clasificación por comercio. Las reglas que el usuario enseña van primero.
const CATEGORIES = [
  ['mercado', /PRICE ?SMART|WALMART|\bSUPER |MINIMARKET|CARNICERIA|AUTO ?MERCADO|MAS X MENOS|MXM|MAXI ?PALI|\bPALI\b/i],
  ['comida', /RESTAUR|MCDONALD|POLLO|TERIYAKI|PIZZ|BURGER|SODA |CAFE|HELADO|AREPA|UBER ?EATS|LICORERA/i],
  ['transporte', /MI GAS|PETROL|GASOLIN|SERVICENTRO|COMPASS|PARQ|TALLER|MOTORS|MULTA|UBER|PEAJE/i],
  ['casa', /FERRETERIA|\bEPA\b|PEQUENO MUNDO|BAZAR|CONSTRUPLAZA/i],
  ['salud', /DENT|BOTICA|FARMAC|VETERIN|HOSP|CLINIC/i],
  ['digital', /MICROSOFT|XBOX|OPENROUTER|ANTHROPIC|CLAUDE|KINDLE|NETFLIX|SPOTIFY|GOOGLE|APPLE|STEAM/i],
  ['personal', /AMAZON|TEMU|PAYPAL|TOYS|EKONO|LIBRERIA|ELECTRONICA|SHEIN/i],
];

export const ruleKey = merchant => merchant.toUpperCase().replace(/\s+/g, ' ').trim();

// Un gasto paga un fijo por comercio (match) o, si es transferencia, por monto
// (near: [{ cur, amt }], con 2% de margen).
export const paysBill = (bill, tx) =>
  Boolean(bill.match && tx.m.toUpperCase().includes(bill.match.toUpperCase())) ||
  (tx.src === 'sinpe' && (bill.near || []).some(n => n.cur === tx.cur && Math.abs(tx.a - n.amt) <= n.amt * 0.02));

export function classify(tx, bills, rules) {
  const learned = rules[ruleKey(tx.m)];
  if (learned) return learned;
  if (bills.some(b => paysBill(b, tx))) return 'fijo';
  if (tx.src === 'sinpe') return 'sinpe';
  return CATEGORIES.find(([, re]) => re.test(tx.m))?.[0] || 'otros';
}
