import { type ReactElement, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Check, ChevronDown, ReceiptText, Search, UserRound } from 'lucide-react';
import { DatePickerButton, toIsoDate } from '@/components/ui/DateRangePicker';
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
        className="z-[1200] max-w-72 rounded-lg bg-surface-raised px-2.5 py-1.5 text-[12px] leading-4 text-text-primary shadow-elevated ring-1 ring-white/[0.06]"
      >
        {content}
        <Tooltip.Arrow className="fill-surface-raised" />
      </Tooltip.Content>
    </Tooltip.Portal>
  </Tooltip.Root>
);

// Campo de filtro e itens de menu no padrão do design system (sem borda, fundo sutil).
const filterTriggerCls =
  'group flex h-10 w-full min-w-0 items-center gap-2 rounded-lg bg-white/[0.045] px-3 text-left text-sm text-text-primary transition-colors hover:bg-white/[0.07] focus:outline-none focus-visible:ring-1 focus-visible:ring-primary/60 disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:bg-white/[0.07]';
const menuContentCls =
  'z-[1000] max-h-72 min-w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto rounded-xl bg-surface-raised p-1 shadow-elevated ring-1 ring-white/[0.06]';
const menuItemCls =
  'flex h-9 cursor-pointer select-none items-center justify-between gap-3 rounded-md px-2.5 text-sm text-text-secondary outline-none data-[highlighted]:bg-white/[0.07] data-[highlighted]:text-text-primary data-[state=checked]:text-text-primary';

