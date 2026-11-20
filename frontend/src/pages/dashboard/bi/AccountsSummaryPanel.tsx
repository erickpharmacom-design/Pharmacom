import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Landmark, Star } from 'lucide-react';
import { getAccounts } from '@/services/finance-accounts.service';
import { errorMessage } from '../dashboardQueries';
import { brl } from './format';
import { ErrorState, Panel, PanelHeader, SkeletonBlock } from './ui';
import { useExportSheets } from './excelExport';

/** Saldo de hoje em cada conta, com atalho para a tela Contas (mesmo cache da tela). */
const AccountsSummaryPanel = () => {
  const { data, error, isPending, refetch } = useQuery({
    queryKey: ['finance', 'accounts', 'today'],
    queryFn: () => getAccounts(),
    refetchInterval: 120_000
  });
  const accounts = (data?.accounts ?? []).filter((item) => item.isActive);
  useExportSheets(
    'finance.accounts',
    useMemo(
      () =>
        data
          ? [
              {
                name: 'Saldo nas contas',
                columns: [{ label: 'Conta', width: 28 }, { label: 'Saldo hoje', kind: 'money' as const }],
                rows: [...data.accounts.filter((item) => item.isActive).map((account) => [account.name, account.balance]), ['Total', data.total]]
              }
            ]
          : null,
      [data]
    )
  );

  return (
    <Panel>
      <PanelHeader
        title="Saldo nas contas"
        subtitle="Hoje, em cada conta"
        action={
          <Link
            to="/finance/accounts"
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-[13px] font-medium text-on-primary hover:bg-primary-hover"
          >
            <Landmark className="h-4 w-4" /> Abrir Contas <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        }
      />
      {isPending ? (
        <SkeletonBlock height={90} />
      ) : error && !data ? (
        <ErrorState message={errorMessage(error, 'Falha ao carregar as contas.')} onRetry={() => void refetch()} />
      ) : data ? (
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <div className="rounded-xl bg-primary/[0.08] px-3.5 py-3">
            <p className="text-[12.5px] text-text-secondary">Total</p>
            <p className={clsx('mt-0.5 text-[18px] font-semibold tabular-nums', data.total < 0 ? 'text-danger' : 'text-primary')}>{brl(data.total)}</p>
          </div>
          {accounts.map((account) => (
            <Link key={account.id} to="/finance/accounts" className="rounded-xl bg-background/60 px-3.5 py-3 hover:bg-white/[0.04]">
              <p className="flex items-center gap-1 truncate text-[12.5px] text-text-secondary">
                {account.isCentral && <Star className="h-3 w-3 shrink-0 fill-warn text-warn" aria-label="Caixa central" />}
                {account.name}
              </p>
              <p className={clsx('mt-0.5 text-[18px] font-semibold tabular-nums', (account.balance ?? 0) < 0 ? 'text-danger' : 'text-text-primary')}>
                {account.balance === null ? '—' : brl(account.balance)}
              </p>
            </Link>
          ))}
        </div>
      ) : null}
    </Panel>
  );
};

export default AccountsSummaryPanel;
