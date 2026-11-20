import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import type { IncomeStatementRepository } from '../dashboard/income-statement.js';
import { sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import { date, READ_RATE_LIMIT, WRITE_RATE_LIMIT } from '../http/route-schemas.js';
import { addDays, addMonths, buildCashMonth, buildForecast, buildProjection, FORECAST_DAYS, monthEnd, runwayFor, type ForecastEvent } from './cash.js';
import type { ExpensesRepository } from './expenses.repository.js';
import { buildProfitability, paymentLabel } from './profitability.js';
import type { FinanceGoals, FinanceReportsRepository } from './reports.repository.js';
import { todayInSaoPaulo } from './sales.js';
import { buildZip, zipNames } from './zip.js';

export interface FinanceReportsRoutesOptions {
  repo: FinanceReportsRepository;
  incomeStatement: Pick<IncomeStatementRepository, 'incomeStatement'>;
  /** Gera os lançamentos futuros das recorrências antes da previsão. */
  expenses?: Pick<ExpensesRepository, 'ensureRecurrences'>;
  clientId: string;
  sessions: SessionValidator;
  now?: () => Date;
}

export interface FinanceAlert {
  key: string;
  label: string;
  detail: string;
  value: string;
  severity: 'danger' | 'warning';
  to: string;
}

const month = { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$' };
const pctField = { anyOf: [{ type: 'null' }, { type: 'number', minimum: -100, maximum: 100 }] };
const amountField = { anyOf: [{ type: 'null' }, { type: 'number', minimum: 0, maximum: 1_000_000_000 }] };
const bad = (reply: FastifyReply, message: string) => reply.code(400).send({ success: false, message });
const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (value: number) => `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const br = (iso: string) => iso.split('-').reverse().join('/');
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const monthShort = (yyyyMm: string) => `${MONTHS[Number(yyyyMm.slice(5, 7)) - 1]}/${yyyyMm.slice(2, 4)}`;

/** Limite do arquivo de comprovantes (o corpo vai em base64 no JSON). */
const MAX_ZIP_BYTES = 40 * 1024 * 1024;

export const financeReportsRoutes: FastifyPluginAsync<FinanceReportsRoutesOptions> = async (
  app,
  { repo, incomeStatement, expenses, clientId, sessions, now = () => new Date() },
) => {
  app.addHook('onRequest', requireClientId(clientId));
  app.addHook('preValidation', requireSession(sessions));

  const today = () => todayInSaoPaulo(now());

  /** Saldo de hoje, compromissos e caixa dia a dia (RN-81, RN-82). */
  const forecastFor = async (day: string, cashMin: number | null) => {
    if (expenses) await expenses.ensureRecurrences(day.slice(0, 7));
    const horizon = addDays(day, FORECAST_DAYS - 1);
    const [balance, receivables, payables] = await Promise.all([repo.balanceOn(day), repo.openReceivables(), repo.openExpenses(horizon)]);
    const overdueReceivables = receivables.filter((row) => row.due_date < day);
    const events: ForecastEvent[] = [
      ...receivables
        .filter((row) => row.due_date >= day)
        .map((row): ForecastEvent => ({ date: row.due_date, type: 'in', amount: row.open_amount, label: `Fiado · ${row.client_name ?? 'cliente'} (venda #${row.sale_order_id})` })),
      ...payables.map((row): ForecastEvent => ({ date: row.due_date, type: 'out', amount: row.remaining, label: row.is_estimate ? `${row.description} (estimado)` : row.description })),
    ];
    const receivableTotal = receivables.reduce((sum, row) => sum + row.open_amount, 0);
    const payableTotal = payables.reduce((sum, row) => sum + row.remaining, 0);
    return {
      balance,
      commitments: {
        receivables: Math.round(receivableTotal * 100) / 100,
        overdue_receivables: Math.round(overdueReceivables.reduce((sum, row) => sum + row.open_amount, 0) * 100) / 100,
        payables: Math.round(payableTotal * 100) / 100,
        overdue_payables: Math.round(payables.filter((row) => row.due_date < day).reduce((sum, row) => sum + row.remaining, 0) * 100) / 100,
        after: Math.round((balance + receivableTotal - payableTotal) * 100) / 100,
        horizon,
      },
      forecast: buildForecast(balance, day, events, cashMin),
    };
  };

  // RN-80 a RN-83: caixa do mês por conta e consolidado, mês a mês, compromissos, 91 dias e runway.
  app.post<{ Body: { month?: string } | undefined }>(
    '/finance/get_cash_overview',
    { config: READ_RATE_LIMIT, schema: { body: { type: 'object', properties: { month } } } },
    async (request, reply) => {
      const day = today();
      const current = day.slice(0, 7);
      const selected = request.body?.month && request.body.month <= current ? request.body.month : current;
      try {
        const goals = await repo.goals();
        const [accounts, flows, history, forecast] = await Promise.all([
          repo.cashAccounts(`${selected}-01`, monthEnd(selected)),
          repo.cashFlows(`${selected}-01`, monthEnd(selected)),
          repo.cashHistory(addMonths(current, -11), current),
          forecastFor(day, goals.cash_min),
        ]);
        return {
          success: true,
          today: day,
          month: selected,
          ...buildCashMonth(accounts, flows),
          history,
          ...forecast,
          runway: runwayFor(forecast.balance, history, current),
          goals: { cash_min: goals.cash_min, runway_min_months: goals.runway_min_months },
        };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // RN-84: 6 meses à frente em 3 cenários; o realizado não muda.
  app.post('/finance/get_projection', { config: READ_RATE_LIMIT }, async (_request, reply) => {
    const day = today();
    const current = day.slice(0, 7);
    try {
      const first = addMonths(current, 1);
      const last = addMonths(current, 6);
      if (expenses) await expenses.ensureRecurrences(current);
      const [settings, statement, future, balance] = await Promise.all([
        repo.projectionSettings(),
        incomeStatement.incomeStatement({ startDate: `${addMonths(current, -3)}-01`, endDate: monthEnd(addMonths(current, -1)) }),
        repo.futureExpenses(first, last),
        repo.balanceOn(day),
      ]);
      const totals = statement.totals;
      const gross = totals.gross_revenue;
      const share = (value: number) => (gross > 0 ? value / gross : 0);
      const base = {
        gross_revenue: Math.round((gross / 3) * 100) / 100,
        deductions_ratio: share(totals.refunds + totals.discounts),
        taxes_ratio: share(totals.taxes),
        cmv_ratio: share(totals.cmv + totals.cmv_extra),
        variable_ratio: share(totals.label_costs + totals.partner_payments),
      };
      return {
        success: true,
        today: day,
        settings,
        base: { ...base, months: [1, 2, 3].map((back) => addMonths(current, -back)).reverse() },
        start_cash: balance,
        scenarios: {
          pessimistic: buildProjection(base, future, settings.pessimistic_pct, balance),
          base: buildProjection(base, future, settings.base_pct, balance),
          optimistic: buildProjection(base, future, settings.optimistic_pct, balance),
        },
      };
    } catch (error) {
      return sendDbError(reply, error);
    }
  });

  app.post<{ Body: { pessimistic_pct: number; base_pct: number; optimistic_pct: number } }>(
    '/finance/save_projection_settings',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['pessimistic_pct', 'base_pct', 'optimistic_pct'],
          properties: {
            pessimistic_pct: { type: 'number', minimum: -100, maximum: 100 },
            base_pct: { type: 'number', minimum: -100, maximum: 100 },
            optimistic_pct: { type: 'number', minimum: -100, maximum: 100 },
          },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      if (!(body.pessimistic_pct <= body.base_pct && body.base_pct <= body.optimistic_pct)) {
        return bad(reply, 'O pessimista não pode passar do base, nem o base do otimista.');
      }
      try {
        await repo.saveProjectionSettings(body, request.sessionUserId!);
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // RN-110 e RN-111: metas começam em branco.
  app.post('/finance/get_finance_goals', { config: READ_RATE_LIMIT }, async (_request, reply) => {
    try {
      return { success: true, goals: await repo.goals() };
    } catch (error) {
      return sendDbError(reply, error);
    }
  });

  app.post<{ Body: FinanceGoals }>(
    '/finance/save_finance_goals',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          properties: {
            gross_margin_min: pctField,
            ebitda_margin_min: pctField,
            cash_min: amountField,
            runway_min_months: { anyOf: [{ type: 'null' }, { type: 'number', minimum: 0, maximum: 120 }] },
            cac_max: amountField,
            mer_min: { anyOf: [{ type: 'null' }, { type: 'number', minimum: 0, maximum: 1000 }] },
          },
        },
      },
    },
    async (request, reply) => {
      const body = request.body ?? {};
      try {
        await repo.saveGoals(
          {
            gross_margin_min: body.gross_margin_min ?? null,
            ebitda_margin_min: body.ebitda_margin_min ?? null,
            cash_min: body.cash_min ?? null,
            runway_min_months: body.runway_min_months ?? null,
            cac_max: body.cac_max ?? null,
            mer_min: body.mer_min ?? null,
          },
          request.sessionUserId!,
        );
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // RN-112: margem, CAC e MER do último mês fechado contra as metas (quem vê a DRE).
  app.post('/finance/get_result_alerts', { config: READ_RATE_LIMIT }, async (_request, reply) => {
    const current = today().slice(0, 7);
    const closed = addMonths(current, -1);
    try {
      const goals = await repo.goals();
      const alerts: FinanceAlert[] = [];
      const any = [goals.gross_margin_min, goals.ebitda_margin_min, goals.cac_max, goals.mer_min].some((value) => value !== null);
      if (any) {
        const statement = await incomeStatement.incomeStatement({ startDate: `${closed}-01`, endDate: monthEnd(closed) });
        const month = statement.months.find((row) => row.month === closed);
        if (month) {
          const label = monthShort(closed);
          if (goals.gross_margin_min !== null && month.gross_margin_pct !== null && month.gross_margin_pct < goals.gross_margin_min) {
            alerts.push({ key: `gross-margin:${closed}`, label: 'Margem bruta abaixo da meta', detail: `${label}: meta de ${pct(goals.gross_margin_min)}`, value: pct(month.gross_margin_pct), severity: 'warning', to: '/dashboard?aba=finance' });
          }
          if (goals.ebitda_margin_min !== null && month.ebitda_margin_pct !== null && month.ebitda_margin_pct < goals.ebitda_margin_min) {
            alerts.push({ key: `ebitda-margin:${closed}`, label: 'Margem EBITDA abaixo da meta', detail: `${label}: meta de ${pct(goals.ebitda_margin_min)}`, value: pct(month.ebitda_margin_pct), severity: 'warning', to: '/dashboard?aba=finance' });
          }
          if (goals.cac_max !== null && month.cac !== null && month.cac > goals.cac_max) {
            alerts.push({ key: `cac:${closed}`, label: 'CAC acima do limite', detail: `${label}: limite de ${brl(goals.cac_max)}`, value: brl(month.cac), severity: 'warning', to: '/dashboard?aba=finance' });
          }
          if (goals.mer_min !== null && month.mer !== null && month.mer < goals.mer_min) {
            alerts.push({ key: `mer:${closed}`, label: 'MER abaixo da meta', detail: `${label}: meta de ${goals.mer_min.toLocaleString('pt-BR')}`, value: month.mer.toLocaleString('pt-BR', { maximumFractionDigits: 2 }), severity: 'warning', to: '/dashboard?aba=finance' });
          }
        }
      }
      return { success: true, alerts };
    } catch (error) {
      return sendDbError(reply, error);
    }
  });

  // RN-112: caixa negativo, saldo previsto abaixo do mínimo e runway (só quem vê o caixa).
  app.post('/finance/get_cash_alerts', { config: READ_RATE_LIMIT }, async (_request, reply) => {
    const day = today();
    try {
      const goals = await repo.goals();
      const { balance, forecast } = await forecastFor(day, goals.cash_min);
      const alerts: FinanceAlert[] = [];
      if (balance < 0) {
        alerts.push({ key: `cash-negative:${day}`, label: 'Caixa negativo', detail: 'Saldo somado das contas ativas hoje', value: brl(balance), severity: 'danger', to: '/finance/cash' });
      } else if (forecast.negative_on) {
        alerts.push({ key: `cash-negative-forecast:${forecast.negative_on}`, label: 'Caixa fica negativo', detail: `Previsto para ${br(forecast.negative_on)}, com as despesas lançadas`, value: brl(forecast.min_balance), severity: 'danger', to: '/finance/cash' });
      }
      if (goals.cash_min !== null && forecast.below_min_on && forecast.min_balance >= 0) {
        alerts.push({ key: `cash-below-min:${forecast.below_min_on}`, label: 'Saldo previsto abaixo do mínimo', detail: `A partir de ${br(forecast.below_min_on)}; mínimo de ${brl(goals.cash_min)}`, value: brl(forecast.min_balance), severity: 'warning', to: '/finance/cash' });
      }
      if (goals.runway_min_months !== null) {
        const history = await repo.cashHistory(addMonths(day.slice(0, 7), -3), day.slice(0, 7));
        const runway = runwayFor(balance, history, day.slice(0, 7));
        if (runway.months !== null && runway.months < goals.runway_min_months) {
          alerts.push({ key: `runway:${day.slice(0, 7)}`, label: 'Runway abaixo do mínimo', detail: `Mínimo de ${goals.runway_min_months.toLocaleString('pt-BR')} meses`, value: `${runway.months.toLocaleString('pt-BR')} meses`, severity: 'warning', to: '/finance/cash' });
        }
      }
      return { success: true, alerts };
    } catch (error) {
      return sendDbError(reply, error);
    }
  });

  // RN-100 e RN-101: rentabilidade por produto, marca, pedido e forma de pagamento.
  app.post<{ Body: { start_date: string; end_date: string } }>(
    '/finance/get_profitability',
    {
      config: READ_RATE_LIMIT,
      schema: { body: { type: 'object', required: ['start_date', 'end_date'], properties: { start_date: date, end_date: date } } },
    },
    async (request, reply) => {
      const { start_date: startDate, end_date: endDate } = request.body;
      if (startDate > endDate) return bad(reply, 'Período inválido.');
      try {
        const [rows, statement] = await Promise.all([repo.profitabilityRows(startDate, endDate), incomeStatement.incomeStatement({ startDate, endDate })]);
        // Imposto efetivo de cada mês, como na DRE (DAS lançado ou alíquota).
        const taxRates = Object.fromEntries(
          statement.months.map((row) => {
            const base = row.gross_revenue - row.refunds - row.discounts;
            return [row.month, base > 0 ? row.taxes / base : 0];
          }),
        );
        const result = buildProfitability(rows.orders, rows.items, taxRates);
        return { success: true, ...result, orders: result.orders.slice(0, 5000), orders_count: result.orders.length, dre_gross_revenue: statement.totals.gross_revenue };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // RN-120: receitas, despesas e DRE do mês para o contador.
  app.post<{ Body: { month: string } }>(
    '/finance/get_accounting_export',
    { config: READ_RATE_LIMIT, schema: { body: { type: 'object', required: ['month'], properties: { month } } } },
    async (request, reply) => {
      const selected = request.body.month;
      try {
        const [revenues, expenseRows, statement] = await Promise.all([
          repo.exportRevenues(selected),
          repo.exportExpenses(selected),
          incomeStatement.incomeStatement({ startDate: `${selected}-01`, endDate: monthEnd(selected) }),
        ]);
        const dre = statement.months.find((row) => row.month === selected) ?? null;
        return {
          success: true,
          month: selected,
          revenues: revenues.map((row) => ({ ...row, payment_label: paymentLabel(row.payment_type) })),
          expenses: expenseRows,
          dre,
          attachments: expenseRows.reduce((sum, row) => sum + row.attachments, 0),
        };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { month: string } }>(
    '/finance/download_accounting_attachments',
    { config: READ_RATE_LIMIT, schema: { body: { type: 'object', required: ['month'], properties: { month } } } },
    async (request, reply) => {
      const selected = request.body.month;
      try {
        const files = await repo.exportAttachments(selected);
        if (files.length === 0) return reply.code(404).send({ success: false, message: 'Nenhum comprovante anexado nas despesas deste mês.' });
        const total = files.reduce((sum, file) => sum + file.content.length, 0);
        if (total > MAX_ZIP_BYTES) return bad(reply, 'Os comprovantes do mês passam de 40 MB. Baixe pela tela de Despesas.');
        const names = zipNames(files.map((file) => ({ prefix: `despesa-${file.expense_id}-`, file_name: file.file_name })));
        const zip = buildZip(files.map((file, index) => ({ name: names[index], content: file.content })));
        return { success: true, file_name: `comprovantes-${selected}.zip`, content_type: 'application/zip', content_base64: zip.toString('base64') };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );
};
