import { type ReactElement, useEffect, useMemo, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  Check,
  ChevronDown,
  LoaderCircle,
  ReceiptText,
  Search,
  UserRound
} from 'lucide-react';
import DataTable from '@/components/ui/DataTable';
import { DatePickerButton, toIsoDate } from '@/components/ui/DateRangePicker';
import SectionCard from '@/components/ui/SectionCard';
import RefreshButton from '@/components/ui/RefreshButton';
import { getInventoryMovementType } from '@/services/inventory.service';
import { Product, StockBalance, StockMovement } from '@/types/domain';
import { formatCurrency, formatShortDate } from '@/utils/format';

type InventoryInsightsProps = {
  movements: StockMovement[];
  balances: StockBalance[];
  productMap: Record<string, Product>;
  responsibleNames: string[];
  dateFrom: string;
  dateTo: string;
  refreshing: boolean;
  filtering: boolean;
  hasMoreMovements: boolean;
  loadingMoreMovements: boolean;
  onDateRangeChange: (from: string, to: string) => void;
  onRefresh: () => void;
  onLoadMore: () => void;
  resolveResponsibleName: (movement: StockMovement) => string;
};

type InventoryDatePreset = 'today' | '7d' | '30d' | 'month' | 'last_month' | 'custom';

const InventoryTooltip = ({ content, children }: { content: string; children: ReactElement }) => (
  <Tooltip.Root>
    <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
    <Tooltip.Portal>
      <Tooltip.Content
        side="top"
        sideOffset={7}
        collisionPadding={10}
        className="z-[1200] max-w-72 rounded-lg border border-white/[0.1] bg-[#07111d] px-2.5 py-1.5 text-[11px] font-medium leading-4 text-[#dce8f7] shadow-xl shadow-black/60"
      >
        {content}
        <Tooltip.Arrow className="fill-[#07111d]" />
      </Tooltip.Content>
    </Tooltip.Portal>
  </Tooltip.Root>
);

const INVENTORY_DATE_PRESETS: {
  id: InventoryDatePreset;
  label: string;
  getRange: () => { start: Date; end: Date };
}[] = [
  {
    id: 'today',
    label: 'Hoje',
    getRange: () => {
      const date = new Date();
      return { start: date, end: date };
    }
  },
  {
    id: '7d',
    label: '7 dias',
    getRange: () => {
      const end = new Date();
      const start = new Date();
      start.setDate(start.getDate() - 6);
      return { start, end };
    }
  },
  {
    id: '30d',
    label: '30 dias',
    getRange: () => {
      const end = new Date();
      const start = new Date();
      start.setDate(start.getDate() - 29);
      return { start, end };
    }
  },
  {
    id: 'month',
    label: 'Este mês',
    getRange: () => {
      const date = new Date();
      return { start: new Date(date.getFullYear(), date.getMonth(), 1), end: date };
    }
  },
  {
    id: 'last_month',
    label: 'Mês passado',
    getRange: () => {
      const date = new Date();
      return {
        start: new Date(date.getFullYear(), date.getMonth() - 1, 1),
        end: new Date(date.getFullYear(), date.getMonth(), 0)
      };
    }
  },
  {
    id: 'custom',
    label: 'Período',
    getRange: () => {
      const date = new Date();
      return { start: new Date(date.getFullYear(), date.getMonth(), 1), end: date };
    }
  }
];

const normalizeText = (value: string) =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const isVisibleResponsibleName = (value: string) =>
  normalizeText(value).split(/\s+/)[0] !== 'andre';

const formatQuantity = (value: number) =>
  Math.abs(value).toLocaleString('pt-BR', { maximumFractionDigits: 3 });

const formatSignedQuantity = (movement: StockMovement) => {
  const quantity = Math.abs(Number(movement.quantity) || 0);
  const signed = movement.operation === 'in' ? quantity : -quantity;
  return `${signed > 0 ? '+' : ''}${signed.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}`;
};

