export const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export const pad = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());

export const num = s => {
  const n = parseFloat(String(s).replace(/[^\d.-]/g, ''));
  return isFinite(n) ? n : 0;
};

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const two = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
export const colones = n => '₡' + Math.round(n).toLocaleString('es-CR');
export const rate = n => '₡' + n.toLocaleString('es-CR', two);
export const dollars = n => '$' + n.toLocaleString('en-US', two);
