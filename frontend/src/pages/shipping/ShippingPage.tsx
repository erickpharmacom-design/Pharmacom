import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { RotateCcw, Save, Truck } from 'lucide-react';
import { toast } from 'sonner';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';
import { stateCarriersKey, useStateCarriers } from '@/hooks/useStateCarriers';
import { BRAZIL_STATES } from '@/services/locations.service';
import { saveStateCarriers } from '@/services/shipping.service';
import { CARRIERS, CARRIER_LABELS, type Carrier } from '@/utils/carrier';
import { GLASS_DIVIDER } from '@/styles/glass';
import ShippingRatesPanel from './ShippingRatesPanel';

const REGIONS = ['Norte', 'Nordeste', 'Centro-Oeste', 'Sudeste', 'Sul'] as const;
/** Primeira região da última linha no PC (2 colunas): ela não tem linha embaixo. */
const LAST_ROW_START = REGIONS.length - (REGIONS.length % 2 || 2);

const CARRIER_RULES: Record<Carrier, string> = {
  jadlog: 'Menor cotação da Jadlog. Sem cotação, a etiqueta não é gerada.',
  loggi: 'Loggi Express. Sem cotação, vai pelos Correios (SEDEX → outro serviço → PAC).',
  correios: 'SEDEX → outro serviço dos Correios → PAC.',
  jt: 'J&T Express Standard. Sem cotação, vai pelos Correios (SEDEX → outro serviço → PAC).',
};

// Tons do tema (servem no claro e no escuro): cada transportadora com uma cor fixa.
const CARRIER_TONE: Record<Carrier, string> = {
  jadlog: 'border-danger/40 bg-danger/10 text-danger',
  loggi: 'border-primary/40 bg-primary/10 text-primary',
  correios: 'border-warn/40 bg-warn/10 text-warn',
  jt: 'border-ok/40 bg-ok/10 text-ok',
};

interface CarrierToggleProps {
  value: Carrier | undefined;
  onChange: (carrier: Carrier) => void;
  size?: 'sm' | 'md';
  ariaLabel: string;
}

const CarrierToggle = ({ value, onChange, size = 'md', ariaLabel }: CarrierToggleProps) => (
  <div role="radiogroup" aria-label={ariaLabel} className="inline-flex rounded-lg border border-line p-0.5">
    {CARRIERS.map((carrier) => {
      const active = value === carrier;
      return (
        <button
          key={carrier}
          type="button"
          role="radio"
          aria-checked={active}
          onClick={() => onChange(carrier)}
          className={`rounded-md border font-semibold transition ${size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'} ${
            active ? CARRIER_TONE[carrier] : 'border-transparent text-text-secondary hover:text-text-primary'
          }`}
        >
          {CARRIER_LABELS[carrier]}
        </button>
      );
    })}
  </div>
);

