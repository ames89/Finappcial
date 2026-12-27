import { num, pad } from './format.js';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
const SENDER = /^notificacion(bac|es)@baccredomatic\.cr$/i;
const MONTH = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, set: 9, sep: 9, oct: 10, nov: 11, dic: 12 };

// Convierte el texto de un aviso del BAC en un gasto, o devuelve null si no lo es.
export function parseNotice(raw) {
  const s = raw.replace(/[|\s]+/g, ' ');
  const find = re => s.match(re) || [];

  const merchant = find(/Comercio: (.+?) Ciudad y pa/i)[1];
  if (merchant) {
    const date = find(/Fecha: (\w{3})\w*\.? (\d{1,2}), ?(\d{4})/i);
    const amount = find(/Monto: ([A-Z]{3}) ([\d,.]+)/);
    const type = find(/Tipo de Transacci\S+ (.+?) Monto/i)[1] || '';
    const month = MONTH[(date[1] || '').toLowerCase()];
    if (!month || !/^(CRC|USD)$/.test(amount[1] || '')) return null;
    return {
      d: `${date[3]}-${pad(month)}-${pad(date[2])}`,
      m: merchant,
      a: num(amount[2]) * (/REVERS|ANULA|DEVOL/i.test(type) ? -1 : 1),
      cur: amount[1],
      src: 'tarjeta',
    };
  }

  const amount = find(/por un monto de ([\d,.]+) (Colones|D\S*lares)/i);
  const date = find(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!amount[1] || !date[1] || !/realiz|debitando/i.test(s)) return null;
  const concept = (find(/por concepto de (.*?), la cual/i)[1] || '').replace(/_+/g, ' ').trim();
  return {
    d: `${date[3]}-${date[2]}-${date[1]}`,
    m: (/m\S+vil/i.test(s) ? 'SINPE Móvil' : 'Transferencia SINPE') + (concept && !/^sin.?desc/i.test(concept) ? `: ${concept}` : ''),
    a: num(amount[1]),
    cur: /col/i.test(amount[2]) ? 'CRC' : 'USD',
    src: 'sinpe',
  };
}

const header = (part, name) => part.headers?.find(h => h.name.toLowerCase() === name)?.value || '';

function findPart(part, mime) {
  if (part.mimeType === mime && part.body?.data) return part;
  for (const p of part.parts || []) {
    const hit = findPart(p, mime);
    if (hit) return hit;
  }
  return null;
}

export function decodePart(part) {
  const bytes = Uint8Array.from(atob(part.body.data.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const charset = header(part, 'content-type').match(/charset="?([\w-]+)/i)?.[1] || 'utf-8';
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

function messageText(payload) {
  const html = findPart(payload, 'text/html');
  if (html) return new DOMParser().parseFromString(decodePart(html), 'text/html').body.textContent;
  const plain = findPart(payload, 'text/plain');
  return plain ? decodePart(plain) : '';
}

// Lee los avisos desde una fecha. Llama a onTx(id, gasto) por cada gasto nuevo.
export async function readNotices({ get, since, known, onTx, onProgress }) {
  const query = `from:(NotificacionBAC@baccredomatic.cr OR notificaciones@baccredomatic.cr) after:${since.replace(/-/g, '/')}`;
  const ids = [];
  let pageToken = '';
  do {
    const page = await get(`${API}?${new URLSearchParams({ q: query, maxResults: 100, ...(pageToken && { pageToken }) })}`);
    ids.push(...(page.messages || []).map(m => m.id));
    pageToken = page.nextPageToken;
  } while (pageToken);

  const pending = ids.filter(id => !known(id));
  let read = 0, added = 0, unreadable = 0;
  const work = async () => {
    for (let id; (id = pending.shift());) {
      const { payload } = await get(`${API}/${id}?format=full`);
      const from = header(payload, 'from');
      const sender = from.match(/<([^>]+)>\s*$/)?.[1] || from.trim();
      const tx = SENDER.test(sender) ? parseNotice(messageText(payload)) : null;
      if (tx) { await onTx(id, tx); added++; } else unreadable++;
      onProgress(++read);
    }
  };
  const results = await Promise.allSettled([work(), work(), work(), work()]);
  const failed = results.find(r => r.status === 'rejected');
  if (failed) throw failed.reason;
  return { added, unreadable };
}
