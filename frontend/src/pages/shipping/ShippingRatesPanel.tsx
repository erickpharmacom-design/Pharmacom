import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { ChevronRight, Loader2, MapPin, RotateCcw, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import ModalShell from '@/components/ui/ModalShell';
import SectionCard from '@/components/ui/SectionCard';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';
import { BRAZIL_STATES } from '@/services/locations.service';
import { getCityRates, getShippingRates, saveCityRate, saveStateRate, type CityRate, type StateRate } from '@/services/shipping.service';
import { GLASS_CARD, GLASS_DIVIDER, MODAL_BG } from '@/styles/glass';

const REGIONS = ['Norte', 'Nordeste', 'Centro-Oeste', 'Sudeste', 'Sul'] as const;
const LAST_ROW_START = REGIONS.length - (REGIONS.length % 2 || 2);

const ratesKey = ['shipping', 'rates'] as const;
const citiesKey = (uf: string) => ['shipping', 'rates', uf] as const;

const brl = (value: number | null) =>
  value === null ? '—' : value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const toInput = (value: number | null) => (value === null ? '' : value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/** "45", "45,5", "R$ 1.045,50" → número; vazio ou inválido → null. */
const parseMoney = (text: string): number | null => {
  const clean = text.replace(/[^\d,.-]/g, '').trim();
  if (!clean) return null;
  const normalized = clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean;
  const value = Number(normalized);
  return Number.isFinite(value) && value >= 0 && value <= 10000 ? Math.round(value * 100) / 100 : null;
};

interface MoneyCellProps {
  value: number | null;
  onCommit: (value: number) => Promise<void>;
  ariaLabel: string;
  highlight?: boolean;
}

/** Campo de valor: salva ao sair do campo ou com Enter; Esc desfaz. */
const MoneyCell = ({ value, onCommit, ariaLabel, highlight }: MoneyCellProps) => {
  const [text, setText] = useState(toInput(value));
  const [saving, setSaving] = useState(false);
  useEffect(() => setText(toInput(value)), [value]);

  const commit = async () => {
    const next = parseMoney(text);
    if (next === null) {
      if (text.trim()) toast.error('Valor inválido', { description: 'Use um valor como 45 ou 45,90.' });
      setText(toInput(value));
      return;
    }
    if (next === value) {
      setText(toInput(value));
      return;
    }
    setSaving(true);
    try {
      await onCommit(next);
    } catch (error) {
      setText(toInput(value));
      toast.error('Não foi possível salvar', { description: error instanceof Error ? error.message : 'Tente novamente.' });
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') event.currentTarget.blur();
    if (event.key === 'Escape') {
      setText(toInput(value));
      event.currentTarget.blur();
    }
  };

  return (
    <label
      className={clsx(
        'flex h-9 w-[7.5rem] shrink-0 items-center gap-1 rounded-lg border px-2.5 transition-colors focus-within:border-primary/50',
        highlight ? 'border-primary/30 bg-primary/[0.06]' : 'border-white/[0.08] bg-white/[0.025] hover:border-white/[0.14]'
      )}
    >
      <span className="text-[12.5px] text-text-muted">R$</span>
      <input
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => void commit()}
        onKeyDown={onKeyDown}
        inputMode="decimal"
        aria-label={ariaLabel}
        disabled={saving}
        className="min-w-0 flex-1 bg-transparent text-right text-[14px] tabular-nums text-text-primary outline-none disabled:opacity-60"
      />
      {saving && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-text-muted" />}
    </label>
  );
};

// ─── Cidades de um estado ─────────────────────────────────────────────────────

const CitiesDialog = ({ state, onClose }: { state: StateRate; onClose: () => void }) => {
  const queryClient = useQueryClient();
  const name = BRAZIL_STATES.find((item) => item.code === state.uf)?.name ?? state.uf;
  const { data: cities = [], isPending, error } = useQuery({ queryKey: citiesKey(state.uf), queryFn: () => getCityRates(state.uf) });
  const [search, setSearch] = useState('');
  const [onlyCustom, setOnlyCustom] = useState(false);

  const norm = (text: string) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  const visible = useMemo(() => {
    const term = norm(search);
    return cities.filter((city) => (!onlyCustom || city.custom) && (!term || norm(city.city).includes(term)));
  }, [cities, search, onlyCustom]);
  const customCount = cities.filter((city) => city.custom).length;

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: citiesKey(state.uf) });
    void queryClient.invalidateQueries({ queryKey: ratesKey, exact: true });
  };

  const save = async (city: CityRate, value: number | null) => {
    await saveCityRate(state.uf, city.city, value);
    queryClient.setQueryData<CityRate[]>(citiesKey(state.uf), (current) =>
      current?.map((item) =>
        item.city === city.city ? { ...item, shippingValue: value ?? state.shippingValue ?? item.shippingValue, custom: value !== null } : item
      )
    );
    refresh();
    toast.success(value === null ? `${city.city} voltou ao valor do estado` : `${city.city}: ${brl(value)}`);
  };

  return (
    <ModalShell open onClose={onClose} title={`Frete em ${name}`} panelClassName={`w-[min(640px,96vw)] ${MODAL_BG}`}>
      <div className="space-y-4">
        <p className="-mt-2 text-[13px] text-text-secondary">
          Valor do estado: <span className="font-medium text-text-primary">{brl(state.shippingValue)}</span>. Uma cidade com valor próprio não
          muda quando o valor do estado muda.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg bg-white/[0.045] px-3 focus-within:ring-1 focus-within:ring-primary/60">
            <Search className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
            <input
              autoFocus
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={`Buscar entre ${cities.length || ''} cidades`}
              aria-label="Buscar cidade"
              className="min-w-0 flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted focus-visible:outline-none"
            />
            {search && (
              <button type="button" onClick={() => setSearch('')} aria-label="Limpar busca" className="text-text-secondary hover:text-text-primary">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </label>
          <button
            type="button"
            aria-pressed={onlyCustom}
            onClick={() => setOnlyCustom((current) => !current)}
            className={clsx(
              'inline-flex h-10 items-center rounded-lg border px-3 text-[13px] transition-colors',
              onlyCustom ? 'border-primary/40 bg-primary/[0.10] text-text-primary' : 'border-white/[0.08] text-text-secondary hover:text-text-primary'
            )}
          >
            Com valor próprio ({customCount})
          </button>
        </div>

        {error ? (
          <p className="text-[13px] text-danger">{error instanceof Error ? error.message : 'Falha ao carregar as cidades.'}</p>
        ) : isPending ? (
          <ListPageSkeleton loadingLabel="Carregando cidades..." />
        ) : visible.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-text-secondary">
            {onlyCustom && !search ? 'Nenhuma cidade com valor próprio neste estado.' : 'Nenhuma cidade encontrada.'}
          </p>
        ) : (
          <ul className={clsx('max-h-[55vh] divide-y overflow-y-auto pr-1 [scrollbar-width:thin]', GLASS_DIVIDER, 'divide-white/[0.06]')}>
            {visible.map((city) => (
              <li key={city.city} className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] text-text-primary">{city.city}</span>
                  <span className={clsx('block text-[12px]', city.custom ? 'text-primary' : 'text-text-muted')}>
                    {city.custom ? 'Valor próprio' : 'Segue o estado'}
                  </span>
                </span>
                {city.custom && (
                  <button
                    type="button"
                    onClick={() => void save(city, null).catch((caught) => toast.error('Não foi possível salvar', { description: caught instanceof Error ? caught.message : undefined }))}
                    title="Voltar ao valor do estado"
                    className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12px] text-text-secondary hover:bg-white/[0.06] hover:text-text-primary"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Usar o do estado</span>
                  </button>
                )}
                <MoneyCell value={city.shippingValue} highlight={city.custom} onCommit={(value) => save(city, value)} ariaLabel={`Frete de ${city.city}`} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </ModalShell>
  );
};

// ─── Estados ──────────────────────────────────────────────────────────────────

/** Valor do frete cobrado do cliente: por estado e, se quiser, por cidade. */
const ShippingRatesPanel = () => {
  const queryClient = useQueryClient();
  const { data: states = [], isPending, error } = useQuery({ queryKey: ratesKey, queryFn: getShippingRates });
  const [openUf, setOpenUf] = useState<string | null>(null);
  const byUf = useMemo(() => new Map(states.map((state) => [state.uf, state])), [states]);
  const openState = openUf ? byUf.get(openUf) ?? null : null;

  const saveState = async (uf: string, value: number) => {
    const updated = await saveStateRate(uf, value);
    queryClient.setQueryData<StateRate[]>(ratesKey, (current) => current?.map((item) => (item.uf === uf ? { ...item, shippingValue: value } : item)));
    void queryClient.invalidateQueries({ queryKey: ['shipping', 'rates'] });
    const state = byUf.get(uf);
    const custom = state?.customCities ?? 0;
    toast.success(`${uf}: ${brl(value)}`, {
      description: `${updated} ${updated === 1 ? 'cidade atualizada' : 'cidades atualizadas'}${custom ? ` · ${custom} com valor próprio mantidas` : ''}.`
    });
  };

  if (error) {
    return (
      <div className="rounded-xl border border-danger/30 bg-danger/[0.07] px-4 py-3 text-sm text-danger">
        {error instanceof Error ? error.message : 'Não foi possível carregar os valores de frete.'}
      </div>
    );
  }
  if (isPending) {
    return (
      <SectionCard>
        <ListPageSkeleton loadingLabel="Carregando valores de frete..." />
      </SectionCard>
    );
  }

  return (
    <div className="space-y-5">
      <div className={clsx('flex items-start gap-3 px-4 py-3 text-[13px] text-text-secondary', GLASS_CARD)}>
        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <p>
          Valor do frete cobrado do cliente. Vale na hora para o checkout do WhatsApp e já vem preenchido na venda manual. O valor do estado vale para
          todas as cidades dele; abra o estado para dar um valor próprio a uma cidade.
        </p>
      </div>

      <div className="grid xl:grid-cols-2">
        {REGIONS.map((region, index) => {
          const regionStates = BRAZIL_STATES.filter((state) => state.region === region);
          return (
            <SectionCard
              key={region}
              className={clsx(
                'py-5',
                GLASS_DIVIDER,
                index === 0 && 'pt-0',
                index < 2 && 'xl:pt-0',
                index < REGIONS.length - 1 ? 'border-b' : 'pb-0',
                index >= LAST_ROW_START && 'xl:border-b-0 xl:pb-0',
                index % 2 === 0 ? 'xl:border-r xl:pr-6' : 'xl:pl-6'
              )}
              title={region}
              subtitle={`${regionStates.length} estados`}
            >
              <ul className="divide-y divide-line">
                {regionStates.map((info) => {
                  const state = byUf.get(info.code);
                  return (
                    <li key={info.code} className="flex items-center justify-between gap-3 py-2">
                      <button
                        type="button"
                        onClick={() => state && setOpenUf(info.code)}
                        disabled={!state}
                        className="group flex min-w-0 flex-1 items-center gap-2.5 rounded-md py-1 text-left disabled:opacity-50"
                      >
                        <span className="w-8 shrink-0 rounded-md bg-white/[0.06] py-0.5 text-center text-[11px] font-semibold text-text-primary">{info.code}</span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm text-text-primary group-hover:underline">{info.name}</span>
                          <span className="block text-[12px] text-text-muted">
                            {state ? `${state.cities} cidades${state.customCities ? ` · ${state.customCities} com valor próprio` : ''}` : 'Sem cidades na tabela'}
                          </span>
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-text-muted opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
                      </button>
                      {state && (
                        <MoneyCell value={state.shippingValue} onCommit={(value) => saveState(info.code, value)} ariaLabel={`Frete de ${info.name}`} />
                      )}
                    </li>
                  );
                })}
              </ul>
            </SectionCard>
          );
        })}
      </div>

      {openState && <CitiesDialog state={openState} onClose={() => setOpenUf(null)} />}
    </div>
  );
};

export default ShippingRatesPanel;
