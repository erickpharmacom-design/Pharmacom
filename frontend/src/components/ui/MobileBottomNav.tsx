import clsx from 'clsx';
import { MoreHorizontal } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useNavItems } from '@/hooks/useAccess';

interface MobileBottomNavProps {
  onOpenMore: () => void;
  moreOpen?: boolean;
}

// Barra de abas do iOS: material translúcido, 4 destinos + "Mais", acima da área segura.
const MobileBottomNav = ({ onOpenMore, moreOpen = false }: MobileBottomNavProps) => {
  const location = useLocation();
  const items = useNavItems();
  const primaryItems = items.filter((item) => item.mobilePrimary);
  const moreItems = items.filter((item) => !item.mobilePrimary);
  const moreActive = moreOpen || moreItems.some((item) => location.pathname.startsWith(item.path));

  const itemCls = (active: boolean) =>
    clsx(
      'flex h-[3.25rem] min-w-0 flex-col items-center justify-center gap-[3px] text-[10.5px] font-medium tracking-[0.01em]',
      active ? 'text-primary' : 'text-text-secondary'
    );

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 select-none border-t border-line bg-background/80 backdrop-blur-xl backdrop-saturate-150 lg:hidden"
      aria-label="Navegação principal"
    >
      <div
        className="mx-auto grid max-w-lg px-1 pb-[env(safe-area-inset-bottom)]"
        // Sem permissão em algum destino, os que sobram dividem a barra.
        style={{ gridTemplateColumns: `repeat(${primaryItems.length + 1}, minmax(0, 1fr))` }}
      >
        {primaryItems.map((item) => {
          const active = !moreOpen && location.pathname.startsWith(item.path);
          return (
            <Link key={item.path} to={item.path} className={itemCls(active)} aria-current={active ? 'page' : undefined}>
              <item.icon className="h-6 w-6" strokeWidth={active ? 2.1 : 1.7} />
              <span className="max-w-full truncate">{item.label}</span>
            </Link>
          );
        })}
        <button type="button" onClick={onOpenMore} className={itemCls(moreActive)} aria-haspopup="dialog" aria-expanded={moreOpen}>
          <MoreHorizontal className="h-6 w-6" strokeWidth={moreActive ? 2.1 : 1.7} />
          <span>Mais</span>
        </button>
      </div>
    </nav>
  );
};

export default MobileBottomNav;
