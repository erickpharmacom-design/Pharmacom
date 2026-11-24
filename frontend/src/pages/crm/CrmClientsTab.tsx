import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, FileSpreadsheet, FileText, Megaphone, SlidersHorizontal, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import SearchInput from '@/components/ui/SearchInput';
import Select from '@/components/ui/Select';
import { DateField } from '@/components/ui/DateRangePicker';
import { useAccess } from '@/hooks/useAccess';
import { formatPhoneBR } from '@/utils/format';
import { GLASS_DIVIDER } from '@/styles/glass';
import { exportCrmClients, getCrmRuns, listCrmClients, type ClientFilters, type ClientSort } from '@/services/crm.service';
import { downloadSheets } from '../dashboard/bi/excelExport';
import { brl, num } from '../dashboard/bi/format';
import { ErrorState, Panel, SkeletonBlock } from '../dashboard/bi/ui';
import {
  activeFilterCount,
  formatScore,
  brDate,
  CHANNEL_LABEL,
  CHANNEL_TONE,
  cleanFilters,
  CLIENT_EXPORT_COLUMNS,
  clientExportRow,
  CONSENT_LABEL,
  MOVEMENT_LABEL,
  MOVEMENT_TONE,
  SEGMENT_INFO,
  toCsv
} from './crm';
import { ChipGroup, RangeField, SegmentBadge } from './CrmUi';
import ClientDrawer from './ClientDrawer';
import CampaignDialog from './CampaignDialog';

const PAGE_SIZE = 50;

const SEGMENT_OPTIONS = (['gold', 'silver', 'bronze', 'none'] as const).map((value) => ({ value, label: SEGMENT_INFO[value].label }));
const PREVIOUS_OPTIONS = SEGMENT_OPTIONS.map((option) => (option.value === 'none' ? { ...option, label: 'Sem classificação anterior' } : option));
const MOVEMENT_OPTIONS = (['up', 'down', 'kept', 'new'] as const).map((value) => ({ value, label: MOVEMENT_LABEL[value] }));
const CONSENT_OPTIONS = (['opt_in', 'unknown', 'opt_out'] as const).map((value) => ({ value, label: CONSENT_LABEL[value] }));

const COLUMNS: { sort?: ClientSort; label: string; align?: 'right'; hideMobile?: boolean }[] = [
  { sort: 'name', label: 'Cliente' },
  { sort: 'position', label: 'Segmento' },
  { sort: 'score', label: 'Score', align: 'right', hideMobile: true },
  { sort: 'revenue', label: 'Faturamento', align: 'right' },
  { sort: 'orders', label: 'Pedidos', align: 'right', hideMobile: true },
  { sort: 'last_purchase', label: 'Última compra', align: 'right', hideMobile: true },
  { label: 'WhatsApp', hideMobile: true }
];