const getReferenceLabel = (movement: StockMovement) => {
  const referenceType = normalizeText(movement.referenceType || '').replace(/[-\s]+/g, '_');
  const isManualAdjustment =
    !referenceType ||
    ['manual_adjustment_in', 'manual_adjustment_out', 'stock_adjustment', 'inventory_adjustment', 'adjustment_in', 'adjustment_out']
      .includes(referenceType);

  if (isManualAdjustment && movement.movementTypeId === 4) return 'Entrada manual';
  if (isManualAdjustment && movement.movementTypeId === 5) return 'Saída manual';

  if (referenceType === 'partner_product_payment' || referenceType === 'partner_delivery') {
    return 'Entrega a parceiro';
  }

  const referenceLabels: Record<string, string> = {
    sale_order: 'Pedido de venda',
    sales_order: 'Pedido de venda',
    purchase_order: 'Pedido de compra',
    purchase: 'Compra',
    purchase_new: 'Compra nova'
  };
  const label = referenceLabels[referenceType] || movement.referenceType
    ?.replace(/[_-]+/g, ' ')
    .replace(/^./, (letter) => letter.toUpperCase());

  if (!label && !movement.referenceId) {
    return getInventoryMovementType(movement.movementTypeId).name;
  }
  if (label && movement.referenceId) return `${label} #${movement.referenceId}`;
  return label || `Registro #${movement.referenceId}`;
};

const getMovementNoteLabel = (movement: StockMovement) => {
  const note = movement.note?.trim();
  if (!note) return 'Sem observação';

  const normalizedNote = normalizeText(note);
  if (normalizedNote.includes('pagamento aprovado') && /abacate\s*pay/.test(normalizedNote)) {
    return 'Pagamento aprovado';
  }

  return note
    .replace(/^baixa automática por pagamento aprovado/i, 'Pagamento aprovado')
    .replace(/^baixa automática por pagamento confirmado/i, 'Pagamento confirmado');
};

