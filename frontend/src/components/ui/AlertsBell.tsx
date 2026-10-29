import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ArrowLeft, Bell, CheckCheck, History, X } from 'lucide-react';
import { GLASS_POPOVER } from '@/styles/glass';
import { useAlertReads, useAttentionAlerts } from '@/pages/dashboard/bi/alerts';
import AlertHistoryList from './AlertHistoryList';

interface AlertsBellProps {
  /** Classes do botão (o menu lateral e a barra do celular usam estilos diferentes). */
  className?: string;
  /** Texto ao lado do ícone (menu lateral aberto). */
  children?: ReactNode;
  side?: 'right' | 'bottom';
}

/** Sino com os pontos de atenção pendentes: limpar tira da tela e guarda no histórico. */
const AlertsBell = ({ className, children, side = 'right' }: AlertsBellProps) => {
  const navigate = useNavigate();
  const { alerts, loading, settled } = useAttentionAlerts();
  const { isRead, clear, history } = useAlertReads(alerts, settled);
  const [view, setView] = useState<'pending' | 'history'>('pending');
  const pending = alerts.filter((alert) => !isRead(alert));
  const hasDanger = pending.some((alert) => alert.tone === 'danger');

  return (
    <DropdownMenu.Root modal={false} onOpenChange={(open) => !open && setView('pending')}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className={clsx('relative', className)}
          aria-label={pending.length ? `Pontos de atenção: ${pending.length} pendentes` : 'Pontos de atenção'}
          title="Pontos de atenção"
        >
          <span className="relative flex shrink-0">
            <Bell className={clsx('h-[18px] w-[18px]', pending.length > 0 && 'text-text-primary')} strokeWidth={1.8} />
            {pending.length > 0 && (
              <span
                className={clsx(
                  'absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums text-[#fff] ring-2 ring-background',
                  hasDanger ? 'bg-danger' : 'bg-warn'
                )}
              >
                {pending.length > 9 ? '9+' : pending.length}
              </span>
            )}
          </span>
          {children}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side={side}
          align="end"
          sideOffset={10}
          collisionPadding={12}
          // "Limpar" tira o item da lista e o foco sai do menu: isso não deve fechá-lo.
          onFocusOutside={(event) => event.preventDefault()}
          className={clsx('z-[1000] w-[min(380px,calc(100vw-24px))] overflow-hidden rounded-xl p-1', GLASS_POPOVER)}
        >
          <div className="flex items-center justify-between gap-3 px-3 pb-2 pt-2.5">
            {view === 'history' ? (
              <button
                type="button"
                onClick={() => setView('pending')}
                className="-ml-1 inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-[14px] font-semibold text-text-primary hover:bg-white/[0.06]"
              >
                <ArrowLeft className="h-4 w-4" /> Histórico
              </button>
            ) : (
              <div>
                <p className="text-[14px] font-semibold text-text-primary">Pontos de atenção</p>
                <p className="text-[12px] text-text-secondary">
                  {loading ? 'Carregando…' : pending.length ? `${pending.length} ${pending.length === 1 ? 'pendente' : 'pendentes'}` : 'Tudo limpo'}
                </p>
              </div>
            )}
            {view === 'pending' && pending.length > 0 && (
              <button
                type="button"
                onClick={() => clear(pending)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium text-primary transition-colors hover:bg-primary/10"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Limpar tudo
              </button>
            )}
          </div>

          {view === 'history' ? (
            <div className="max-h-[60vh] overflow-y-auto [scrollbar-width:thin]">
              <AlertHistoryList items={history} />
            </div>
          ) : pending.length === 0 ? (
            <p className="px-3 pb-4 pt-2 text-[13px] text-text-secondary">{loading ? 'Verificando…' : 'Nenhum ponto de atenção pendente.'}</p>
          ) : (
            <div className="max-h-[60vh] overflow-y-auto [scrollbar-width:thin]">
              {pending.map((alert) => (
                <DropdownMenu.Item
                  key={alert.key}
                  onSelect={() => {
                    if (alert.to) navigate(alert.to);
                  }}
                  className="group flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 outline-none data-[highlighted]:bg-white/[0.06]"
                >
                  <span
                    className={clsx(
                      'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                      alert.tone === 'danger' ? 'bg-danger/10 text-danger' : 'bg-warn/10 text-warn'
                    )}
                  >
                    <alert.icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium text-text-primary">{alert.label}</span>
                    <span className="mt-0.5 block text-[12px] leading-snug text-text-secondary">{alert.detail}</span>
                    <span className="mt-1.5 flex items-center gap-2">
                      <span
                        className={clsx(
                          'rounded-full px-2 py-0.5 text-[11.5px] font-medium tabular-nums',
                          alert.tone === 'danger' ? 'bg-danger/10 text-danger' : 'bg-warn/10 text-warn'
                        )}
                      >
                        {alert.value}
                      </span>
                      <button
                        type="button"
                        // Sem isto o item também é "selecionado" (abre o link e fecha o menu).
                        onPointerDown={(event) => event.stopPropagation()}
                        onPointerUp={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          clear([alert]);
                        }}
                        className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11.5px] font-medium text-text-secondary transition-colors hover:bg-white/[0.08] hover:text-text-primary"
                      >
                        <X className="h-3 w-3" /> Limpar
                      </button>
                    </span>
                  </span>
                </DropdownMenu.Item>
              ))}
            </div>
          )}

          {view === 'pending' && (
            <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] px-3 py-2">
              <p className="text-[11.5px] text-text-muted">Limpo some daqui; se o ponto mudar, volta.</p>
              <button
                type="button"
                onClick={() => setView('history')}
                className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[12px] font-medium text-text-secondary transition-colors hover:bg-white/[0.06] hover:text-text-primary"
              >
                <History className="h-3.5 w-3.5" /> Histórico{history.length ? ` (${history.length})` : ''}
              </button>
            </div>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
};

export default AlertsBell;
