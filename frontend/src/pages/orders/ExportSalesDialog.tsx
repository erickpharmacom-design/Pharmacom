import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { Check, Download, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import ModalShell from '@/components/ui/ModalShell';
import type { SaleOrderRecord } from '@/services/orders.service';
import { GLASS_CARD, GLASS_DIVIDER, MODAL_BG } from '@/styles/glass';
import { getTrackingStatusInfo, PAYMENT_LABEL } from '@/pages/dashboard/orderFormatting';
import {
  buildSalesSheet,
  columnsForMode,
  DEFAULT_COLUMNS,
  EXPORT_GROUPS,
  exportFileName,
  type ExportMode
} from './salesExport';

const STORAGE_KEY = 'pharmacom:sales-export:v1';
const NO_SELLER = '__none__';

interface Saved {
  mode: ExportMode;
  columns: string[];
}

const loadSaved = (): Saved => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<Saved>) : null;
    if (parsed && (parsed.mode === 'order' || parsed.mode === 'item') && Array.isArray(parsed.columns)) {
      return { mode: parsed.mode, columns: parsed.columns.filter((key): key is string => typeof key === 'string') };
    }
  } catch {
    // Armazenamento bloqueado: começa com o padrão.
  }
  return { mode: 'order', columns: DEFAULT_COLUMNS };
};

const save = (value: Saved) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Sem armazenamento: a escolha vale só agora.
  }
};

const MONEY_FORMAT = '"R$" #,##0.00';
const DATETIME_FORMAT = 'dd/mm/yyyy hh:mm';

const chipCls = (active: boolean) =>
  clsx(
    'inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[13px] transition-colors',
    active ? 'border-primary/40 bg-primary/[0.10] text-text-primary' : 'border-white/[0.08] text-text-secondary hover:border-white/[0.16] hover:text-text-primary'
  );

interface ExportSalesDialogProps {
  open: boolean;
  onClose: () => void;
  /** Pedidos como estão na tela (período, busca e filtro de etiqueta já aplicados). */
  orders: SaleOrderRecord[];
  startDate: string;
  endDate: string;
  periodLabel: string;
}

