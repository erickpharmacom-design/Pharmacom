import type { Pool } from 'pg';
import type { DateRange } from './dashboard.repository.js';

// Análises que usam só dados que já existem (RN-102, RN-103, RN-105 de docs/financeiro/regras-de-negocio.md).
// O banco devolve os números crus; as regras de classificação ficam aqui, em funções puras testáveis.

const round2 = (value: number) => Math.round(value * 100) / 100;

// ── Resultado e CAC por parceiro (RN-102) ───────────────────────────────────

export interface PartnerResultRow {
  partner_id: number;
  name: string;
  profile_type: string;
  is_active: boolean;
  /** Vendas pagas atribuídas ao parceiro no período (valor da atribuição). */
  revenue: number;
  sales: number;
  /** Custo dos produtos dessas vendas (custo de cadastro do produto). */
  cmv: number;
  /** Pagamentos concluídos ao parceiro no período: dinheiro + produtos (permuta). */
  cost_cash: number;
  cost_products: number;
  /** Clientes cuja primeira compra paga foi a venda atribuída ao parceiro. */
  new_clients: number;
}

export interface PartnerResult extends PartnerResultRow {
  cost: number;
  /** Receita − CMV − custo do parceiro. */
  result: number;
  /** Resultado ÷ custo, em %; null quando o parceiro não teve custo no período. */
  return_pct: number | null;
  /** Custo ÷ clientes novos; null sem custo ou sem cliente novo. */
  cac: number | null;
}

export interface PartnerResultsTotals {
  revenue: number;
  cmv: number;
  cost: number;
  result: number;
  new_clients: number;
  return_pct: number | null;
  cac: number | null;
}

export interface PartnerResults {
  partners: PartnerResult[];
  by_type: Array<PartnerResultsTotals & { profile_type: string; partners: number }>;
  totals: PartnerResultsTotals;
}

const ratios = (result: number, cost: number, newClients: number) => ({
  return_pct: cost > 0 ? round2((result / cost) * 100) : null,
  cac: cost > 0 && newClients > 0 ? round2(cost / newClients) : null,
});

const sumTotals = (rows: PartnerResult[]): PartnerResultsTotals => {
  const revenue = round2(rows.reduce((sum, row) => sum + row.revenue, 0));
  const cmv = round2(rows.reduce((sum, row) => sum + row.cmv, 0));
  const cost = round2(rows.reduce((sum, row) => sum + row.cost, 0));
  const result = round2(rows.reduce((sum, row) => sum + row.result, 0));
  const newClients = rows.reduce((sum, row) => sum + row.new_clients, 0);
  return { revenue, cmv, cost, result, new_clients: newClients, ...ratios(result, cost, newClients) };
};

export function buildPartnerResults(rows: PartnerResultRow[]): PartnerResults {
  const partners = rows
    .map((row) => {
      const cost = round2(row.cost_cash + row.cost_products);
      const result = round2(row.revenue - row.cmv - cost);
      return { ...row, cost, result, ...ratios(result, cost, row.new_clients) };
    })
    .sort((left, right) => right.result - left.result || right.revenue - left.revenue);
  const types = [...new Set(partners.map((row) => row.profile_type))];
  return {
    partners,
    by_type: types.map((profileType) => {
      const ofType = partners.filter((row) => row.profile_type === profileType);
      return { profile_type: profileType, partners: ofType.length, ...sumTotals(ofType) };
    }),
    totals: sumTotals(partners),
  };
}

// ── Clientes por recência, frequência e valor (RN-103) ──────────────────────

export interface CustomerRow {
  client_id: number;
  name: string;
  phone: string | null;
  orders: number;
  revenue: number;
  /** Receita − CMV de todas as compras pagas. */
  profit: number;
  first_purchase: string;
  last_purchase: string;
  days_since_last: number;
}

export type RfmSegment = 'loyal' | 'promising' | 'new' | 'at_risk' | 'lost';

export interface CustomerRfm extends CustomerRow {
  r: number;
  f: number;
  m: number;
  segment: RfmSegment;
}

export const RFM_SEGMENT_ORDER: RfmSegment[] = ['loyal', 'promising', 'new', 'at_risk', 'lost'];

/** Nota de recência pelos dias desde a última compra (5 = comprou há pouco). */
export const recencyScore = (days: number) => (days <= 30 ? 5 : days <= 60 ? 4 : days <= 90 ? 3 : days <= 180 ? 2 : 1);

/** Nota de frequência pelo número de pedidos pagos. */
export const frequencyScore = (orders: number) => (orders >= 6 ? 5 : orders >= 4 ? 4 : orders >= 3 ? 3 : orders >= 2 ? 2 : 1);

/**
 * Segmento pelo tempo sem comprar e pelo número de pedidos:
 * até 60 dias: novo (1 pedido), promissor (2) ou fiel (3+); 61 a 180 dias: em risco; mais de 180: perdido.
 */
