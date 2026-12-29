// Pagos fijos. Un fijo aplica desde `from` hasta `until` (AAAA-MM; sin valor, sin límite).
// Sus montos y su forma de reconocerlo pueden cambiar con el tiempo: `past` guarda los
// valores anteriores como [{ until, amt, usd, near, match }], del más viejo al más nuevo.
import { ruleKey } from './classify.js';

const FIELDS = ['amt', 'usd', 'near', 'match'];
const pick = x => ({ amt: x.amt, usd: x.usd || null, near: x.near || [], match: x.match || null });

export function monthBefore(m) {
  const [y, n] = m.split('-').map(Number);
  return n === 1 ? `${y - 1}-12` : `${y}-${String(n - 1).padStart(2, '0')}`;
}

export const appliesIn = (bill, m) => (!bill.from || bill.from <= m) && (!bill.until || bill.until >= m);

// Los fijos de un mes, con los valores que tenían ese mes.
export const billsIn = (bills, m) => bills.filter(b => appliesIn(b, m)).map(b => ({ ...b, ...pick(b.past?.find(p => p.until >= m) || b) }));

// Cambia valores desde el mes m en adelante y conserva los de los meses anteriores.
// first: primer mes con datos. Devuelve solo lo que hay que guardar.
export function changeFrom(bill, m, values, first) {
  const past = bill.past || [], current = past.find(p => p.until >= m), old = pick(current || bill), next = { ...old, ...values };
  if (JSON.stringify(old) === JSON.stringify(next)) return {};
  const before = monthBefore(m), start = bill.from > first ? bill.from : first;
  const kept = past.map(p => (p === current ? { until: p.until, ...next } : p));
  if (before >= start && !past.some(p => p.until === before)) kept.push({ until: before, ...old });
  kept.sort((a, b) => a.until.localeCompare(b.until));
  const changes = current ? {} : Object.fromEntries(FIELDS.map(k => [k, next[k]]));
  return kept.length ? { ...changes, past: kept } : changes;
}

// Quita un fijo desde el mes m. Devuelve { until } para conservar su historia, o null si no tiene y se puede borrar.
export function endBefore(bill, m, first) {
  const before = monthBefore(m), start = bill.from > first ? bill.from : first;
  return before >= start ? { until: before } : null;
}

// Si las transferencias se reconocían por el monto viejo, ahora se reconocen por el nuevo.
export const retarget = (near, from, to) => (near || []).map(n => (n.cur === from.cur && n.amt === from.amt ? to : n));

export const definedAmount = x => (x.usd > 0 ? { cur: 'USD', amt: x.usd } : { cur: 'CRC', amt: x.amt });

// Reglas aprendidas que impedirían reconocer un fijo por su comercio.
export const withoutRulesFor = (rules, match) => (match ? Object.fromEntries(Object.entries(rules).filter(([k]) => !k.includes(ruleKey(match)))) : rules);
export const withoutBill = (rules, id) => Object.fromEntries(Object.entries(rules).filter(([, v]) => v !== `fijo:${id}`));