/** Transportadora padrão de cada estado de entrega: usada na etiqueta e pré-selecionada nas vendas. */
const ShippingPage = () => {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tab: 'carriers' | 'rates' = params.get('aba') === 'frete' ? 'rates' : 'carriers';
  const { map: saved, isLoading, error } = useStateCarriers();
  const [draft, setDraft] = useState<Map<string, Carrier>>(new Map());
  const [saving, setSaving] = useState(false);

  const current = (state: string) => draft.get(state) ?? saved.get(state);
  const changed = useMemo(
    () => [...draft].filter(([state, carrier]) => saved.get(state) !== carrier),
    [draft, saved]
  );

  const setCarrier = (states: string[], carrier: Carrier) =>
    setDraft((previous) => {
      const next = new Map(previous);
      for (const state of states) next.set(state, carrier);
      return next;
    });

  const counts = CARRIERS.map((carrier) => ({
    carrier,
    total: BRAZIL_STATES.filter((state) => current(state.code) === carrier).length,
  }));

  const handleSave = async () => {
    if (changed.length === 0 || saving) return;
    setSaving(true);
    try {
      const items = await saveStateCarriers(changed.map(([state, carrier]) => ({ state, carrier })));
      queryClient.setQueryData(stateCarriersKey, items);
      setDraft(new Map());
      toast.success('Envios atualizados', {
        description: `${changed.length} estado${changed.length > 1 ? 's' : ''} alterado${changed.length > 1 ? 's' : ''}. Vale para as próximas etiquetas.`,
      });
    } catch (caught) {
      toast.error('Não foi possível salvar', {
        description: caught instanceof Error ? caught.message : 'Tente novamente.',
      });
    } finally {
      setSaving(false);
    }
  };

  const saveBar = (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => setDraft(new Map())}
        disabled={changed.length === 0 || saving}
        className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-sm font-medium text-text-secondary transition hover:bg-white/[0.04] hover:text-text-primary disabled:opacity-40"
      >
        <RotateCcw className="h-4 w-4" />
        Desfazer
      </button>
      <button
        type="button"
        onClick={() => void handleSave()}
        disabled={changed.length === 0 || saving}
        className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-on-primary transition hover:bg-primary-hover disabled:opacity-40"
      >
        <Save className="h-4 w-4" />
        {saving ? 'Salvando...' : changed.length > 0 ? `Salvar (${changed.length})` : 'Salvar'}
      </button>
    </div>
  );

  return (
    <div className="space-y-5 lg:space-y-6">
      <PageHeader
        title="Envios"
        description={tab === 'rates' ? 'Valor do frete por estado e cidade' : 'Transportadora padrão por estado de entrega'}
        action={tab === 'carriers' ? saveBar : undefined}
        compact
      />

      <nav className="flex gap-1 border-b border-white/[0.06]" aria-label="Áreas de envios">
        {(
          [
            { id: 'carriers', label: 'Transportadora' },
            { id: 'rates', label: 'Valor do frete' }
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setParams(item.id === 'rates' ? { aba: 'frete' } : {})}
            aria-current={tab === item.id ? 'page' : undefined}
            className={clsx(
              '-mb-px border-b-2 px-3 pb-2.5 pt-1 text-[14px] transition-colors',
              tab === item.id ? 'border-primary font-medium text-text-primary' : 'border-transparent text-text-secondary hover:text-text-primary'
            )}
          >
            {item.label}
            {item.id === 'carriers' && changed.length > 0 && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-primary align-middle" />}
          </button>
        ))}
      </nav>

      {tab === 'rates' ? (
        <ShippingRatesPanel />
      ) : (
        <>

      <SectionCard>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {counts.map(({ carrier, total }) => (
            <div key={carrier} className="rounded-xl border border-line p-3">
              <div className="flex items-center justify-between gap-2">
                <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold ${CARRIER_TONE[carrier]}`}>
                  <Truck className="h-3.5 w-3.5" />
                  {CARRIER_LABELS[carrier]}
                </span>
                <span className="text-sm font-semibold tabular-nums text-text-primary">
                  {total} estado{total === 1 ? '' : 's'}
                </span>
              </div>
              <p className="mt-2 text-xs text-text-secondary">{CARRIER_RULES[carrier]}</p>
            </div>
          ))}
        </div>
        <p className="text-xs text-text-secondary">
          A transportadora do estado vem marcada na venda manual e no envio do catálogo, e é a usada na etiqueta quando
          ninguém escolhe outra. Mudanças valem para as próximas etiquetas em até 1 minuto.
        </p>
      </SectionCard>

      {error ? (
        <div className="rounded-xl border border-danger/30 bg-danger/[0.07] px-4 py-3 text-sm text-danger">
          {error instanceof Error ? error.message : 'Não foi possível carregar a configuração de envios.'}
        </div>
      ) : isLoading ? (
        <SectionCard>
          <ListPageSkeleton loadingLabel="Carregando estados..." />
        </SectionCard>
      ) : (
        // Regiões separadas por linhas em cruz: vertical entre as colunas, horizontal entre as linhas.
        <div className="grid xl:grid-cols-2">
          {REGIONS.map((region, index) => {
            const states = BRAZIL_STATES.filter((state) => state.region === region);
            const codes = states.map((state) => state.code);
            const shared = codes.every((code) => current(code) === current(codes[0])) ? current(codes[0]) : undefined;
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
                subtitle={`${states.length} estados`}
                action={
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-text-secondary">Todos:</span>
                    <CarrierToggle
                      value={shared}
                      onChange={(carrier) => setCarrier(codes, carrier)}
                      size="sm"
                      ariaLabel={`Transportadora de todos os estados do ${region}`}
                    />
                  </div>
                }
              >
                <ul className="divide-y divide-line">
                  {states.map((state) => {
                    const value = current(state.code);
                    const dirty = draft.has(state.code) && saved.get(state.code) !== draft.get(state.code);
                    return (
                      <li key={state.code} className="flex items-center justify-between gap-3 py-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="w-8 shrink-0 rounded-md bg-white/[0.06] py-0.5 text-center text-[11px] font-semibold text-text-primary">
                            {state.code}
                          </span>
                          <span className="truncate text-sm text-text-primary">{state.name}</span>
                          {dirty && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" title="Alterado, ainda não salvo" />}
                        </div>
                        <CarrierToggle
                          value={value}
                          onChange={(carrier) => setCarrier([state.code], carrier)}
                          ariaLabel={`Transportadora de ${state.name}`}
                        />
                      </li>
                    );
                  })}
                </ul>
              </SectionCard>
            );
          })}
        </div>
      )}
        </>
      )}
    </div>
  );
};

export default ShippingPage;
