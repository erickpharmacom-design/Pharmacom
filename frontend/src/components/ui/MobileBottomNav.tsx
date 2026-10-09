import clsx from 'clsx';
import { MoreHorizontal } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { navItems } from '@/constants/nav';

interface MobileBottomNavProps {
  onOpenMore: () => void;
}

const primaryItems = navItems.filter((item) => item.mobilePrimary);
const moreItems = navItems.filter((item) => !item.mobilePrimary);

// 4 destinos principais + "Mais" (abre o menu completo), em vez dos 8 espremidos.
const MobileBottomNav = ({ onOpenMore }: MobileBottomNavProps) => {
  const location = useLocation();
  const moreActive = moreItems.some((item) => location.pathname.startsWith(item.path));

  const itemCls = (active: boolean) =>
    clsx(
      'flex min-h-[3.5rem] min-w-0 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors',
      active ? 'text-primary' : 'text-text-secondary active:text-text-primary'
    );

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-background/90 backdrop-blur-xl lg:hidden"
      aria-label="Navegação principal"
    >
      <div className="mx-auto grid max-w-lg grid-cols-5 px-1 pb-[env(safe-area-inset-bottom)]">
        {primaryItems.map((item) => {
          const active = location.pathname.startsWith(item.path);
          return (
            <Link key={item.path} to={item.path} className={itemCls(active)} aria-current={active ? 'page' : undefined}>
              <item.icon className="h-5 w-5" strokeWidth={active ? 2.2 : 1.8} />
              <span className="max-w-full truncate">{item.label}</span>
            </Link>
          );
        })}
        <button type="button" onClick={onOpenMore} className={itemCls(moreActive)}>
          <MoreHorizontal className="h-5 w-5" strokeWidth={moreActive ? 2.2 : 1.8} />
          <span>Mais</span>
        </button>
      </div>
    </nav>
  );
};

export default MobileBottomNav;
