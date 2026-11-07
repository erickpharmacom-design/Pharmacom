// Leitura dos extratos (RN-14): OFX (InfinitePay e a maioria dos bancos) e o CSV do Mercado Pago.
// Lógica pura. Cada linha ganha uma chave estável: reimportar o mesmo período não duplica.

export type StatementFormat = 'ofx' | 'mercadopago_csv';

export interface ParsedLine {
  external_key: string;
  /** Instante em UTC (ISO). */
  posted_at: string;
  has_time: boolean;
  /** Positivo = entrada, negativo = saída. */
  amount: number;
  description: string;
  memo: string | null;
  bank_ref: string | null;
  balance_after: number | null;
}

export interface ParsedStatement {
  format: StatementFormat;
  period_start: string;
  period_end: string;
  opening_balance: number | null;
  closing_balance: number | null;
  lines: ParsedLine[];
}

export class StatementParseError extends Error {}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** UTF-8 quando válido; senão Windows-1252 (o OFX diz 1252, mas a InfinitePay manda UTF-8). */
export function decodeStatement(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  return text.replace(/^﻿/, '');
}

/** Hora local de Brasília → ISO em UTC (Brasília é UTC−3, sem horário de verão desde 2019). */
const saoPauloToIso = (date: string, time = '12:00:00') => new Date(`${date}T${time}-03:00`).toISOString();

const SP_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Dia em Brasília de um instante ISO. */
export const spDay = (iso: string) => SP_DAY.format(new Date(iso));

const tag = (block: string, name: string) => {
  const match = new RegExp(`<${name}>([^<\\r\\n]*)`, 'i').exec(block);
  return match ? match[1].trim() : null;
};

/** 20261107122701[-3:BRT] → instante; sem fuso, é hora de Brasília. */
function ofxDate(value: string): { iso: string; hasTime: boolean } {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?(?:\.\d+)?(?:\[([+-]?\d+(?:\.\d+)?)(?::[^\]]*)?\])?/.exec(value);
  if (!match) throw new StatementParseError(`Data inválida no OFX: ${value}`);
  const [, y, m, d, hh, mm, ss, offset] = match;
  const date = `${y}-${m}-${d}`;
  if (!hh) return { iso: saoPauloToIso(date), hasTime: false };
  const time = `${hh}:${mm ?? '00'}:${ss ?? '00'}`;
  if (offset === undefined) return { iso: saoPauloToIso(date, time), hasTime: true };
  const hours = Number(offset);
  const sign = hours < 0 ? '-' : '+';
  const abs = Math.abs(hours);
  const tz = `${sign}${String(Math.floor(abs)).padStart(2, '0')}:${String(Math.round((abs % 1) * 60)).padStart(2, '0')}`;
  return { iso: new Date(`${date}T${time}${tz}`).toISOString(), hasTime: true };
}

/** "1.234,56" ou "1234.56" → número. */
const ofxAmount = (value: string) => {
  const clean = value.replace(/\s/g, '');
  const normalized = clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean;
  const amount = Number(normalized);
  if (!Number.isFinite(amount)) throw new StatementParseError(`Valor inválido no OFX: ${value}`);
  return round2(amount);
};