/** Exporta as vendas para .xlsx escolhendo o formato de linha, filtros e colunas. Sem dados pessoais além do nome. */
const ExportSalesDialog = ({ open, onClose, orders, startDate, endDate, periodLabel }: ExportSalesDialogProps) => {
  const [mode, setMode] = useState<ExportMode>(() => loadSaved().mode);
  const [columns, setColumns] = useState<Set<string>>(() => new Set(loadSaved().columns));
  const [payments, setPayments] = useState<Set<string>>(new Set());
  const [sellers, setSellers] = useState<Set<string>>(new Set());
  const [generating, setGenerating] = useState(false);

  const paymentOptions = useMemo(
    () => [...new Set(orders.map((order) => order.payment_type).filter(Boolean))].sort(),
    [orders]
  );
  const sellerOptions = useMemo(
    () => [...new Set(orders.map((order) => order.seller_name ?? NO_SELLER))].sort((a, b) => (a === NO_SELLER ? 1 : b === NO_SELLER ? -1 : a.localeCompare(b, 'pt-BR'))),
    [orders]
  );

  const selectedOrders = useMemo(
    () =>
      orders.filter(
        (order) =>
          (payments.size === 0 || payments.has(order.payment_type)) &&
          (sellers.size === 0 || sellers.has(order.seller_name ?? NO_SELLER))
      ),
    [orders, payments, sellers]
  );

  const available = columnsForMode(mode);
  const chosen = available.filter((column) => columns.has(column.key));
  const rowCount = mode === 'order' ? selectedOrders.length : selectedOrders.reduce((sum, order) => sum + Math.max(order.products.length, 1), 0);

  const toggle = (set: Set<string>, value: string) => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    return next;
  };

  const download = async () => {
    if (!chosen.length || !selectedOrders.length || generating) return;
    setGenerating(true);
    try {
      const sheet = buildSalesSheet(selectedOrders, mode, chosen.map((column) => column.key), {
        tracking: (status) => getTrackingStatusInfo(status).label
      });
      const cell = (value: unknown, kind: string, bold = false) => {
        const base = bold ? { fontWeight: 'bold' as const } : {};
        if (value === null || value === undefined || value === '') return null;
        if (value instanceof Date) return { ...base, value, type: Date, format: DATETIME_FORMAT };
        if (typeof value === 'number') {
          return { ...base, value, type: Number, ...(kind === 'money' ? { format: MONEY_FORMAT } : {}) };
        }
        return { ...base, value: String(value), type: String };
      };
      const data = [
        sheet.columns.map((column) => ({ value: column.label, fontWeight: 'bold' as const, backgroundColor: '#E8EEF7' })),
        ...sheet.rows.map((row) => row.map((value, index) => cell(value, sheet.columns[index].kind))),
        sheet.totals.map((value, index) => cell(value, sheet.columns[index].kind, true))
      ];
      // Só carrega a biblioteca quando alguém exporta.
      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      await writeXlsxFile(data, {
        sheet: 'Vendas',
        stickyRowsCount: 1,
        columns: sheet.columns.map((column) => ({ width: column.width }))
      }).toFile(exportFileName(startDate, endDate, mode));
      save({ mode, columns: [...columns] });
      toast.success('Planilha gerada', { description: `${rowCount} ${rowCount === 1 ? 'linha' : 'linhas'} · ${periodLabel}` });
      onClose();
    } catch (error) {
      toast.error('Não foi possível gerar a planilha', { description: error instanceof Error ? error.message : 'Tente novamente.' });
    } finally {
      setGenerating(false);
    }
  };

  return (
    <ModalShell open={open} onClose={onClose} title="Exportar planilha" panelClassName={`w-[min(720px,96vw)] ${MODAL_BG}`}>
      <div className="space-y-6">
        <p className="-mt-2 text-[13px] text-text-secondary">
          Vendas de {periodLabel}, com a busca e o filtro de etiqueta da tela. Do cliente vai só o nome.
        </p>

        <section className="space-y-2.5">
          <h3 className="text-[13px] font-medium text-text-primary">Cada linha da planilha</h3>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Formato das linhas">
            {(
              [
                { id: 'order', title: 'Um pedido por linha', hint: 'Valores do pedido (produtos, desconto, frete, total) e resumo dos produtos.' },
                { id: 'item', title: 'Um produto por linha', hint: 'Produto, marca, quantidade e preço. Pedido e cliente se repetem.' }
              ] as const
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={mode === option.id}
                onClick={() => setMode(option.id)}
                className={clsx(
                  'rounded-xl border px-4 py-3 text-left transition-colors',
                  mode === option.id ? 'border-primary/40 bg-primary/[0.08]' : 'border-white/[0.08] hover:border-white/[0.16]'
                )}
              >
                <span className="block text-[14px] font-medium text-text-primary">{option.title}</span>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-text-secondary">{option.hint}</span>
              </button>
            ))}
          </div>
        </section>

        {(paymentOptions.length > 1 || sellerOptions.length > 1) && (
          <section className="space-y-3">
            <h3 className="text-[13px] font-medium text-text-primary">Filtrar (nenhum marcado = todos)</h3>
            {paymentOptions.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 w-20 text-[12.5px] text-text-secondary">Pagamento</span>
                {paymentOptions.map((option) => (
                  <button key={option} type="button" aria-pressed={payments.has(option)} onClick={() => setPayments((set) => toggle(set, option))} className={chipCls(payments.has(option))}>
                    {PAYMENT_LABEL[option] ?? option}
                  </button>
                ))}
              </div>
            )}
            {sellerOptions.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 w-20 text-[12.5px] text-text-secondary">Vendedor</span>
                {sellerOptions.map((option) => (
                  <button key={option} type="button" aria-pressed={sellers.has(option)} onClick={() => setSellers((set) => toggle(set, option))} className={chipCls(sellers.has(option))}>
                    {option === NO_SELLER ? 'Sem vendedor' : option}
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[13px] font-medium text-text-primary">Colunas</h3>
            <div className="flex items-center gap-3 text-[12.5px]">
              <button type="button" onClick={() => setColumns((set) => new Set([...set, ...available.map((column) => column.key)]))} className="font-medium text-primary hover:underline">
                Marcar todas
              </button>
              <button
                type="button"
                onClick={() => setColumns((set) => new Set([...set].filter((key) => !available.some((column) => column.key === key))))}
                className="text-text-secondary hover:text-text-primary"
              >
                Desmarcar todas
              </button>
            </div>
          </div>
          <div className={clsx('grid gap-x-6 gap-y-4 p-4 sm:grid-cols-2', GLASS_CARD)}>
            {EXPORT_GROUPS.map((group) => {
              const items = available.filter((column) => column.group === group);
              if (!items.length) return null;
              return (
                <fieldset key={group} className="min-w-0">
                  <legend className="mb-1.5 text-[12px] font-medium uppercase tracking-wide text-text-muted">{group}</legend>
                  <div className="space-y-0.5">
                    {items.map((column) => {
                      const checked = columns.has(column.key);
                      return (
                        <label key={column.key} className="flex cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-1 text-[13.5px] text-text-primary hover:bg-white/[0.04]">
                          <input type="checkbox" className="sr-only" checked={checked} onChange={() => setColumns((set) => toggle(set, column.key))} />
                          <span
                            aria-hidden="true"
                            className={clsx(
                              'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                              checked ? 'border-primary bg-primary text-on-primary' : 'border-white/[0.2]'
                            )}
                          >
                            {checked && <Check className="h-3 w-3" strokeWidth={3} />}
                          </span>
                          {column.label}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              );
            })}
          </div>
          {mode === 'item' && (
            <p className="text-[12px] text-text-muted">Os valores do pedido (frete, desconto, total) ficam só no formato "um pedido por linha", para não somarem em dobro.</p>
          )}
        </section>

        <div className={clsx('flex flex-col-reverse gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between', GLASS_DIVIDER)}>
          <p className="text-[13px] tabular-nums text-text-secondary">
            {selectedOrders.length} {selectedOrders.length === 1 ? 'pedido' : 'pedidos'} · {rowCount} {rowCount === 1 ? 'linha' : 'linhas'} · {chosen.length}{' '}
            {chosen.length === 1 ? 'coluna' : 'colunas'}
          </p>
          <button
            type="button"
            onClick={() => void download()}
            disabled={!chosen.length || !selectedOrders.length || generating}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-on-primary transition hover:bg-primary-hover disabled:opacity-40"
          >
            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {generating ? 'Gerando…' : 'Baixar planilha (.xlsx)'}
          </button>
        </div>
      </div>
    </ModalShell>
  );
};

export default ExportSalesDialog;
