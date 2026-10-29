import { History } from 'lucide-react';
import type { AlertHistoryItem } from '@/services/alerts.service';

const clearedAt = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const day = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(date);
  const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(date);
  return `${day} às ${time}`;
};

/** Pontos de atenção já limpos, com o texto que tinham na hora (mais recentes primeiro). */
const AlertHistoryList = ({ items }: { items: AlertHistoryItem[] }) =>
  items.length === 0 ? (
    <p className="flex items-center gap-2 px-3 py-4 text-[13px] text-text-secondary">
      <History className="h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
      Nada foi limpo ainda.
    </p>
  ) : (
    <ul className="divide-y divide-white/[0.06]">
      {items.map((item) => (
        <li key={item.signature} className="flex items-start gap-3 px-3 py-2.5">
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] text-text-primary">{item.label}</span>
            {item.detail && <span className="mt-0.5 block text-[12px] leading-snug text-text-muted">{item.detail}</span>}
            <span className="mt-1 block text-[11.5px] text-text-muted">Limpo em {clearedAt(item.readAt)}</span>
          </span>
          {item.value && (
            <span className="shrink-0 rounded-full bg-white/[0.06] px-2 py-0.5 text-[11.5px] font-medium tabular-nums text-text-secondary">
              {item.value}
            </span>
          )}
        </li>
      ))}
    </ul>
  );

export default AlertHistoryList;
