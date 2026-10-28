import { AlertTriangle, Wallet } from 'lucide-react';
import { formatCurrency } from '@/utils/format';
import { errorMessage, useMelhorEnvioBalance } from './dashboardQueries';

/** Abaixo disso o saldo fica em alerta: pode faltar para os próximos fretes. */
export const LOW_BALANCE = 100;

/** Saldo da conta do Melhor Envio, que paga as etiquetas. */
const MelhorEnvioBalanceCard = () => {
  const { data, error, isLoading } = useMelhorEnvioBalance();
  const low = data ? data.balance < LOW_BALANCE : false;

  const details = data
    ? [
        data.reserved ? `${formatCurrency(data.reserved)} reservado` : null,
        data.debts ? `${formatCurrency(data.debts)} em débito` : null,
      ].filter(Boolean).join(' · ')
    : '';

  return (
    <div
      className={`flex min-w-[13rem] items-center gap-3 rounded-xl border px-3.5 py-2.5 ${
        low ? 'border-warn/40 bg-warn/[0.08]' : 'border-line'
      }`}
      title={low ? 'Saldo baixo: recarregue para não travar as etiquetas.' : undefined}
    >
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
          low ? 'bg-warn/15 text-warn' : 'bg-primary/10 text-primary'
        }`}
      >
        {low ? <AlertTriangle className="h-4 w-4" /> : <Wallet className="h-4 w-4" />}
      </span>
      <div className="min-w-0">
        <p className="text-[12.5px] text-text-secondary">Saldo Melhor Envio</p>
        {isLoading ? (
          <div className="mt-1 h-5 w-24 animate-pulse rounded bg-white/[0.08]" />
        ) : error ? (
          <p className="text-[12.5px] text-danger">{errorMessage(error, 'Saldo indisponível.')}</p>
        ) : data ? (
          <>
            <p className={`text-lg font-semibold tabular-nums leading-tight ${low ? 'text-warn' : 'text-text-primary'}`}>
              {formatCurrency(data.balance)}
            </p>
            {(details || low) && (
              <p className="text-[12px] text-text-secondary">{low ? 'Saldo baixo' : details}</p>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
};

export default MelhorEnvioBalanceCard;