export const rfmSegment = (days: number, orders: number): RfmSegment => {
  if (days > 180) return 'lost';
  if (days > 60) return 'at_risk';
  if (orders >= 3) return 'loyal';
  if (orders === 2) return 'promising';
  return 'new';
};

export interface CustomerSegments {
  segments: Array<{ segment: RfmSegment; clients: number; revenue: number; profit: number }>;
  /** Em risco, quem mais gastou primeiro (para a ação comercial). */
  at_risk: CustomerRfm[];
  clients: number;
}

export function buildCustomerSegments(rows: CustomerRow[], atRiskLimit = 100): CustomerSegments {
  // Nota de valor por quintil da receita: 5 = os 20% que mais gastaram.
  const byRevenue = [...rows].sort((left, right) => left.revenue - right.revenue);
  const valueScore = new Map<number, number>();
  byRevenue.forEach((row, index) => valueScore.set(row.client_id, Math.min(5, Math.floor((index / byRevenue.length) * 5) + 1)));

  const scored: CustomerRfm[] = rows.map((row) => ({
    ...row,
    r: recencyScore(row.days_since_last),
    f: frequencyScore(row.orders),
    m: valueScore.get(row.client_id) ?? 1,
    segment: rfmSegment(row.days_since_last, row.orders),
  }));

  return {
    clients: scored.length,
    segments: RFM_SEGMENT_ORDER.map((segment) => {
      const ofSegment = scored.filter((row) => row.segment === segment);
      return {
        segment,
        clients: ofSegment.length,
        revenue: round2(ofSegment.reduce((sum, row) => sum + row.revenue, 0)),
        profit: round2(ofSegment.reduce((sum, row) => sum + row.profit, 0)),
      };
    }),
    at_risk: scored
      .filter((row) => row.segment === 'at_risk')
      .sort((left, right) => right.revenue - left.revenue)
      .slice(0, atRiskLimit),
  };
}

// ── Curva ABC (RN-105) ──────────────────────────────────────────────────────

export interface AbcProductRow {
  product_id: number;
  name: string;
  brand: string | null;
  units: number;
  revenue: number;
}

export type AbcClass = 'A' | 'B' | 'C';

export interface AbcProduct extends AbcProductRow {
  share_pct: number;
  /** Participação acumulada até este produto, em %. */
  cumulative_pct: number;
  abc: AbcClass;
}

export interface AbcCurve {
  start_date: string;
  end_date: string;
  revenue: number;
  products: AbcProduct[];
  classes: Array<{ abc: AbcClass; products: number; revenue: number; share_pct: number }>;
}

export const ABC_DAYS = 90;

/** A: até 80% da receita acumulada · B: até 95% · C: o resto. O produto que cruza a linha fica na classe de cima. */
export function buildAbcCurve(rows: AbcProductRow[], startDate: string, endDate: string): AbcCurve {
  const sorted = rows.filter((row) => row.revenue > 0).sort((left, right) => right.revenue - left.revenue);
  const total = sorted.reduce((sum, row) => sum + row.revenue, 0);
  let before = 0;
  const products = sorted.map((row) => {
    const beforePct = total > 0 ? (before / total) * 100 : 0;
    before += row.revenue;
    const abc: AbcClass = beforePct < 80 ? 'A' : beforePct < 95 ? 'B' : 'C';
    return {
      ...row,
      share_pct: round2((row.revenue / total) * 100),
      cumulative_pct: round2((before / total) * 100),
      abc,
    };
  });
  return {
    start_date: startDate,
    end_date: endDate,
    revenue: round2(total),
    products,
    classes: (['A', 'B', 'C'] as const).map((abc) => {
      const ofClass = products.filter((row) => row.abc === abc);
      const revenue = ofClass.reduce((sum, row) => sum + row.revenue, 0);
      return { abc, products: ofClass.length, revenue: round2(revenue), share_pct: total > 0 ? round2((revenue / total) * 100) : 0 };
    }),
  };
}

// ── Banco ───────────────────────────────────────────────────────────────────

export interface AnalyticsRepository {
  partnerResultRows(range: DateRange): Promise<PartnerResultRow[]>;
  customerRows(): Promise<CustomerRow[]>;
  abcProductRows(range: DateRange): Promise<AbcProductRow[]>;
}

// CMV pelo custo gravado no item (PEPS, RN-62); sem custo gravado, o do cadastro. Como na DRE.
const ORDER_CMV = `
  select soi.sale_order_id, sum(coalesce(soi.cmv_cost, soi.quantity * coalesce(pr.cost_price, 0))) as cmv
    from orders.sale_order_items soi
    left join catalog.products pr on pr.id = soi.product_id
   group by soi.sale_order_id`;

