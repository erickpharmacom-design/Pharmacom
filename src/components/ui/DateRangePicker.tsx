import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar as CalendarIcon, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';

const VIEWPORT_MARGIN = 8;

/**
 * Reposiciona o painel flutuante depois que ele já foi montado (e por isso já
 * tem altura real para medir), abrindo para cima quando não há espaço embaixo
 * do gatilho — evita que o calendário fique cortado na parte de baixo da tela.
 */
const positionFloatingPanel = (
  triggerEl: HTMLElement,
  panelEl: HTMLElement,
  panelWidth: number
) => {
  const triggerRect = triggerEl.getBoundingClientRect();
  const panelHeight = panelEl.offsetHeight;
  const spaceBelow = window.innerHeight - triggerRect.bottom - VIEWPORT_MARGIN;
  const spaceAbove = triggerRect.top - VIEWPORT_MARGIN;

  const top =
    panelHeight <= spaceBelow || spaceBelow >= spaceAbove
      ? triggerRect.bottom + 6
      : triggerRect.top - panelHeight - 6;

  return {
    top: Math.max(VIEWPORT_MARGIN, Math.min(top, window.innerHeight - panelHeight - VIEWPORT_MARGIN)),
    left: Math.max(VIEWPORT_MARGIN, Math.min(triggerRect.left, window.innerWidth - panelWidth - VIEWPORT_MARGIN))
  };
};

export const toIsoDate = (d: Date) => d.toISOString().slice(0, 10);

export const formatDateRange = (start: Date, end: Date) => {
  const fmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });
  return `${fmt.format(start)} – ${fmt.format(end)}`;
};

const MONTH_PT = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

