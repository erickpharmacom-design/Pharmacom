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

/** Jadlog / Loggi / Correios / J&T Express, com a regra do estado já marcada. */
const CarrierPicker = ({ selected, suggested, state, onSelect, emptyHint }: CarrierPickerProps) => (
  <div role="radiogroup" aria-label="Transportadora">
    <span className="mb-1.5 block text-[13px] text-text-secondary">Transportadora</span>
    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
      {CARRIERS.map((carrier) => {
        const active = selected === carrier;
        return (
          <button
            key={carrier}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onSelect(carrier)}
            className={`flex flex-col items-center gap-0.5 rounded-md px-2 py-2 text-[13px] transition-colors ${
              active
                ? 'bg-white/[0.08] font-medium text-text-primary ring-1 ring-primary/50'
                : 'text-text-secondary hover:bg-white/[0.04] hover:text-text-primary'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Truck className="h-3.5 w-3.5" />
              {CARRIER_LABELS[carrier]}
            </span>
            {suggested === carrier && <span className="text-[11px] text-primary">Regra {state}</span>}
          </button>
        );
      })}
    </div>
    <p className="mt-1.5 text-[12.5px] text-text-secondary">
      {suggested ? `Pré-selecionada pela regra do estado (${state}).` : emptyHint}
      {selected === 'loggi' ? ' Sem cotação da Loggi, vai pelos Correios.' : ''}
      {selected === 'jadlog' ? ' Sem cotação da Jadlog, a etiqueta não é gerada.' : ''}
      {selected === 'jt' ? ' Sem cotação da J&T, vai pelos Correios.' : ''}
    </p>
  </div>
);

export default CarrierPicker;