const getMovementOriginOption = (movement: StockMovement) => {
  const origin = getReferenceLabel(movement).replace(/\s+#\d+$/, '');
  return {
    key: normalizeText(origin),
    label: origin
  };
};

const getCompactMovementTypeLabel = (movement: StockMovement) => {
  const referenceType = normalizeText(movement.referenceType || '').replace(/[-\s]+/g, '_');
  if (referenceType === 'partner_product_payment' || referenceType === 'partner_delivery') {
    return 'Entrega a parceiro';
  }
  if (movement.type === 'adjustment_in') return 'Ajuste de entrada';
  if (movement.type === 'adjustment_out') return 'Ajuste de saída';
  return movement.movementTypeName || getInventoryMovementType(movement.movementTypeId).name;
};

const getPersonInitials = (name: string) => {
  if (!name || name === 'Não identificado') return '?';
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
};

const InventoryInsights = ({
  movements,
  balances,
  productMap,
  responsibleNames,
  dateFrom,
  dateTo,
  refreshing,
  filtering,
  hasMoreMovements,
  loadingMoreMovements,
  onDateRangeChange,
  onRefresh,
  onLoadMore,
  resolveResponsibleName
}: InventoryInsightsProps) => {
  const [productQuery, setProductQuery] = useState('');
  const [originFilter, setOriginFilter] = useState('all');
  const [responsibleFilter, setResponsibleFilter] = useState('all');
  const [datePreset, setDatePreset] = useState<InventoryDatePreset>('30d');
  const [applyingFilters, setApplyingFilters] = useState(false);
  const filterTransitionTimeoutRef = useRef<number | null>(null);

  const beginFilterTransition = () => {
    setApplyingFilters(true);
    if (filterTransitionTimeoutRef.current != null) {
      window.clearTimeout(filterTransitionTimeoutRef.current);
    }
    filterTransitionTimeoutRef.current = window.setTimeout(() => {
      setApplyingFilters(false);
      filterTransitionTimeoutRef.current = null;
    }, 280);
  };

  useEffect(() => () => {
    if (filterTransitionTimeoutRef.current != null) {
      window.clearTimeout(filterTransitionTimeoutRef.current);
    }
  }, []);

  const resultsLoading = filtering || applyingFilters;

  const selectDatePreset = (preset: typeof INVENTORY_DATE_PRESETS[number]) => {
    beginFilterTransition();
    setDatePreset(preset.id);
    if (preset.id === 'custom') return;

    const range = preset.getRange();
    onDateRangeChange(toIsoDate(range.start), toIsoDate(range.end));
  };

  const resolveProduct = (movement: StockMovement) => {
    const product = productMap[movement.productId];
    return {
      name: movement.productName || product?.name || `Produto #${movement.productId}`,
      code: movement.productCode || product?.code || movement.productId
    };
  };

  const visibleMovements = useMemo(
    () => movements.filter((movement) => isVisibleResponsibleName(resolveResponsibleName(movement))),
    [movements, resolveResponsibleName]
  );

  const responsibleOptions = useMemo(() => {
    const byKey = new Map<string, string>();
    responsibleNames.forEach((name) => {
      if (!name.trim() || !isVisibleResponsibleName(name)) return;
      const key = normalizeText(name);
      byKey.set(key, name.trim());
    });
    visibleMovements.forEach((movement) => {
      const label = resolveResponsibleName(movement);
      if (!label) return;
      const key = normalizeText(label);
      byKey.set(key, label);
    });
    return [...byKey.entries()]
      .sort((left, right) => left[1].localeCompare(right[1], 'pt-BR'))
      .map(([key, label]) => ({ key, label }));
  }, [resolveResponsibleName, responsibleNames, visibleMovements]);

  const selectedResponsibleLabel = responsibleFilter === 'all'
    ? 'Todos'
    : responsibleOptions.find((option) => option.key === responsibleFilter)?.label || 'Todos';

  useEffect(() => {
    if (
      responsibleFilter !== 'all' &&
      !responsibleOptions.some((option) => option.key === responsibleFilter)
    ) {
      setResponsibleFilter('all');
    }
  }, [responsibleFilter, responsibleOptions]);

  const originOptions = useMemo(() => {
    const byKey = new Map<string, { key: string; label: string }>();
    ['Entrada manual', 'Saída manual'].forEach((label) => {
      byKey.set(normalizeText(label), { key: normalizeText(label), label });
    });
    visibleMovements.forEach((movement) => {
      const option = getMovementOriginOption(movement);
      byKey.set(option.key, option);
    });
    return [...byKey.values()].sort((left, right) => left.label.localeCompare(right.label, 'pt-BR'));
  }, [visibleMovements]);

  const selectedOriginOption = originOptions.find((option) => option.key === originFilter);

  useEffect(() => {
    if (originFilter !== 'all' && !selectedOriginOption) setOriginFilter('all');
  }, [originFilter, selectedOriginOption]);

  const filteredMovements = useMemo(() => {
    const normalizedQuery = normalizeText(productQuery);
    return visibleMovements.filter((movement) => {
      const product = resolveProduct(movement);
      const matchesProduct = !normalizedQuery || [product.name, product.code, movement.productId]
        .some((value) => normalizeText(String(value)).includes(normalizedQuery));
      const responsibleKey = normalizeText(resolveResponsibleName(movement));
      const matchesResponsible = responsibleFilter === 'all' || responsibleKey === responsibleFilter;
      const matchesOrigin = originFilter === 'all' || getMovementOriginOption(movement).key === originFilter;
      return matchesProduct && matchesResponsible && matchesOrigin;
    });
  }, [originFilter, productMap, productQuery, responsibleFilter, resolveResponsibleName, visibleMovements]);

  const productFilteredBalances = useMemo(() => {
    const normalizedQuery = normalizeText(productQuery);
    if (!normalizedQuery) return balances;
    return balances.filter((balance) => {
      const product = productMap[balance.productId];
      return [product?.name || '', product?.code || '', balance.productId]
        .some((value) => normalizeText(String(value)).includes(normalizedQuery));
    });
  }, [balances, productMap, productQuery]);

  const totals = useMemo(() => {
    let entries = 0;
    let outputs = 0;

    filteredMovements.forEach((movement) => {
      const quantity = Math.abs(Number(movement.quantity) || 0);
      if (movement.operation === 'in') entries += quantity;
      else outputs += quantity;
    });

    return {
      entries,
      outputs,
      currentStock: productFilteredBalances.reduce((total, balance) => total + balance.quantity, 0)
    };
  }, [filteredMovements, productFilteredBalances]);

  const activeFilters = Number(Boolean(productQuery.trim())) +
    Number(originFilter !== 'all') +
    Number(responsibleFilter !== 'all');

  const clearFilters = () => {
    beginFilterTransition();
    setProductQuery('');
    setOriginFilter('all');
    setResponsibleFilter('all');
  };

  const kpis = [
    {
      label: 'Entradas no período',
      value: formatQuantity(totals.entries),
      icon: ArrowDownToLine,
      tone: 'text-emerald-300'
    },
    {
      label: 'Saídas no período',
      value: formatQuantity(totals.outputs),
      icon: ArrowUpFromLine,
      tone: 'text-rose-300'
    },
    {
      label: 'Estoque atual',
      value: formatQuantity(totals.currentStock),
      icon: Boxes,
      tone: 'text-sky-300'
    }
  ];

  return (
    <Tooltip.Provider delayDuration={300} skipDelayDuration={150}>
    <div className="space-y-5">
      <section className="overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.025]">
        <div className="flex flex-col gap-3 border-b border-white/[0.05] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-semibold text-white">Movimentações</h2>
            {refreshing || resultsLoading ? <span className="text-[10px] text-primary/80">Atualizando…</span> : null}
          </div>

          <div className="flex max-w-full flex-col items-start gap-2 sm:items-end">
            <div className="max-w-full overflow-x-auto">
              <div className="flex w-max gap-0 rounded-lg border border-white/[0.07] bg-white/[0.02] p-0.5">
                {INVENTORY_DATE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => selectDatePreset(preset)}
                    disabled={resultsLoading}
                    className={`whitespace-nowrap rounded-[5px] px-2.5 py-[5px] text-[11px] font-medium transition ${
                      datePreset === preset.id
                        ? 'bg-white/[0.09] text-white shadow-sm'
                        : 'text-text-secondary/55 hover:text-white/80'
                    } disabled:cursor-not-allowed disabled:opacity-55`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {datePreset === 'custom' ? (
              <div className="flex flex-wrap items-center gap-2">
                <DatePickerButton
                  label="De"
                  value={dateFrom}
                  max={dateTo}
                  rangeStart={dateFrom}
                  rangeEnd={dateTo}
                  onChange={(value) => {
                    beginFilterTransition();
                    onDateRangeChange(value, dateTo);
                  }}
                />
                <span className="text-xs text-[#2a4a68]">→</span>
                <DatePickerButton
                  label="Até"
                  value={dateTo}
                  min={dateFrom}
                  max={toIsoDate(new Date())}
                  rangeStart={dateFrom}
                  rangeEnd={dateTo}
                  onChange={(value) => {
                    beginFilterTransition();
                    onDateRangeChange(dateFrom, value);
                  }}
                />
              </div>
            ) : null}
          </div>
        </div>

        <div className="grid gap-3 px-4 py-3.5 md:grid-cols-2 lg:grid-cols-[1.15fr_1.15fr_1fr_auto] sm:px-5">
          <div className="flex items-end gap-2">
            <label className="min-w-0 flex-1 space-y-1.5">
              <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-text-secondary/55">Produto</span>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5a7591]" />
                <input
                  type="search"
                  value={productQuery}
                  onChange={(event) => {
                    setProductQuery(event.target.value);
                    beginFilterTransition();
                  }}
                  placeholder="Nome, código ou ID"
                  className="h-9 w-full rounded-lg border border-white/[0.07] bg-white/[0.025] pl-8 pr-3 text-xs text-white outline-none transition placeholder:text-text-secondary/35 hover:border-white/[0.12] focus:border-primary/40"
                />
              </div>
            </label>
            <RefreshButton
              compact
              loading={refreshing}
              onClick={onRefresh}
              label="Atualizar histórico de estoque"
            />
          </div>

          <label className="space-y-1.5">
            <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-text-secondary/55">Origem</span>
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  disabled={resultsLoading}
                  className="group flex h-9 w-full items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.025] px-2.5 text-left text-xs text-white outline-none transition hover:border-white/[0.12] hover:bg-white/[0.04] data-[state=open]:border-primary/35 data-[state=open]:bg-white/[0.05]"
                >
                  <ReceiptText className="h-3.5 w-3.5 shrink-0 text-[#5a7591]" />
                  <span className="min-w-0 flex-1 truncate">
                    {selectedOriginOption?.label || 'Todas as origens'}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-text-secondary/40 transition-transform group-data-[state=open]:rotate-180" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="start"
                  sideOffset={6}
                  className="z-[1000] max-h-72 min-w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto rounded-xl border border-white/[0.1] bg-[#0b1622] p-1.5 shadow-2xl shadow-black/60"
                >
                  <DropdownMenu.RadioGroup
                    value={originFilter}
                    onValueChange={(value) => {
                      setOriginFilter(value);
                      beginFilterTransition();
                    }}
                  >
                    <DropdownMenu.RadioItem
                      value="all"
                      className="flex cursor-pointer select-none items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-xs text-[#9db2c8] outline-none transition data-[highlighted]:bg-white/[0.07] data-[highlighted]:text-white data-[state=checked]:bg-primary/10 data-[state=checked]:text-[#9dd3fa]"
                    >
                      <span>Todas as origens</span>
                      <span className="flex h-4 w-4 items-center justify-center">
                        <DropdownMenu.ItemIndicator><Check className="h-3.5 w-3.5" /></DropdownMenu.ItemIndicator>
                      </span>
                    </DropdownMenu.RadioItem>
                    {originOptions.map((option) => (
                      <DropdownMenu.RadioItem
                        key={option.key}
                        value={option.key}
                        className="flex cursor-pointer select-none items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-[#9db2c8] outline-none transition data-[highlighted]:bg-white/[0.07] data-[highlighted]:text-white data-[state=checked]:bg-primary/10 data-[state=checked]:text-[#9dd3fa]"
                      >
                        <span className="min-w-0 truncate text-xs font-medium">{option.label}</span>
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                          <DropdownMenu.ItemIndicator><Check className="h-3.5 w-3.5" /></DropdownMenu.ItemIndicator>
                        </span>
                      </DropdownMenu.RadioItem>
                    ))}
                  </DropdownMenu.RadioGroup>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </label>

          <label className="space-y-1.5">
            <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-text-secondary/55">Responsável</span>
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  disabled={resultsLoading}
                  className="group flex h-9 w-full items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.025] px-2.5 text-left text-xs text-white outline-none transition hover:border-white/[0.12] hover:bg-white/[0.04] data-[state=open]:border-primary/35 data-[state=open]:bg-white/[0.05]"
                >
                  <UserRound className="h-3.5 w-3.5 shrink-0 text-[#5a7591]" />
                  <span className="min-w-0 flex-1 truncate">{selectedResponsibleLabel}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-text-secondary/40 transition-transform group-data-[state=open]:rotate-180" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="start"
                  sideOffset={6}
                  className="z-[1000] max-h-64 min-w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto rounded-xl border border-white/[0.1] bg-[#0b1622] p-1.5 shadow-2xl shadow-black/60"
                >
                  <DropdownMenu.RadioGroup
                    value={responsibleFilter}
                    onValueChange={(value) => {
                      setResponsibleFilter(value);
                      beginFilterTransition();
                    }}
                  >
                    <DropdownMenu.RadioItem
                      value="all"
                      className="flex cursor-pointer select-none items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-xs text-[#9db2c8] outline-none transition data-[highlighted]:bg-white/[0.07] data-[highlighted]:text-white data-[state=checked]:bg-primary/10 data-[state=checked]:text-[#9dd3fa]"
                    >
                      <span>Todos</span>
                      <span className="flex h-4 w-4 items-center justify-center">
                        <DropdownMenu.ItemIndicator><Check className="h-3.5 w-3.5" /></DropdownMenu.ItemIndicator>
                      </span>
                    </DropdownMenu.RadioItem>
                    {responsibleOptions.map((option) => (
                      <DropdownMenu.RadioItem
                        key={option.key}
                        value={option.key}
                        className="flex cursor-pointer select-none items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-xs text-[#9db2c8] outline-none transition data-[highlighted]:bg-white/[0.07] data-[highlighted]:text-white data-[state=checked]:bg-primary/10 data-[state=checked]:text-[#9dd3fa]"
                      >
                        <span className="truncate">{option.label}</span>
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                          <DropdownMenu.ItemIndicator><Check className="h-3.5 w-3.5" /></DropdownMenu.ItemIndicator>
                        </span>
                      </DropdownMenu.RadioItem>
                    ))}
                  </DropdownMenu.RadioGroup>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </label>

          <button
            type="button"
            onClick={clearFilters}
            disabled={activeFilters === 0 || resultsLoading}
            className="h-9 self-end rounded-lg border border-white/[0.07] px-3 text-[10px] font-medium text-text-secondary/50 transition hover:border-white/[0.13] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
          >
            Limpar {activeFilters > 0 ? `(${activeFilters})` : ''}
          </button>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-3">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <article key={kpi.label} className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.025] px-4 py-3.5">
              <div>
                <p className="text-[10px] font-medium text-text-secondary/50">{kpi.label}</p>
                {resultsLoading ? (
                  <span className="mt-2 block h-6 w-12 animate-pulse rounded-md bg-white/[0.08]" />
                ) : (
                  <p className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-white">{kpi.value}</p>
                )}
              </div>
              <Icon className={`h-4 w-4 ${kpi.tone}`} />
            </article>
          );
        })}
      </div>

      <SectionCard
        title="Histórico de baixas e movimentações"
        subtitle={resultsLoading
          ? 'Atualizando movimentações do período…'
          : `${filteredMovements.length.toLocaleString('pt-BR')} movimentações encontradas no período`}
      >
        {resultsLoading ? (
          <div
            className="flex min-h-[19rem] flex-col items-center justify-center rounded-xl border border-white/[0.07] bg-white/[0.015] px-5 text-center"
            role="status"
            aria-live="polite"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-primary/25 bg-primary/10 text-primary shadow-[0_0_28px_rgba(79,169,245,0.14)]">
              <LoaderCircle className="h-5 w-5 animate-spin" />
            </span>
            <p className="mt-3 text-sm font-semibold text-[#e6f1ff]">Atualizando resultados</p>
            <p className="mt-1 text-xs text-text-secondary">Aplicando os filtros selecionados…</p>
          </div>
        ) : (
          <>
            <div className="inventory-history-table">
              <DataTable
            data={filteredMovements}
            dense
            stickyHeader
            fixedLayout
            allowHorizontalScroll={false}
            maxBodyHeight="min(58vh, 38rem)"
            scrollRegionLabel="Histórico de movimentações de estoque"
            onReachEnd={onLoadMore}
            columns={[
            {
              key: 'productId',
              header: 'Produto',
              width: '29%',
              render: (movement) => {
                const product = resolveProduct(movement);
                return (
                  <div className="min-w-0">
                    <InventoryTooltip content={product.name}>
                      <p className="truncate text-[12px] font-semibold leading-5 text-white">{product.name}</p>
                    </InventoryTooltip>
                    <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[9px] text-text-secondary/50">
                      <InventoryTooltip content={String(product.code)}>
                        <span className="max-w-[55%] truncate rounded-md bg-white/[0.045] px-1.5 py-0.5 font-mono text-[#89a4c0]">
                          {product.code}
                        </span>
                      </InventoryTooltip>
                      <span className="shrink-0">{formatShortDate(movement.createdAt)}</span>
                    </div>
                  </div>
                );
              }
            },
            {
              key: 'movementTypeId',
              header: 'Movimento',
              width: '18%',
              render: (movement) => {
                const isEntry = movement.operation === 'in';
                return (
                  <div className="min-w-0">
                    <InventoryTooltip content={movement.movementTypeName || getInventoryMovementType(movement.movementTypeId).name}>
                      <span
                        className={`inline-flex max-w-full items-center gap-1.5 truncate rounded-full border px-2 py-1 text-[10px] font-semibold sm:text-[9px] ${
                          isEntry
                            ? 'border-emerald-400/20 bg-emerald-500/[0.08] text-emerald-300'
                            : 'border-rose-400/20 bg-rose-500/[0.08] text-rose-300'
                        }`}
                      >
                        <i className={`h-1.5 w-1.5 shrink-0 rounded-full ${isEntry ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                        <span className="truncate">{getCompactMovementTypeLabel(movement)}</span>
                      </span>
                    </InventoryTooltip>
                    <p className="mt-1 text-[10px] text-text-secondary/40 sm:text-[9px]">
                      {isEntry ? 'Entrada no estoque' : 'Saída do estoque'}
                    </p>
                  </div>
                );
              }
            },
            {
              key: 'userName',
              header: 'Responsável',
              width: '15%',
              render: (movement) => {
                const responsible = resolveResponsibleName(movement);
                return (
                  <InventoryTooltip content={responsible}>
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.045] text-[9px] font-semibold text-[#9db9d5]">
                        {getPersonInitials(responsible)}
                      </span>
                      <span className="truncate text-[11px] font-medium text-[#dce8f7] sm:text-[10px]">{responsible}</span>
                    </div>
                  </InventoryTooltip>
                );
              }
            },
            {
              key: 'quantity',
              header: 'Qtd.',
              align: 'right',
              width: '9%',
              render: (movement) => {
                const isEntry = movement.operation === 'in';
                return (
                  <span className={`inline-flex min-w-10 justify-center rounded-lg px-2 py-1 text-[11px] font-bold tabular-nums ${
                    isEntry ? 'bg-emerald-500/[0.08] text-emerald-300' : 'bg-rose-500/[0.08] text-rose-300'
                  }`}>
                    {formatSignedQuantity(movement)}
                  </span>
                );
              }
            },
            {
              key: 'unitCost',
              header: 'Custo unit.',
              align: 'right',
              width: '10%',
              render: (movement) => (
                <span className={`whitespace-nowrap text-[11px] tabular-nums sm:text-[10px] ${movement.unitCost > 0 ? 'text-[#cddbec]' : 'text-text-secondary/35'}`}>
                  {formatCurrency(movement.unitCost)}
                </span>
              )
            },
            {
              key: 'details',
              header: 'Origem e observação',
              width: '19%',
              render: (movement) => {
                const reference = getReferenceLabel(movement);
                const note = getMovementNoteLabel(movement);
                return (
                  <div className="min-w-0">
                    <span
                      className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-sky-300/[0.12] bg-sky-400/[0.06] px-1.5 py-1 text-[10px] font-medium text-[#a9d4f5] sm:text-[9px]"
                      aria-label={reference}
                    >
                      <ReceiptText className="h-3 w-3 shrink-0 text-sky-300/60" />
                      <span className="truncate">{reference}</span>
                    </span>
                    <p className="mt-1.5 line-clamp-2 text-[10px] leading-4 text-[#8295ad] sm:text-[9px]" aria-label={note}>
                      {note}
                    </p>
                  </div>
                );
              }
            }
            ]}
              />
            </div>
            {filteredMovements.length === 0 ? (
              <div className="mt-3 rounded-xl border border-dashed border-white/10 px-4 py-8 text-center text-sm text-text-secondary">Nenhum registro corresponde aos filtros atuais.</div>
            ) : null}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
              <span>{hasMoreMovements ? 'Role a tabela para carregar mais registros.' : 'Todos os registros do período foram carregados.'}</span>
              {loadingMoreMovements ? <span className="text-primary">Carregando mais movimentações…</span> : null}
            </div>
          </>
        )}
      </SectionCard>
    </div>
    </Tooltip.Provider>
  );
};

export default InventoryInsights;
