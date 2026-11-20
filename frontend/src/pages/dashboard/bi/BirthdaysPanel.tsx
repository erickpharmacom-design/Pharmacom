import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { useQuery } from '@tanstack/react-query';
import { Cake, ChevronLeft, ChevronRight, MessageCircle } from 'lucide-react';
import { getBirthdays } from '@/services/birthdays.service';
import { formatPhoneBR } from '@/utils/format';
import { errorMessage } from '../dashboardQueries';
import { capitalize, MONTH_LONG } from './format';
import { EmptyState, ErrorState, Panel, PanelHeader, SkeletonBlock } from './ui';
import { useExportSheets } from './excelExport';

const pad = (value: number) => String(value).padStart(2, '0');

/** Aniversariantes do mês (cadastro de clientes), com atalho para o WhatsApp. */
const BirthdaysPanel = () => {
  const today = new Date();
  const currentMonth = today.getMonth() + 1;
  const [month, setMonth] = useState(currentMonth);
  const query = useQuery({
    queryKey: ['birthdays', month],
    queryFn: () => getBirthdays(month),
    staleTime: 10 * 60_000
  });
  const clients = query.data?.clients ?? [];
  const shift = (delta: number) => setMonth((value) => ((value - 1 + delta + 12) % 12) + 1);
  const isToday = (day: number) => month === currentMonth && day === today.getDate();
  const isPast = (day: number) => month === currentMonth && day < today.getDate();
  const birthdays = query.data;
  useExportSheets(
    'clients.birthdays',
    useMemo(
      () =>
        birthdays
          ? [
              {
                name: `Aniversariantes ${capitalize(MONTH_LONG[month - 1])}`,
                columns: [
                  { label: 'Dia', width: 8 },
                  { label: 'Cliente', width: 32 },
                  { label: 'Idade', kind: 'int' as const, width: 8 },
                  { label: 'Telefone', width: 16 }
                ],
                rows: birthdays.clients.map((client) => [
                  `${pad(client.day)}/${pad(month)}`,
                  client.name || 'Cliente sem nome',
                  client.age !== null && client.age > 0 && client.age < 120 ? client.age : null,
                  client.phone ? formatPhoneBR(client.phone.replace(/\D/g, '')) : ''
                ])
              }
            ]
          : null,
      [birthdays, month]
    )
  );

  return (
    <Panel>
      <PanelHeader
        title="Aniversariantes do mês"
        subtitle={
          query.isPending
            ? 'Carregando…'
            : `${clients.length} ${clients.length === 1 ? 'cliente' : 'clientes'} · só quem tem data de nascimento no cadastro`
        }
        action={
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => shift(-1)}
              className="flex h-8 w-8 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-white/[0.06] hover:text-text-primary"
              aria-label="Mês anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setMonth(currentMonth)}
              className="min-w-[96px] rounded-md px-2 py-1 text-center text-[13px] font-medium text-text-primary hover:bg-white/[0.06]"
              title="Voltar para o mês atual"
            >
              {capitalize(MONTH_LONG[month - 1])}
            </button>
            <button
              type="button"
              onClick={() => shift(1)}
              className="flex h-8 w-8 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-white/[0.06] hover:text-text-primary"
              aria-label="Próximo mês"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        }
      />
      {query.isPending ? (
        <SkeletonBlock height={160} />
      ) : query.error && !query.data ? (
        <ErrorState message={errorMessage(query.error, 'Falha ao carregar os aniversariantes.')} onRetry={() => void query.refetch()} />
      ) : clients.length === 0 ? (
        <EmptyState>Nenhum aniversariante em {MONTH_LONG[month - 1]}.</EmptyState>
      ) : (
        <ul className="grid max-h-[420px] grid-cols-1 gap-2 overflow-y-auto [scrollbar-width:thin] sm:grid-cols-2 xl:grid-cols-3">
          {clients.map((client) => {
            const phone = (client.phone ?? '').replace(/\D/g, '');
            return (
              <li
                key={client.clientId}
                className={clsx(
                  'flex items-center gap-3 rounded-xl border px-3 py-2.5',
                  isToday(client.day) ? 'border-primary/40 bg-primary/[0.07]' : 'border-white/[0.06]',
                  isPast(client.day) && 'opacity-60'
                )}
              >
                <span
                  className={clsx(
                    'flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-lg text-center leading-none',
                    isToday(client.day) ? 'bg-primary text-background' : 'bg-white/[0.05] text-text-primary'
                  )}
                >
                  {isToday(client.day) ? <Cake className="h-4 w-4" aria-label="Hoje" /> : <span className="text-[15px] font-semibold tabular-nums">{pad(client.day)}</span>}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium text-text-primary">{client.name || 'Cliente sem nome'}</span>
                  <span className="block truncate text-[12.5px] tabular-nums text-text-secondary">
                    {isToday(client.day) ? 'Hoje' : `${pad(client.day)}/${pad(month)}`}
                    {client.age !== null && client.age > 0 && client.age < 120 ? ` · ${client.age} anos` : ''}
                    {phone ? ` · ${formatPhoneBR(phone)}` : ''}
                  </span>
                </span>
                {phone && (
                  <a
                    href={`https://wa.me/${phone}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-white/[0.06] hover:text-primary"
                    aria-label={`Abrir WhatsApp de ${client.name}`}
                    title="Abrir no WhatsApp"
                  >
                    <MessageCircle className="h-4 w-4" />
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
};

export default BirthdaysPanel;
