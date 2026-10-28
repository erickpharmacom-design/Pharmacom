import { Truck } from 'lucide-react';
import { CARRIERS, CARRIER_LABELS, type Carrier } from '@/utils/carrier';

interface CarrierPickerProps {
  /** Transportadora marcada (escolha do usuário ou a da regra). */
  selected: Carrier | null;
  /** Transportadora da regra para o estado; ganha o selo "Regra UF". */
  suggested: Carrier | null;
  /** UF usada na regra, para o selo e o texto de ajuda. */
  state: string;
  onSelect: (carrier: Carrier) => void;
  /** Texto quando não há UF para sugerir. */
  emptyHint: string;
}

/** Jadlog / Loggi / Correios, com a regra do estado já marcada. */
const CarrierPicker = ({ selected, suggested, state, onSelect, emptyHint }: CarrierPickerProps) => (
  <div role="radiogroup" aria-label="Transportadora">
    <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-[#9fb3c8]">Transportadora</span>
    <div className="grid grid-cols-3 gap-2">
      {CARRIERS.map((carrier) => {
        const active = selected === carrier;
        return (
          <button
            key={carrier}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onSelect(carrier)}
            className={`flex flex-col items-center gap-0.5 rounded-xl border px-2 py-2 text-xs font-semibold transition ${active ? 'border-primary/60 bg-primary/15 text-[#e5eef9]' : 'border-white/10 bg-white/[0.02] text-text-secondary hover:border-primary/30'}`}
          >
            <span className="inline-flex items-center gap-1.5"><Truck className="h-3.5 w-3.5" />{CARRIER_LABELS[carrier]}</span>
            {suggested === carrier && <span className="text-[10px] font-medium text-primary">Regra {state}</span>}
          </button>
        );
      })}
    </div>
    <p className="mt-2 text-[11px] text-[#9ec5df]">
      {suggested ? `Pré-selecionada pela regra do estado (${state}).` : emptyHint}
      {selected === 'loggi' ? ' Sem cotação da Loggi, vai pelos Correios.' : ''}
      {selected === 'jadlog' ? ' Sem cotação da Jadlog, a etiqueta não é gerada.' : ''}
    </p>
  </div>
);

export default CarrierPicker;
