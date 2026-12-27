// Tasas del dólar, pedidas a cada banco desde el navegador (sin servidor).
// Si un banco no permite consultas desde otras páginas (CORS), el navegador
// las bloquea y la app usa la hoja de cálculo o el valor escrito a mano.

async function request(url) {
  const r = await fetch(url, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

const toNumber = x => parseFloat(String(x ?? '').trim().replace(',', '.'));

// Devuelve { buy, sell } o null si los números no tienen sentido.
export function validRate(buy, sell) {
  const b = toNumber(buy), s = toNumber(sell);
  return b > 200 && s >= b && s < 1500 ? { buy: b, sell: s } : null;
}

export function parseBac(xml) {
  const cr = xml.match(/<name>\s*Costa Rica\s*<\/name>([\s\S]*?)<\/country>/i)?.[1] || '';
  return validRate(cr.match(/<buyRateUSD>([^<]+)/i)?.[1], cr.match(/<saleRateUSD>([^<]+)/i)?.[1]);
}

export function parseDavibank(text) {
  const m = text.match(/Compra\D*(\d+(?:[.,]\d+)?)[\s\S]*?Venta\D*(\d+(?:[.,]\d+)?)/i);
  return validRate(m?.[1], m?.[2]);
}

export function parseBancoNacional(json) {
  const r = JSON.parse(json).result;
  return validRate(r?.tipoCompraDolares, r?.tipoVentaDolares);
}

const htmlText = html => {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return (doc.querySelector('footer') || doc.body).textContent;
};

const SOURCES = {
  bac: async () => parseBac(await request('https://www.sucursalelectronica.com/exchangerate/showXmlExchangeRate.do')),
  dav: async () => parseDavibank(htmlText(await request('https://www.davibank.cr'))),
  bn: async () => parseBancoNacional(await request('https://www.bncr.fi.cr/_hcms/api/tipo-cambio')),
};

// Devuelve { bac: { buy, sell } | null, ... }. Un banco que falla no afecta a los demás.
export async function readBanks() {
  const entries = await Promise.all(Object.entries(SOURCES).map(async ([id, read]) => {
    try {
      return [id, await read()];
    } catch (e) {
      console.warn(`Tasa de ${id}:`, e);
      return [id, null];
    }
  }));
  return Object.fromEntries(entries);
}

// Filas de la hoja: [banco, compra, venta].
export async function readSheet(get, sheet, banks) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheet.id)}/values/${encodeURIComponent(sheet.range)}?valueRenderOption=UNFORMATTED_VALUE`;
  const rows = (await get(url)).values || [];
  return Object.fromEntries(banks.map(b => {
    const row = rows.find(r => String(r[0] ?? '').toUpperCase().includes(b.match));
    return [b.id, row ? validRate(row[1], row[2]) : null];
  }));
}
