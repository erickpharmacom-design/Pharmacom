import clsx from 'clsx';
import { GLASS_INPUT } from '@/styles/glass';

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/**
 * Valor em reais digitado como no app do banco: os dígitos entram pelos centavos
 * (1 → R$ 0,01, 1234 → R$ 12,34). value/onChange em reais; null = vazio.
 */
const MoneyInput = ({
  value,
  onChange,
  placeholder = 'R$ 0,00',
  allowNegative = false,
  className,
  autoFocus,
  id
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  placeholder?: string;
  allowNegative?: boolean;
  className?: string;
  autoFocus?: boolean;
  id?: string;
}) => {
  const negative = value !== null && value < 0;
  return (
    <input
      id={id}
      inputMode="numeric"
      autoFocus={autoFocus}
      placeholder={placeholder}
      value={value === null ? '' : `${negative ? '−' : ''}${brl(Math.abs(value))}`}
      onChange={(event) => {
        const raw = event.target.value;
        const digits = raw.replace(/\D/g, '').replace(/^0+/, '').slice(0, 13);
        if (!digits) return onChange(null);
        const minus = allowNegative && /[-−]/.test(raw);
        onChange(((minus ? -1 : 1) * Number(digits)) / 100);
      }}
      className={clsx('h-10 w-full px-3 text-[14px] tabular-nums text-text-primary placeholder:text-text-muted', GLASS_INPUT, className)}
    />
  );
};

export default MoneyInput;
