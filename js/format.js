export const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export const pad = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());

export const num = s => {
  const n = parseFloat(String(s).replace(/[^\d.-]/g, ''));
  return isFinite(n) ? n : 0;
};

// Montos escritos por una persona. Acepta "1 500", "1,500", "1.500", "12,50" y "12.50":
// el último separador es decimal solo si le siguen una o dos cifras.
export const amount = s => {
  const text = String(s).replace(/[^\d.,-]/g, ''), decimals = text.match(/[.,](\d{1,2})$/)?.[1];
  const whole = (decimals ? text.slice(0, -decimals.length - 1) : text).replace(/[.,]/g, '');
  return Number(`${whole || 0}.${decimals || 0}`) || 0;
};

// Colones enteros con espacio de miles, para leerlos bien dentro de un campo.
export const grouped = n => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '\u00a0');

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const two = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
export const colones = n => '₡' + Math.round(n).toLocaleString('es-CR');
export const rate = n => '₡' + n.toLocaleString('es-CR', two);
export const dollars = n => '$' + n.toLocaleString('en-US', two);
