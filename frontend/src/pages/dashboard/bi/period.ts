import { localIso, dayMonth, MONTH_SHORT } from './format';

export type PeriodPreset = 'today' | 'week' | '7d' | '30d' | 'month' | 'last_month' | 'custom';

export interface Period {
  preset: PeriodPreset;
  startDate: string;
  endDate: string;
}

export const PERIOD_PRESETS: { id: PeriodPreset; label: string }[] = [
  { id: 'today', label: 'Hoje' },
  { id: 'week', label: 'Esta semana' },
  { id: '7d', label: '7 dias' },
  { id: '30d', label: '30 dias' },
  { id: 'month', label: 'Este mês' },
  { id: 'last_month', label: 'Mês anterior' },
  { id: 'custom', label: 'Período' }
];

export const rangeForPreset = (preset: Exclude<PeriodPreset, 'custom'>, now = new Date()) => {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysAgo = (days: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - days);
  switch (preset) {
    case 'today':
      return { startDate: localIso(today), endDate: localIso(today) };
    case 'week':
      // Segunda a hoje.
      return { startDate: localIso(daysAgo((today.getDay() + 6) % 7)), endDate: localIso(today) };
    case '7d':
      return { startDate: localIso(daysAgo(6)), endDate: localIso(today) };
    case '30d':
      return { startDate: localIso(daysAgo(29)), endDate: localIso(today) };
    case 'month':
      return { startDate: localIso(new Date(today.getFullYear(), today.getMonth(), 1)), endDate: localIso(today) };
    case 'last_month':
      return {
        startDate: localIso(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
        endDate: localIso(new Date(today.getFullYear(), today.getMonth(), 0))
      };
  }
};

export const periodLabel = ({ startDate, endDate }: Pick<Period, 'startDate' | 'endDate'>) =>
  startDate === endDate ? dayMonth(startDate) : `${dayMonth(startDate)} – ${dayMonth(endDate)}`;

/**
 * Mesmo trecho do mês anterior (1 a N), para comparar períodos equivalentes enquanto o mês
 * corrente não terminou. Se o mês anterior for mais curto, para no último dia dele.
 */
export const previousMonthToDate = (now = new Date()) => {
  const day = now.getDate();
  const lastDayPrev = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
  const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const end = new Date(now.getFullYear(), now.getMonth() - 1, Math.min(day, lastDayPrev));
  return { startDate: localIso(start), endDate: localIso(end), label: `1–${end.getDate()} ${MONTH_SHORT[end.getMonth()]}` };
};

/** Últimos N meses completos + o mês atual (até hoje), para as séries mensais. */
export const lastMonthsRange = (months: number, now = new Date()) => ({
  startDate: localIso(new Date(now.getFullYear(), now.getMonth() - (months - 1), 1)),
  endDate: localIso(now)
});

/** Intervalo de mesmo tamanho imediatamente antes (ex.: 1–28 out → 3–30 set). */
export const previousPeriod = ({ startDate, endDate }: Pick<Period, 'startDate' | 'endDate'>) => {
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  const prevEnd = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1);
  const prevStart = new Date(prevEnd.getFullYear(), prevEnd.getMonth(), prevEnd.getDate() - (days - 1));
  return { startDate: localIso(prevStart), endDate: localIso(prevEnd) };
};

/** Um intervalo por mês, dos últimos N meses (o atual vai até hoje). */
export const monthlyRanges = (months: number, now = new Date()) =>
  Array.from({ length: months }, (_, index) => {
    const offset = months - 1 - index;
    const start = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const end = offset === 0 ? now : new Date(now.getFullYear(), now.getMonth() - offset + 1, 0);
    return { month: localIso(start).slice(0, 7), startDate: localIso(start), endDate: localIso(end), partial: offset === 0 };
  });