const saveFile = (fileName: string, content: string, type: string) => {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const CrmClientsTab = ({ presetFilters, onPresetApplied }: { presetFilters: ClientFilters | null; onPresetApplied: () => void }) => {
  const { can } = useAccess();
  const [filters, setFilters] = useState<ClientFilters>(presetFilters ?? {});
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<ClientSort>('position');
  const [direction, setDirection] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [showMore, setShowMore] = useState(false);
  const [openClient, setOpenClient] = useState<number | null>(null);
  const [campaignOpen, setCampaignOpen] = useState(false);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | null>(null);

  useEffect(() => {
    if (!presetFilters) return;
    setFilters(presetFilters);
    setPage(1);
    onPresetApplied();
  }, [presetFilters, onPresetApplied]);

  // Busca enquanto digita (espera 300 ms parado).
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((current) => ({ ...current, search: search.trim() || null }));
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const applied = useMemo(() => cleanFilters(filters), [filters]);
  const update = (patch: Partial<ClientFilters>) => {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1);
  };

  const query = useQuery({
    queryKey: ['crm', 'clients', applied, sort, direction, page],
    queryFn: () => listCrmClients({ filters: applied, sort, direction, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
    staleTime: 30_000
  });
  const runs = useQuery({ queryKey: ['crm', 'runs'], queryFn: getCrmRuns, staleTime: 5 * 60_000 });
  const snapshotDates = useMemo(() => [...new Set((runs.data ?? []).map((run) => run.referenceDate))].sort().reverse(), [runs.data]);

  const toggleSort = (column: ClientSort) => {
    if (column === sort) setDirection(direction === 'asc' ? 'desc' : 'asc');
    else {
      setSort(column);
      setDirection(column === 'name' || column === 'position' ? 'asc' : 'desc');
    }
    setPage(1);
  };

  const runExport = async (format: 'xlsx' | 'csv') => {
    setExporting(format);
    try {
      const result = await exportCrmClients({ filters: applied, sort, direction, format });
      const rows = result.clients.map(clientExportRow);
      const base = `crm-clientes-${result.referenceDate ?? 'atual'}`;
      if (format === 'csv') {
        saveFile(`${base}.csv`, toCsv(CLIENT_EXPORT_COLUMNS, rows), 'text/csv;charset=utf-8');
      } else {
        const kinds = ['text', 'text', 'text', 'text', 'text', 'text', 'int', 'number', 'money', 'int', 'money', 'date', 'date', 'int', 'text', 'text'] as const;
        await downloadSheets(`${base}.xlsx`, [
          { name: 'Clientes', columns: CLIENT_EXPORT_COLUMNS.map((label, index) => ({ label, kind: kinds[index], width: index === 0 ? 30 : undefined })), rows }
        ]);
      }
      toast.success(`${num(rows.length)} clientes exportados`, { description: 'A exportação fica registrada (LGPD). Exportar não envia mensagem.' });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao exportar.');
    } finally {
      setExporting(null);
    }
  };

  const data = query.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const filterCount = activeFilterCount(filters);

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex flex-wrap items-end gap-3">
          <SearchInput value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nome ou telefone" aria-label="Buscar cliente" />
          <ChipGroup label="Segmento" options={SEGMENT_OPTIONS} value={filters.segments ?? []} onChange={(segments) => update({ segments })} />
          <ChipGroup label="Consentimento WhatsApp" options={CONSENT_OPTIONS} value={filters.consents ?? []} onChange={(consents) => update({ consents })} />
          <div className="ml-auto flex items-center gap-2">
            <Button size="sm" onClick={() => setShowMore((value) => !value)} aria-expanded={showMore}>
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              Mais filtros{filterCount > 0 ? ` (${filterCount})` : ''}
            </Button>
            {filterCount > 0 && (
              <Button
                size="sm"
                onClick={() => {
                  setFilters({});
                  setSearch('');
                  setPage(1);
                }}
              >
                <X className="h-4 w-4" aria-hidden="true" />
                Limpar
              </Button>
            )}
          </div>
        </div>
        {showMore && (
          <div className={clsx('mt-4 grid grid-cols-1 gap-4 border-t pt-4 sm:grid-cols-2 xl:grid-cols-4', GLASS_DIVIDER)}>
            <label className="min-w-0">
              <span className="mb-1 block text-[12px] text-text-muted">Classificação de (snapshot)</span>
              <Select value={filters.reference_date ?? ''} onChange={(event) => update({ reference_date: event.target.value || null })} className="h-9 text-[13px]">
                <option value="">Atual</option>
                {snapshotDates.slice(1).map((date) => (
                  <option key={date} value={date}>
                    {brDate(date)}
                  </option>
                ))}
              </Select>
            </label>
            <ChipGroup label="Segmento anterior" options={PREVIOUS_OPTIONS} value={filters.previous_segments ?? []} onChange={(previous_segments) => update({ previous_segments })} />
            <ChipGroup label="Movimento" options={MOVEMENT_OPTIONS} value={filters.movements ?? []} onChange={(movements) => update({ movements })} />
            <label className="flex items-center gap-2 self-end pb-1.5 text-[13px] text-text-secondary">
              <input type="checkbox" checked={filters.only_contactable ?? false} onChange={(event) => update({ only_contactable: event.target.checked })} />
              Só quem pode receber WhatsApp (sem opt-out e telefone válido)
            </label>
            <RangeField label="Faturamento (R$)" prefix="R$" step={50} min={filters.min_revenue} max={filters.max_revenue} onChange={(min_revenue, max_revenue) => update({ min_revenue, max_revenue })} />
            <RangeField label="Nº de pedidos" min={filters.min_orders} max={filters.max_orders} onChange={(min_orders, max_orders) => update({ min_orders, max_orders })} />
            <RangeField label="Dias sem comprar (recência)" min={filters.min_days_since} max={filters.max_days_since} onChange={(min_days_since, max_days_since) => update({ min_days_since, max_days_since })} />
            <div className="min-w-0">
              <span className="mb-1 block text-[12px] text-text-muted">Comprou entre</span>
              <div className="flex items-center gap-1.5">
                <DateField value={filters.purchased_from ?? ''} onChange={(purchased_from) => update({ purchased_from })} placeholder="De" />
                <DateField value={filters.purchased_to ?? ''} onChange={(purchased_to) => update({ purchased_to })} placeholder="Até" />
              </div>
            </div>
          </div>
        )}
      </Panel>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-text-secondary">
          {data ? `${num(data.total)} cliente(s)` : '…'}
          {data?.referenceDate && ` · classificação de ${brDate(data.referenceDate)}`}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {can('crm', 'create') && (
            <>
              <Button size="sm" onClick={() => void runExport('xlsx')} disabled={exporting !== null || !data?.total}>
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                {exporting === 'xlsx' ? 'Gerando…' : 'Excel'}
              </Button>
              <Button size="sm" onClick={() => void runExport('csv')} disabled={exporting !== null || !data?.total}>
                <FileText className="h-4 w-4" aria-hidden="true" />
                {exporting === 'csv' ? 'Gerando…' : 'CSV'}
              </Button>
              <Button size="sm" variant="primary" onClick={() => setCampaignOpen(true)} disabled={!data?.total}>
                <Megaphone className="h-4 w-4" aria-hidden="true" />
                Criar campanha com este público
              </Button>
            </>
          )}
        </div>
      </div>

      {query.isPending ? (
        <SkeletonBlock height={360} />
      ) : query.error || !data ? (
        <ErrorState message={query.error instanceof Error ? query.error.message : 'Falha ao carregar os clientes.'} onRetry={() => void query.refetch()} />
      ) : data.clients.length === 0 ? (
        <Panel>
          <p className="py-8 text-center text-[13px] text-text-muted">Nenhum cliente com esses filtros.</p>
        </Panel>
      ) : (
        <Panel className={clsx('p-0 sm:p-0', query.isFetching && 'opacity-70')}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className={clsx('whitespace-nowrap border-b text-[12px] text-text-muted', GLASS_DIVIDER)}>
                  {COLUMNS.map((column) => (
                    <th key={column.label} className={clsx('px-3 py-2.5 font-medium', column.align === 'right' && 'text-right', column.hideMobile && 'hidden md:table-cell')}>
                      {column.sort ? (
                        <button type="button" onClick={() => toggleSort(column.sort!)} className="inline-flex items-center gap-1 hover:text-text-primary">
                          {column.label}
                          {sort === column.sort &&
                            (direction === 'asc' ? <ArrowUp className="h-3 w-3" aria-label="crescente" /> : <ArrowDown className="h-3 w-3" aria-label="decrescente" />)}
                        </button>
                      ) : (
                        column.label
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {data.clients.map((client) => (
                  <tr
                    key={client.clientId}
                    onClick={() => setOpenClient(client.clientId)}
                    className={clsx('cursor-pointer border-b last:border-b-0 hover:bg-white/[0.03]', GLASS_DIVIDER)}
                  >
                    <td className="px-3 py-2">
                      <span className="block max-w-[240px] truncate font-medium text-text-primary">{client.name}</span>
                      <span className="block text-[12px] text-text-muted">{client.phone ? formatPhoneBR(client.phone) : 'sem telefone'}</span>
                    </td>
                    <td className="px-3 py-2">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <SegmentBadge segment={client.segment} />
                        {client.movement && client.movement !== 'kept' && (
                          <span className={clsx('text-[12px]', MOVEMENT_TONE[client.movement])}>
                            {MOVEMENT_LABEL[client.movement]}
                            {client.previousSegment && ` (era ${SEGMENT_INFO[client.previousSegment].label})`}
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="hidden px-3 py-2 text-right text-text-secondary md:table-cell">
                      {client.score === null ? '—' : formatScore(client.score)}
                      {client.position !== null && <span className="block text-[11.5px] text-text-muted">{num(client.position)}º</span>}
                    </td>
                    <td className="px-3 py-2 text-right text-text-primary">{brl(client.revenue)}</td>
                    <td className="hidden px-3 py-2 text-right text-text-secondary md:table-cell">{num(client.orders)}</td>
                    <td className="hidden px-3 py-2 text-right text-text-secondary md:table-cell">
                      {client.lastPurchase ? brDate(client.lastPurchase) : '—'}
                      {client.daysSinceLast !== null && <span className="block text-[11.5px] text-text-muted">{num(client.daysSinceLast)} dias</span>}
                    </td>
                    <td className={clsx('hidden px-3 py-2 text-[12.5px] md:table-cell', CHANNEL_TONE[client.channel])}>{CHANNEL_LABEL[client.channel]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={clsx('flex items-center justify-between gap-2 border-t px-3 py-2.5 text-[13px] text-text-secondary', GLASS_DIVIDER)}>
            <span>
              Página {num(page)} de {num(pages)}
            </span>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => setPage(page - 1)} disabled={page <= 1}>
                Anterior
              </Button>
              <Button size="sm" onClick={() => setPage(page + 1)} disabled={page >= pages}>
                Próxima
              </Button>
            </div>
          </div>
        </Panel>
      )}

      <ClientDrawer clientId={openClient} onClose={() => setOpenClient(null)} />
      <CampaignDialog open={campaignOpen} filters={applied} onClose={() => setCampaignOpen(false)} />
    </div>
  );
};

export default CrmClientsTab;