export function parseOfx(text: string): ParsedStatement {
  const blocks = text.match(/<STMTTRN>[\s\S]*?(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi) ?? [];
  if (!blocks.length) throw new StatementParseError('Nenhum lançamento encontrado no OFX.');
  const lines: ParsedLine[] = [];
  for (const block of blocks) {
    const posted = tag(block, 'DTPOSTED');
    const amount = tag(block, 'TRNAMT');
    if (!posted || !amount) continue;
    const value = ofxAmount(amount);
    if (value === 0) continue;
    const { iso, hasTime } = ofxDate(posted);
    const fitid = tag(block, 'FITID');
    const name = tag(block, 'NAME') ?? tag(block, 'PAYEE') ?? '';
    const memo = tag(block, 'MEMO');
    lines.push({
      // Sem FITID (raro), a chave sai do conteúdo da linha.
      external_key: fitid ? `ofx:${fitid}` : `ofx:${posted}:${value}:${name}:${memo ?? ''}`,
      posted_at: iso,
      has_time: hasTime,
      amount: value,
      description: (name || memo || 'Lançamento').slice(0, 300),
      memo: name && memo ? memo.slice(0, 300) : null,
      bank_ref: fitid,
      balance_after: null,
    });
  }
  if (!lines.length) throw new StatementParseError('Nenhum lançamento com valor no OFX.');
  const days = lines.map((line) => spDay(line.posted_at)).sort();
  const start = tag(text, 'DTSTART');
  const end = tag(text, 'DTEND');
  return {
    format: 'ofx',
    period_start: start ? spDay(ofxDate(start).iso) : days[0],
    period_end: end ? spDay(ofxDate(end).iso) : days[days.length - 1],
    // O saldo do OFX (LEDGERBAL) não é confiável: a InfinitePay manda 0.
    opening_balance: null,
    closing_balance: null,
    lines,
  };
}

/** "1.234,56" / "-27.101,11" → número. */
const brAmount = (value: string) => {
  const amount = Number(value.trim().replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(amount)) throw new StatementParseError(`Valor inválido no CSV: ${value}`);
  return round2(amount);
};

/** "31-10-2026" → "2026-10-31". */
const brDate = (value: string) => {
  const match = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(value.trim());
  if (!match) throw new StatementParseError(`Data inválida no CSV: ${value}`);
  return `${match[3]}-${match[2]}-${match[1]}`;
};

/** CSV "account_statement" do Mercado Pago: resumo do período e uma linha por lançamento, com o saldo depois dela. */
export function parseMercadoPagoCsv(text: string): ParsedStatement {
  const rows = text.split(/\r?\n/).map((line) => line.trim());
  const summaryAt = rows.findIndex((line) => line.toUpperCase().startsWith('INITIAL_BALANCE;'));
  const headerAt = rows.findIndex((line) => line.toUpperCase().startsWith('RELEASE_DATE;'));
  if (summaryAt < 0 || headerAt < 0) throw new StatementParseError('Não parece o extrato do Mercado Pago (account_statement).');
  const [opening, , , closing] = rows[summaryAt + 1].split(';');
  const header = rows[headerAt].toUpperCase().split(';');
  const col = (name: string) => {
    const index = header.indexOf(name);
    if (index < 0) throw new StatementParseError(`Coluna ${name} não encontrada no CSV.`);
    return index;
  };
  const [dateCol, typeCol, refCol, amountCol, balanceCol] = ['RELEASE_DATE', 'TRANSACTION_TYPE', 'REFERENCE_ID', 'TRANSACTION_NET_AMOUNT', 'PARTIAL_BALANCE'].map(col);

  const lines: ParsedLine[] = [];
  for (const row of rows.slice(headerAt + 1)) {
    if (!row) continue;
    const cells = row.split(';');
    const amount = brAmount(cells[amountCol]);
    if (amount === 0) continue;
    const date = brDate(cells[dateCol]);
    const ref = cells[refCol]?.trim() || null;
    const balance = brAmount(cells[balanceCol]);
    lines.push({
      // O REFERENCE_ID se repete (pagamento e a devolução dele); com data, valor e saldo depois, a linha é única.
      external_key: `mp:${ref ?? ''}:${date}:${amount}:${balance}`,
      posted_at: saoPauloToIso(date),
      has_time: false,
      amount,
      description: cells[typeCol].trim().replace(/\s+/g, ' ').slice(0, 300) || 'Lançamento',
      memo: null,
      bank_ref: ref,
      balance_after: balance,
    });
  }
  if (!lines.length) throw new StatementParseError('Nenhum lançamento no CSV.');
  const days = lines.map((line) => spDay(line.posted_at)).sort();
  return {
    format: 'mercadopago_csv',
    period_start: days[0],
    period_end: days[days.length - 1],
    opening_balance: brAmount(opening),
    closing_balance: brAmount(closing),
    lines,
  };
}

/** Descobre o formato pelo conteúdo (o nome do arquivo varia). */
export function parseStatement(text: string): ParsedStatement {
  if (/<OFX>/i.test(text) || /^OFXHEADER:/m.test(text)) return parseOfx(text);
  if (/^\s*INITIAL_BALANCE;/im.test(text)) return parseMercadoPagoCsv(text);
  throw new StatementParseError('Formato não reconhecido. Envie o OFX do banco ou o CSV do extrato do Mercado Pago.');
}
