// Resultado dos parceiros quebrado por dia, semana (segunda a domingo) ou mês dentro do período.
// Lógica pura (sem imports de runtime), testada em tests/partnerBuckets.test.mjs.

export type Granularity = 'day' | 'week' | 'month';

export interface BucketSale {
  /** AAAA-MM-DD (ou ISO; vale o dia). */
  date: string;
  amount: number;
}

export interface BucketLead {
  date: string;
  phone: string;
}

export interface PartnerBucket {
  key: string;
  label: string;
  startDate: string;
  endDate: string;
  revenue: number;
  acquisitions: number;
  leads: number;
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const pad = (value: number) => String(value).padStart(2, '0');
const iso = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const parse = (day: string) => new Date(`${day.slice(0, 10)}T00:00:00`);
const dm = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

const bucketStart = (day: string, granularity: Granularity) => {
  if (granularity === 'day') return day;
  const date = parse(day);
  if (granularity === 'month') return iso(new Date(date.getFullYear(), date.getMonth(), 1));
  const back = (date.getDay() + 6) % 7; // segunda = 0
  return iso(new Date(date.getFullYear(), date.getMonth(), date.getDate() - back));
};

const nextStart = (start: string, granularity: Granularity) => {
  const date = parse(start);
  if (granularity === 'day') return iso(new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1));
  if (granularity === 'week') return iso(new Date(date.getFullYear(), date.getMonth(), date.getDate() + 7));
  return iso(new Date(date.getFullYear(), date.getMonth() + 1, 1));
};

const previousDay = (day: string) => {
  const date = parse(day);
  return iso(new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1));
};

/** Faixas do período (a primeira e a última cortadas nas pontas), da mais recente para a mais antiga. */
export const bucketPartnerResults = (
  sales: BucketSale[],
  leads: BucketLead[],
  startDate: string,
  endDate: string,
  granularity: Granularity
): PartnerBucket[] => {
  if (!startDate || !endDate || startDate > endDate) return [];
  const buckets = new Map<string, PartnerBucket & { phones: Set<string> }>();
  for (let start = bucketStart(startDate, granularity); start <= endDate; start = nextStart(start, granularity)) {
    const from = start < startDate ? startDate : start;
    const lastDay = previousDay(nextStart(start, granularity));
    const to = lastDay > endDate ? endDate : lastDay;
    const date = parse(start);
    const label =
      granularity === 'day'
        ? dm(from)
        : granularity === 'month'
          ? `${MONTHS[date.getMonth()]}/${String(date.getFullYear()).slice(2)}`
          : from === to ? dm(from) : `${dm(from)} – ${dm(to)}`;
    buckets.set(start, { key: start, label, startDate: from, endDate: to, revenue: 0, acquisitions: 0, leads: 0, phones: new Set() });
  }

  const inRange = (day: string) => Boolean(day) && day >= startDate && day <= endDate;
  for (const sale of sales) {
    const day = (sale.date ?? '').slice(0, 10);
    if (!inRange(day)) continue;
    const bucket = buckets.get(bucketStart(day, granularity));
    if (!bucket) continue;
    bucket.revenue = Math.round((bucket.revenue + (Number(sale.amount) || 0)) * 100) / 100;
    bucket.acquisitions += 1;
  }
  for (const lead of leads) {
    const day = (lead.date ?? '').slice(0, 10);
    if (!inRange(day)) continue;
    buckets.get(bucketStart(day, granularity))?.phones.add(lead.phone.replace(/\D/g, ''));
  }

  return Array.from(buckets.values())
    .map(({ phones, ...bucket }) => ({ ...bucket, leads: phones.size }))
    .reverse();
};

/** Granularidade que cabe no período: dias até ~1 mês, semanas até ~4 meses, depois meses. */
export const defaultGranularity = (startDate: string, endDate: string): Granularity => {
  const days = Math.round((parse(endDate).getTime() - parse(startDate).getTime()) / 86_400_000) + 1;
  if (days <= 31) return 'day';
  if (days <= 120) return 'week';
  return 'month';
};