// Desktop largo: colunas alinhadas. Abaixo disso, cada movimentação vira um item de lista.
const HISTORY_GRID =
  'xl:grid xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.95fr)_4.5rem_6.5rem_minmax(0,1.35fr)] xl:items-center xl:gap-5';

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
    { label: 'Entradas no período', value: formatQuantity(totals.entries) },
    { label: 'Saídas no período', value: formatQuantity(totals.outputs) },
    { label: 'Estoque atual', value: formatQuantity(totals.currentStock) }
  ];

  // Carregar mais quando o fim do histórico aparece dentro da área de rolagem.
  const historyScrollRef = useRef<HTMLDivElement | null>(null);
  const historyEndRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const root = historyScrollRef.current;
    const sentinel = historyEndRef.current;
    if (!root || !sentinel || resultsLoading || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onLoadMore();
      },
      { root, rootMargin: '0px 0px 120px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [filteredMovements, onLoadMore, resultsLoading]);

  const busy = refreshing || resultsLoading;

  return (
    <Tooltip.Provider delayDuration={300} skipDelayDuration={150}>
      <section className="min-w-0 space-y-6" aria-labelledby="inventory-movements-title">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between lg:gap-6">
          <div className="min-w-0">
            <h2 id="inventory-movements-title" className="text-[15px] font-semibold text-text-primary">
              Movimentações
            </h2>
            <p className="mt-0.5 text-[13px] text-text-secondary" aria-live="polite">
              {busy ? 'Atualizando movimentações…' : 'Entradas e saídas do período, com origem e responsável.'}
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-2 lg:items-end">
            <div className="-mx-4 flex items-center gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden" role="radiogroup" aria-label="Período">
              {INVENTORY_DATE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={datePreset === preset.id}
                  onClick={() => selectDatePreset(preset)}
                  disabled={resultsLoading}
                  className={clsx(
                    'h-8 shrink-0 whitespace-nowrap rounded-md px-2.5 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-50 sm:px-3',
                    datePreset === preset.id
                      ? 'bg-white/[0.08] font-medium text-text-primary'
                      : 'text-text-secondary hover:text-text-primary'
                  )}
                >
                  {preset.label}
                </button>
              ))}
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
                <span className="text-xs text-text-muted" aria-hidden="true">→</span>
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

        {/* Indicadores: números em linha, sem caixa. */}
        <dl className="grid grid-cols-3">
          {kpis.map((kpi, index) => (
            <div
              key={kpi.label}
              className={clsx('flex min-w-0 flex-col justify-between pr-3 sm:pr-6', index > 0 && 'border-l border-line pl-3 sm:pl-6')}
            >
              <dt className="text-[12.5px] leading-snug text-text-secondary">{kpi.label}</dt>
              <dd className="mt-1">
                {resultsLoading ? (
                  <span className="block h-8 w-14 animate-pulse rounded-md bg-white/[0.06]" />
                ) : (
                  <span className="text-2xl font-semibold tabular-nums text-text-primary">{kpi.value}</span>
                )}
              </dd>
            </div>
          ))}
        </dl>

        <div className="space-y-3">
          <div className="flex min-w-0 flex-col gap-2 md:flex-row md:items-center">
            <div className="flex min-w-0 items-center gap-2 md:w-80 md:flex-none">
              <label className="group flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg bg-white/[0.045] px-3 transition-colors focus-within:bg-white/[0.07] focus-within:ring-1 focus-within:ring-primary/60">
                <Search className="h-4 w-4 shrink-0 text-text-secondary transition-colors group-focus-within:text-primary" aria-hidden="true" />
                <input
                  type="search"
                  value={productQuery}
                  onChange={(event) => {
                    setProductQuery(event.target.value);
                    beginFilterTransition();
                  }}
                  placeholder="Produto: nome, código ou ID"
                  aria-label="Filtrar por produto"
                  className="min-w-0 flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted [&::-webkit-search-cancel-button]:hidden"
                />
              </label>
              <RefreshButton loading={refreshing} onClick={onRefresh} label="Atualizar histórico de estoque" />
            </div>

            <div className="grid min-w-0 grid-cols-2 gap-2 md:flex md:flex-1">
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button type="button" disabled={resultsLoading} className={clsx(filterTriggerCls, 'md:w-56')} aria-label="Filtrar por origem">
                    <ReceiptText className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{selectedOriginOption?.label || (<><span className="md:hidden">Origem</span><span className="hidden md:inline">Todas as origens</span></>)}</span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-text-secondary transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content align="start" sideOffset={6} className={menuContentCls}>
                    <DropdownMenu.RadioGroup
                      value={originFilter}
                      onValueChange={(value) => {
                        setOriginFilter(value);
                        beginFilterTransition();
                      }}
                    >
                      <DropdownMenu.RadioItem value="all" className={menuItemCls}>
                        <span>Todas as origens</span>
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center text-primary">
                          <DropdownMenu.ItemIndicator><Check className="h-4 w-4" /></DropdownMenu.ItemIndicator>
                        </span>
                      </DropdownMenu.RadioItem>
                      {originOptions.map((option) => (
                        <DropdownMenu.RadioItem key={option.key} value={option.key} className={menuItemCls}>
                          <span className="min-w-0 truncate">{option.label}</span>
                          <span className="flex h-4 w-4 shrink-0 items-center justify-center text-primary">
                            <DropdownMenu.ItemIndicator><Check className="h-4 w-4" /></DropdownMenu.ItemIndicator>
                          </span>
                        </DropdownMenu.RadioItem>
                      ))}
                    </DropdownMenu.RadioGroup>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>

              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button type="button" disabled={resultsLoading} className={clsx(filterTriggerCls, 'md:w-56')} aria-label="Filtrar por responsável">
                    <UserRound className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">
                      {responsibleFilter === 'all' ? (<><span className="md:hidden">Responsável</span><span className="hidden md:inline">Todos os responsáveis</span></>) : selectedResponsibleLabel}
                    </span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-text-secondary transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content align="start" sideOffset={6} className={menuContentCls}>
                    <DropdownMenu.RadioGroup
                      value={responsibleFilter}
                      onValueChange={(value) => {
                        setResponsibleFilter(value);
                        beginFilterTransition();
                      }}
                    >
                      <DropdownMenu.RadioItem value="all" className={menuItemCls}>
                        <span>Todos os responsáveis</span>
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center text-primary">
                          <DropdownMenu.ItemIndicator><Check className="h-4 w-4" /></DropdownMenu.ItemIndicator>
                        </span>
                      </DropdownMenu.RadioItem>
                      {responsibleOptions.map((option) => (
                        <DropdownMenu.RadioItem key={option.key} value={option.key} className={menuItemCls}>
                          <span className="min-w-0 truncate">{option.label}</span>
                          <span className="flex h-4 w-4 shrink-0 items-center justify-center text-primary">
                            <DropdownMenu.ItemIndicator><Check className="h-4 w-4" /></DropdownMenu.ItemIndicator>
                          </span>
                        </DropdownMenu.RadioItem>
                      ))}
                    </DropdownMenu.RadioGroup>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <p className="text-[13px] text-text-secondary" aria-live="polite">
              {resultsLoading
                ? 'Aplicando filtros…'
                : `${filteredMovements.length.toLocaleString('pt-BR')} ${filteredMovements.length === 1 ? 'movimentação' : 'movimentações'} no período`}
            </p>
            {activeFilters > 0 ? (
              <button
                type="button"
                onClick={clearFilters}
                disabled={resultsLoading}
                className="h-8 rounded-md px-2 text-[13px] text-text-secondary transition-colors hover:bg-white/[0.06] hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-50"
              >
                Limpar filtros ({activeFilters})
              </button>
            ) : null}
          </div>
        </div>

        {resultsLoading ? (
          <div aria-busy="true" aria-label="Atualizando movimentações" role="status">
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="flex items-center justify-between gap-3 border-b border-line py-4">
                <span className="flex flex-1 flex-col gap-2">
                  <span className="h-3.5 w-1/2 animate-pulse rounded bg-white/[0.06]" />
                  <span className="h-3 w-1/3 animate-pulse rounded bg-white/[0.04]" />
                </span>
                <span className="h-3.5 w-10 animate-pulse rounded bg-white/[0.06]" />
              </div>
            ))}
          </div>
        ) : filteredMovements.length === 0 ? (
          <p className="border-t border-line py-12 text-center text-sm text-text-secondary">
            Nenhuma movimentação corresponde aos filtros. Ajuste o período ou limpe os filtros.
          </p>
        ) : (
          <div className="space-y-3">
            <div
              ref={historyScrollRef}
              className="table-scroll-area max-h-[min(62vh,40rem)] overflow-y-auto overflow-x-hidden overscroll-contain"
              role="region"
              aria-label="Histórico de movimentações de estoque"
              tabIndex={0}
            >
              <div
                className={clsx(
                  'sticky top-0 z-[1] hidden border-b border-line bg-background pb-2.5 text-[12.5px] text-text-secondary',
                  HISTORY_GRID
                )}
                role="presentation"
              >
                <span>Produto</span>
                <span>Movimento</span>
                <span>Responsável</span>
                <span className="text-right">Qtd.</span>
                <span className="text-right">Custo unit.</span>
                <span>Origem e observação</span>
              </div>

              <ul>
                {filteredMovements.map((movement) => {
                  const product = resolveProduct(movement);
                  const isEntry = movement.operation === 'in';
                  const responsible = resolveResponsibleName(movement);
                  const reference = getReferenceLabel(movement);
                  const note = getMovementNoteLabel(movement);
                  const hasNote = note !== 'Sem observação';
                  const typeLabel = getCompactMovementTypeLabel(movement);
                  const quantity = (
                    <span className={clsx('text-[15px] font-medium tabular-nums', isEntry ? 'text-ok' : 'text-danger')}>
                      {formatSignedQuantity(movement)}
                    </span>
                  );
                  const cost = (
                    <span className={clsx('whitespace-nowrap tabular-nums', movement.unitCost > 0 ? 'text-text-secondary' : 'text-text-muted')}>
                      {formatCurrency(movement.unitCost)}
                    </span>
                  );
                  const typeTag = (
                    <InventoryTooltip content={movement.movementTypeName || getInventoryMovementType(movement.movementTypeId).name}>
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <span className={clsx('h-1.5 w-1.5 shrink-0 rounded-full', isEntry ? 'bg-ok' : 'bg-danger')} aria-hidden="true" />
                        <span className="truncate">{typeLabel}</span>
                      </span>
                    </InventoryTooltip>
                  );

                  return (
                    <li key={movement.id} className={clsx('border-b border-line py-3.5 last:border-b-0', HISTORY_GRID)}>
                      {/* Produto (+ quantidade e custo à direita no celular) */}
                      <div className="flex min-w-0 items-start justify-between gap-3">
                        <div className="min-w-0">
                          <InventoryTooltip content={product.name}>
                            <p className="truncate text-[15px] font-medium text-text-primary xl:text-sm">{product.name}</p>
                          </InventoryTooltip>
                          <p className="mt-0.5 flex min-w-0 items-center gap-2 text-[12.5px] text-text-secondary">
                            <span className="truncate tabular-nums text-text-muted">{product.code}</span>
                            <span className="shrink-0">{formatShortDate(movement.createdAt)}</span>
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-0.5 text-[12.5px] xl:hidden">
                          {quantity}
                          {cost}
                        </div>
                      </div>

                      {/* Celular/tablet: movimento, origem e responsável numa linha; observação abaixo. */}
                      <div className="mt-2 space-y-1 xl:hidden">
                        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-text-secondary">
                          <span className="text-text-primary">{typeTag}</span>
                          <span className="text-text-muted" aria-hidden="true">·</span>
                          <span className="min-w-0 truncate">{reference}</span>
                          <span className="text-text-muted" aria-hidden="true">·</span>
                          <span className="min-w-0 truncate">{responsible}</span>
                        </p>
                        {hasNote ? <p className="line-clamp-2 text-[12.5px] text-text-muted">{note}</p> : null}
                      </div>

                      {/* Desktop: colunas */}
                      <div className="hidden min-w-0 text-[13px] xl:block">
                        <div className="text-text-primary">{typeTag}</div>
                        <p className="mt-0.5 text-[12px] text-text-muted">{isEntry ? 'Entrada no estoque' : 'Saída do estoque'}</p>
                      </div>
                      <div className="hidden min-w-0 xl:block">
                        <InventoryTooltip content={responsible}>
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[11px] font-medium text-text-secondary" aria-hidden="true">
                              {getPersonInitials(responsible)}
                            </span>
                            <span className="truncate text-[13px] text-text-primary">{responsible}</span>
                          </div>
                        </InventoryTooltip>
                      </div>
                      <div className="hidden text-right xl:block">{quantity}</div>
                      <div className="hidden text-right text-[13px] xl:block">{cost}</div>
                      <div className="hidden min-w-0 xl:block">
                        <p className="truncate text-[13px] text-text-primary" title={reference}>{reference}</p>
                        <p className="mt-0.5 line-clamp-2 text-[12px] text-text-muted" title={note}>{note}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div ref={historyEndRef} className="h-px" aria-hidden="true" />
            </div>

            <p className="text-[13px] text-text-muted" aria-live="polite">
              {loadingMoreMovements
                ? 'Carregando mais movimentações…'
                : hasMoreMovements
                  ? 'Role a lista para carregar mais registros.'
                  : 'Todos os registros do período foram carregados.'}
            </p>
          </div>
        )}
      </section>
    </Tooltip.Provider>
  );
};

export default InventoryInsights;