export function createPgAnalyticsRepository(db: Pick<Pool, 'query'>): AnalyticsRepository {
  return {
    async partnerResultRows({ startDate, endDate }) {
      const { rows } = await db.query<PartnerResultRow>(
        `with attributed as (
           -- Mesma base e data da "Receita atribuída" da aba (contacts.get_athlete_acquisition_sales).
           select distinct on (asa.sale_order_id)
                  asa.athlete_id, asa.sale_order_id, asa.client_id, asa.sale_amount
             from contacts.athlete_sale_attributions asa
             -- Só venda paga: fiado entra no resultado do parceiro quando recebido (RN-31).
             join orders.v_paid_sales vps on vps.sale_order_id = asa.sale_order_id
            where asa.sold_at::date between $1::date and $2::date
            order by asa.sale_order_id, asa.created_at desc
         ), first_sale as (
           select distinct on (ps.client_id) ps.client_id, ps.sale_order_id
             from orders.v_paid_sales ps
            order by ps.client_id, ps.sold_at, ps.sale_order_id
         ), order_cmv as (${ORDER_CMV}
         ), sales as (
           select a.athlete_id,
                  sum(a.sale_amount) as revenue,
                  count(*) as sales,
                  sum(coalesce(c.cmv, 0)) as cmv,
                  count(distinct a.client_id) filter (where fs.sale_order_id = a.sale_order_id) as new_clients
             from attributed a
             left join order_cmv c on c.sale_order_id = a.sale_order_id
             left join first_sale fs on fs.client_id = a.client_id
            group by a.athlete_id
         ), costs as (
           select pp.partner_id,
                  sum(pp.amount) filter (where pp.payment_type = 'cash') as cost_cash,
                  sum(pp.amount) filter (where pp.payment_type = 'product') as cost_products
             from contacts.partner_payments pp
            where pp.status = 'completed'
              and (pp.created_at at time zone 'America/Sao_Paulo')::date between $1::date and $2::date
            group by pp.partner_id
         )
         select a.id::int as partner_id,
                a.name,
                a.profile_type::text as profile_type,
                a.is_active,
                coalesce(s.revenue, 0)::float8 as revenue,
                coalesce(s.sales, 0)::int as sales,
                round(coalesce(s.cmv, 0), 2)::float8 as cmv,
                coalesce(c.cost_cash, 0)::float8 as cost_cash,
                coalesce(c.cost_products, 0)::float8 as cost_products,
                coalesce(s.new_clients, 0)::int as new_clients
           from contacts.athletes a
           left join sales s on s.athlete_id = a.id
           left join costs c on c.partner_id = a.id
          where s.athlete_id is not null or c.partner_id is not null or a.is_active`,
        [startDate, endDate],
      );
      return rows;
    },

    async customerRows() {
      const { rows } = await db.query<CustomerRow>(
        `with order_cmv as (${ORDER_CMV}
         ), per_client as (
           select ps.client_id,
                  count(*) as orders,
                  sum(coalesce(ps.total_amount, 0)) as revenue,
                  sum(coalesce(ps.total_amount, 0) - coalesce(c.cmv, 0)) as profit,
                  min(ps.sale_date) as first_purchase,
                  max(ps.sale_date) as last_purchase
             from orders.v_paid_sales ps
             left join order_cmv c on c.sale_order_id = ps.sale_order_id
            group by ps.client_id
         )
         select pc.client_id::int as client_id,
                coalesce(nullif(btrim(cl.full_name), ''), 'Cliente sem nome') as name,
                cl.phone,
                pc.orders::int as orders,
                round(pc.revenue, 2)::float8 as revenue,
                round(pc.profit, 2)::float8 as profit,
                to_char(pc.first_purchase, 'YYYY-MM-DD') as first_purchase,
                to_char(pc.last_purchase, 'YYYY-MM-DD') as last_purchase,
                ((now() at time zone 'America/Sao_Paulo')::date - pc.last_purchase)::int as days_since_last
           from per_client pc
           left join contacts.clients cl on cl.id = pc.client_id`,
      );
      return rows;
    },

    // Mesma receita por item do "Mais vendidos × estoque".
    async abcProductRows({ startDate, endDate }) {
      const { rows } = await db.query<AbcProductRow>(
        `select p.id::int as product_id,
                coalesce(p.public_name, p.short_name, p.name) as name,
                b.name as brand,
                sum(soi.quantity)::float8 as units,
                round(sum(coalesce(nullif(soi.total_amount, 0), soi.total_price)), 2)::float8 as revenue
           from orders.sale_order_items soi
           join orders.v_paid_sales ps on ps.sale_order_id = soi.sale_order_id
           join catalog.products p on p.id = soi.product_id
           left join catalog.brands b on b.id = p.brand_id
          where ps.sale_date between $1::date and $2::date
            and not p.is_service
          group by p.id, b.name`,
        [startDate, endDate],
      );
      return rows;
    },
  };
}
