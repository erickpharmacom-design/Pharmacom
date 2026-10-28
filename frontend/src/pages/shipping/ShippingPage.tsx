import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Save, Truck } from 'lucide-react';
import { toast } from 'sonner';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';
import { stateCarriersKey, useStateCarriers } from '@/hooks/useStateCarriers';
import { BRAZIL_STATES } from '@/services/locations.service';
import { saveStateCarriers } from '@/services/shipping.service';
import { CARRIERS, CARRIER_LABELS, type Carrier } from '@/utils/carrier';

const REGIONS = ['Norte', 'Nordeste', 'Centro-Oeste', 'Sudeste', 'Sul'] as const;

const CARRIER_RULES: Record<Carrier, string> = {
  jadlog: 'Menor cotação da Jadlog. Sem cotação, a etiqueta não é gerada.',
  loggi: 'Loggi Express. Sem cotação, vai pelos Correios (SEDEX → outro serviço → PAC).',
  correios: 'SEDEX → outro serviço dos Correios → PAC.',
};

const CARRIER_TONE: Record<Carrier, string> = {
  jadlog: 'border-rose-400/50 bg-rose-500/15 text-rose-100',
  loggi: 'border-sky-400/50 bg-sky-500/15 text-sky-100',
  correios: 'border-amber-400/50 bg-amber-500/15 text-amber-100',
};

interface CarrierToggleProps {
  value: Carrier | undefined;
  onChange: (carrier: Carrier) => void;
  size?: 'sm' | 'md';
  ariaLabel: string;
}

const CarrierToggle = ({ value, onChange, size = 'md', ariaLabel }: CarrierToggleProps) => (
  <div role="radiogroup" aria-label={ariaLabel} className="inline-flex rounded-lg border border-white/10 bg-white/[0.02] p-0.5">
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
            active ? CARRIER_TONE[carrier] : 'border-transparent text-text-secondary hover:text-white'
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
        className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-2 text-sm font-semibold text-text-secondary transition hover:bg-white/5 hover:text-white disabled:opacity-40"
      >
        <RotateCcw className="h-4 w-4" />
        Desfazer
      </button>
      <button
        type="button"
        onClick={() => void handleSave()}
        disabled={changed.length === 0 || saving}
        className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-background transition hover:bg-primary-dark disabled:opacity-40"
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
        description="Transportadora padrão por estado de entrega"
        action={saveBar}
        compact
      />

      <SectionCard>
        <div className="grid gap-3 md:grid-cols-3">
          {counts.map(({ carrier, total }) => (
            <div key={carrier} className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold ${CARRIER_TONE[carrier]}`}>
                  <Truck className="h-3.5 w-3.5" />
                  {CARRIER_LABELS[carrier]}
                </span>
                <span className="text-sm font-semibold tabular-nums text-white">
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
        <div className="rounded-xl border border-rose-400/30 bg-rose-500/[0.07] px-4 py-3 text-sm text-rose-200/90">
          {error instanceof Error ? error.message : 'Não foi possível carregar a configuração de envios.'}
        </div>
      ) : isLoading ? (
        <SectionCard>
          <ListPageSkeleton loadingLabel="Carregando estados..." />
        </SectionCard>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {REGIONS.map((region) => {
            const states = BRAZIL_STATES.filter((state) => state.region === region);
            const codes = states.map((state) => state.code);
            const shared = codes.every((code) => current(code) === current(codes[0])) ? current(codes[0]) : undefined;
            return (
              <SectionCard
                key={region}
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
                <ul className="divide-y divide-white/[0.05]">
                  {states.map((state) => {
                    const value = current(state.code);
                    const dirty = draft.has(state.code) && saved.get(state.code) !== draft.get(state.code);
                    return (
                      <li key={state.code} className="flex items-center justify-between gap-3 py-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="w-8 shrink-0 rounded-md bg-white/[0.06] py-0.5 text-center text-[11px] font-bold text-white">
                            {state.code}
                          </span>
                          <span className="truncate text-sm text-[#dbe7f7]">{state.name}</span>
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
    </div>
  );
};

export default ShippingPage;
