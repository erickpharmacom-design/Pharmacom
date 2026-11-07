import { useState } from 'react';
import clsx from 'clsx';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FileArchive, FileSpreadsheet, FileText } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { GLASS_CARD } from '@/styles/glass';
import { downloadAccountingAttachments, getAccountingExport, saveBlob } from '@/services/finance-reports.service';
import { MonthField } from './ExpenseDialogs';
import { buildDrePdf, downloadAccountingExcel, DRE_LINES, monthTitle } from './accountingExport';

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const previousMonth = () => {
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

/** Exportação mensal para o contador (RN-120, RN-121): Excel, PDF da DRE e comprovantes. */
const AccountingExportPage = () => {
  const [month, setMonth] = useState(previousMonth);
  const [busy, setBusy] = useState<'excel' | 'pdf' | 'zip' | null>(null);
  const query = useQuery({ queryKey: ['finance', 'accounting-export', month], queryFn: () => getAccountingExport(month), placeholderData: keepPreviousData });
  const data = query.data?.month === month ? query.data : undefined;

  const run = async (kind: 'excel' | 'pdf' | 'zip', action: () => Promise<void>, success: string) => {
    setBusy(kind);
    try {
      await action();
      toast.success(success);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível gerar o arquivo.');
    } finally {
      setBusy(null);
    }
  };

  const revenue = data?.revenues.reduce((sum, row) => sum + row.gross, 0) ?? 0;
  const expenses = data?.expenses.reduce((sum, row) => sum + row.amount, 0) ?? 0;
  const dreGross = Number(data?.dre?.gross_revenue ?? 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Exportação para o contador"
        description="Receitas, despesas, DRE e comprovantes do mês"
        action={
          <div className="w-44">
            <MonthField value={month} onChange={setMonth} />
          </div>
        }
      />

      {query.isPending && !data ? (
        <div className={clsx('h-48 animate-pulse', GLASS_CARD)} />
      ) : !data ? (
        <EmptyState
          title="Não foi possível montar a exportação"
          description={query.error instanceof Error ? query.error.message : undefined}
          action={<Button onClick={() => void query.refetch()}>Tentar de novo</Button>}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className={clsx('p-4', GLASS_CARD)}>
              <span className="block text-[12.5px] text-text-muted">Receitas (pedidos recebidos)</span>
              <span className="mt-1 block text-[20px] font-semibold tabular-nums text-text-primary">{brl(revenue)}</span>
              <span className="text-[12.5px] text-text-secondary">{data.revenues.length} pedidos</span>
            </div>
            <div className={clsx('p-4', GLASS_CARD)}>
              <span className="block text-[12.5px] text-text-muted">Despesas lançadas na competência</span>
              <span className="mt-1 block text-[20px] font-semibold tabular-nums text-text-primary">{brl(expenses)}</span>
              <span className="text-[12.5px] text-text-secondary">{data.expenses.length} lançamentos · {data.attachments} comprovantes</span>
            </div>
            <div className={clsx('p-4', GLASS_CARD)}>
              <span className="block text-[12.5px] text-text-muted">Resultado gerencial</span>
              <span className={clsx('mt-1 block text-[20px] font-semibold tabular-nums', Number(data.dre?.result ?? 0) < 0 ? 'text-danger' : 'text-text-primary')}>
                {brl(Number(data.dre?.result ?? 0))}
              </span>
              <span className="text-[12.5px] text-text-secondary">{data.dre?.tax_source === 'das' ? 'Com DAS lançado' : 'Impostos estimados pela alíquota'}</span>
            </div>
          </div>
          {Math.abs(revenue - dreGross) > 0.05 && (
            <p className="rounded-xl bg-warn/10 px-4 py-2.5 text-[13px] text-warn">A receita da planilha ({brl(revenue)}) não bateu com a da DRE ({brl(dreGross)}).</p>
          )}

          <section className={clsx('p-4 sm:p-5', GLASS_CARD)}>
            <h3 className="text-[15px] font-semibold text-text-primary">Arquivos de {monthTitle(month)}</h3>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <Button variant="primary" disabled={busy !== null} onClick={() => void run('excel', () => downloadAccountingExcel(data), 'Planilha gerada.')}>
                <FileSpreadsheet className="h-4 w-4" /> {busy === 'excel' ? 'Gerando…' : 'Excel (receitas, despesas e DRE)'}
              </Button>
              <Button
                disabled={busy !== null}
                onClick={() => void run('pdf', async () => saveBlob(await buildDrePdf(data), `dre-${month}.pdf`), 'PDF da DRE gerado.')}
              >
                <FileText className="h-4 w-4" /> {busy === 'pdf' ? 'Gerando…' : 'PDF da DRE'}
              </Button>
              <Button
                disabled={busy !== null || data.attachments === 0}
                onClick={() =>
                  void run(
                    'zip',
                    async () => {
                      const file = await downloadAccountingAttachments(month);
                      saveBlob(file.blob, file.fileName);
                    },
                    'Comprovantes baixados.'
                  )
                }
              >
                <FileArchive className="h-4 w-4" /> {busy === 'zip' ? 'Compactando…' : data.attachments ? `Comprovantes (${data.attachments})` : 'Sem comprovantes'}
              </Button>
            </div>
            <p className="mt-3 text-[12.5px] text-text-muted">
              Despesas pela competência do mês (inclui pagamentos a parceiros). Compras de estoque aparecem nas despesas, mas não entram na DRE.
            </p>
          </section>

          <section className={clsx('p-4 sm:p-5', GLASS_CARD)}>
            <h3 className="text-[15px] font-semibold text-text-primary">Prévia da DRE</h3>
            <dl className="mt-3 divide-y divide-white/[0.06] text-[13.5px]">
              {DRE_LINES.map((line) => {
                const value = line.sign * Number(data.dre?.[line.key] ?? 0);
                return (
                  <div key={line.key} className="flex justify-between gap-3 py-1.5">
                    <dt className={clsx(line.strong ? 'font-semibold text-text-primary' : 'text-text-secondary', line.indent && 'pl-4')}>
                      {line.sign < 0 ? '(−) ' : ''}
                      {line.label}
                    </dt>
                    <dd className={clsx('tabular-nums', line.strong ? 'font-semibold text-text-primary' : 'text-text-secondary', value < 0 && line.strong && 'text-danger')}>{brl(value)}</dd>
                  </div>
                );
              })}
            </dl>
          </section>
        </>
      )}
    </div>
  );
};

export default AccountingExportPage;
