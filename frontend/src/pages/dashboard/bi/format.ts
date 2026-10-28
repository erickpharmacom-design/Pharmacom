// Formatação e datas do dashboard (sempre no fuso local: toISOString viraria o dia depois das 21h).

export const MONTH_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const MONTH_LONG = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'
];

export const localIso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export const parseIso = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`);

/** "2026-10" → "out" / "outubro". */
export const monthName = (yyyyMm: string, long = false) => {
  const match = /^(\d{4})-(\d{2})/.exec(yyyyMm);
  if (!match) return yyyyMm;
  const index = Number(match[2]) - 1;
  return (long ? MONTH_LONG : MONTH_SHORT)[index] ?? yyyyMm;
};

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const brl = (value: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);

/** R$ 112,6 mil · R$ 1,2 mi (abaixo de 10 mil mostra o valor inteiro). */
export const brlCompact = (value: number) => {
  const abs = Math.abs(value);
  if (abs < 10_000) {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(value);
  }
  const [divisor, suffix] = abs >= 1_000_000 ? [1_000_000, 'mi'] : [1_000, 'mil'];
  const scaled = (value / divisor).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  return `R$ ${scaled} ${suffix}`;
};

export const pct = (value: number | null | undefined, digits = 1) =>
  value === null || value === undefined || !Number.isFinite(value)
    ? '—'
    : `${value.toLocaleString('pt-BR', { maximumFractionDigits: digits })}%`;

export const num = (value: number | null | undefined, digits = 0) =>
  value === null || value === undefined || !Number.isFinite(value)
    ? '—'
    : value.toLocaleString('pt-BR', { maximumFractionDigits: digits });

/** Variação percentual; null quando não há base para comparar. */
export const changePct = (current: number, previous: number | null | undefined) =>
  previous === null || previous === undefined || previous === 0 ? null : ((current - previous) / previous) * 100;

export const share = (part: number, total: number) => (total > 0 ? (part / total) * 100 : 0);

export const dayMonth = (iso: string) => {
  const date = parseIso(iso);
  return `${date.getDate()} de ${MONTH_SHORT[date.getMonth()]}`;
};