const calDayIso = (y: number, m: number, d: number) =>
  `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

const MIN_CALENDAR_YEAR = 2015;
const MAX_CALENDAR_YEAR = 2035;

export const MiniCalendar = ({
  value, min, max, rangeStart, rangeEnd, onChange, onClose,
}: {
  value: string; min?: string; max?: string;
  rangeStart?: string; rangeEnd?: string;
  onChange: (iso: string) => void; onClose: () => void;
}) => {
  const seed = value ? new Date(value + 'T00:00:00') : new Date();
  const [year, setYear] = useState(seed.getFullYear());
  const [month, setMonth] = useState(seed.getMonth());
  const [pickingYear, setPickingYear] = useState(false);

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startOffset = (new Date(year, month, 1).getDay() + 6) % 7;

  const atMinBound = year <= MIN_CALENDAR_YEAR && month === 0;
  const atMaxBound = year >= MAX_CALENDAR_YEAR && month === 11;

  const prev = () => {
    if (atMinBound) return;
    if (month === 0) { setYear(y => y - 1); setMonth(11); } else setMonth(m => m - 1);
  };
  const next = () => {
    if (atMaxBound) return;
    if (month === 11) { setYear(y => y + 1); setMonth(0); } else setMonth(m => m + 1);
  };

  const cells: (number | null)[] = [
    ...Array(startOffset).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7) cells.push(null);

  const rs = rangeStart && rangeEnd && rangeStart <= rangeEnd ? rangeStart : undefined;
  const re = rangeStart && rangeEnd && rangeStart <= rangeEnd ? rangeEnd : undefined;

  const yearOptions = Array.from(
    { length: MAX_CALENDAR_YEAR - MIN_CALENDAR_YEAR + 1 },
    (_, i) => MAX_CALENDAR_YEAR - i
  );

  return (
    <div className="w-[248px] select-none p-3.5">
      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={prev}
          disabled={atMinBound}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-[#5a7a9a] transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setPickingYear((current) => !current)}
          className="rounded-lg px-2 py-1 text-[13px] font-semibold capitalize text-white transition hover:bg-white/10"
        >
          {MONTH_PT[month]} {year}
        </button>
        <button
          type="button"
          onClick={next}
          disabled={atMaxBound}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-[#5a7a9a] transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {pickingYear ? (
        <div className="grid max-h-[224px] grid-cols-3 gap-1 overflow-y-auto pr-0.5">
          {yearOptions.map((yearOption) => (
            <button
              key={yearOption}
              type="button"
              onClick={() => {
                setYear(yearOption);
                setPickingYear(false);
              }}
              className={[
                'rounded-lg px-2 py-2 text-[13px] transition',
                yearOption === year
                  ? 'bg-primary font-semibold text-white shadow-sm shadow-primary/30'
                  : 'text-[#c0d4ec] hover:bg-white/10 hover:text-white'
              ].join(' ')}
            >
              {yearOption}
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="mb-1 grid grid-cols-7 text-center">
            {['S','T','Q','Q','S','S','D'].map((d, i) => (
              <span key={i} className="py-1 text-[10px] font-bold text-[#3a5a78]">{d}</span>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {cells.map((day, i) => {
              if (!day) return <span key={`e${i}`} className="h-8" />;
              const iso = calDayIso(year, month, day);
              const isSelected = iso === value;
              const isDisabled = Boolean((min && iso < min) || (max && iso > max));
              const inRange = rs && re ? iso > rs && iso < re : false;
              const isRangeStart = !isSelected && rs ? iso === rs : false;
              const isRangeEnd = !isSelected && re ? iso === re : false;

              return (
                <button
                  key={day}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => { onChange(iso); onClose(); }}
                  className={[
                    'flex h-8 w-full items-center justify-center text-[13px] transition',
                    isDisabled ? 'cursor-not-allowed text-[#253545]' :
                    isSelected ? 'cursor-pointer rounded-lg bg-primary font-semibold text-white shadow-sm shadow-primary/30' :
                    isRangeStart ? 'cursor-pointer rounded-l-lg bg-primary/20 text-[#9dd3fa]' :
                    isRangeEnd ? 'cursor-pointer rounded-r-lg bg-primary/20 text-[#9dd3fa]' :
                    inRange ? 'cursor-pointer bg-primary/10 text-[#b8d8f8]' :
                    'cursor-pointer rounded-lg text-[#c0d4ec] hover:bg-white/10 hover:text-white',
                  ].join(' ')}
                >
                  {day}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

export const DatePickerButton = ({
  label, value, min, max, rangeStart, rangeEnd, onChange,
}: {
  label: string; value: string; min?: string; max?: string;
  rangeStart?: string; rangeEnd?: string;
  onChange: (iso: string) => void;
}) => {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });

  const openPicker = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    setPos({ top: rect.bottom + 6, left: Math.min(rect.left, window.innerWidth - 264) });
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !panelRef.current) return;
    setPos(positionFloatingPanel(triggerRef.current, panelRef.current, 248));
  }, [open]);

  const display = value
    ? new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(new Date(value + 'T00:00:00'))
    : '—';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={openPicker}
        className={[
          'flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition',
          open ? 'border-primary/50 bg-primary/10 text-[#9dd3fa]'
               : 'border-white/10 bg-white/[0.04] text-[#c8daf0] hover:border-white/20 hover:text-white',
        ].join(' ')}
      >
        <span className="font-medium text-[#4a6a88]">{label}</span>
        <span className="font-semibold">{display}</span>
        <ChevronDown className={['h-3 w-3 text-[#4a6a88] transition-transform duration-150', open ? 'rotate-180' : ''].join(' ')} />
      </button>
      {open && createPortal(
        <>
          <div className="fixed inset-0 z-[998]" onClick={() => setOpen(false)} />
          <div
            ref={panelRef}
            style={{ top: pos.top, left: pos.left }}
            className="fixed z-[999] rounded-xl border border-white/10 bg-[#0b1622] shadow-2xl shadow-black/70"
          >
            <MiniCalendar
              value={value} min={min} max={max}
              rangeStart={rangeStart} rangeEnd={rangeEnd}
              onChange={(iso) => { onChange(iso); setOpen(false); }}
              onClose={() => setOpen(false)}
            />
          </div>
        </>,
        document.body
      )}
    </>
  );
};

/**
 * Campo de data único no estilo dos inputs de formulário (não um filtro em pílula
 * como o DatePickerButton acima), usando o mesmo MiniCalendar como seletor.
 */
export const DateField = ({
  value,
  onChange,
  placeholder = 'Selecionar data',
  min,
  max
}: {
  value: string;
  onChange: (iso: string) => void;
  placeholder?: string;
  min?: string;
  max?: string;
}) => {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });

  const openPicker = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    setPos({ top: rect.bottom + 6, left: rect.left });
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !panelRef.current) return;
    setPos(positionFloatingPanel(triggerRef.current, panelRef.current, 248));
  }, [open]);

  const display = value
    ? new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(
        new Date(`${value}T00:00:00`)
      )
    : '';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={openPicker}
        className={[
          'flex w-full min-w-0 items-center justify-between gap-2 rounded-lg border bg-surface/70 px-4 py-3 text-left text-sm transition focus:outline-none focus:ring-4 focus:ring-primary/25',
          open ? 'border-primary/80' : 'border-white/12 hover:border-white/25'
        ].join(' ')}
      >
        <span className={display ? 'text-[#eef3f9]' : 'text-[#8fa0b8]'}>{display || placeholder}</span>
        <CalendarIcon className="h-4 w-4 shrink-0 text-[#7f93ac]" />
      </button>
      {open && createPortal(
        <>
          <div className="fixed inset-0 z-[10000]" onClick={() => setOpen(false)} />
          <div
            ref={panelRef}
            style={{ top: pos.top, left: pos.left }}
            className="fixed z-[10001] rounded-xl border border-white/10 bg-[#0b1622] shadow-2xl shadow-black/70"
          >
            <MiniCalendar
              value={value}
              min={min}
              max={max}
              onChange={onChange}
              onClose={() => setOpen(false)}
            />
          </div>
        </>,
        document.body
      )}
    </>
  );
};
