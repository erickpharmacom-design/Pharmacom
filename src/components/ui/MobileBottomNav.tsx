import clsx from 'clsx';
import { Link, useLocation } from 'react-router-dom';
import { navItems } from '@/constants/nav';

const MobileBottomNav = () => {
  const location = useLocation();

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#0d1522]/95 shadow-[0_-8px_24px_rgba(0,0,0,0.28)] backdrop-blur-xl lg:hidden">
      <div
        className="mx-auto grid max-w-full gap-1 px-2 pb-[calc(0.55rem+env(safe-area-inset-bottom))] pt-2"
        style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}
      >
        {navItems.map((item) => {
          const active = location.pathname.startsWith(item.path);
          return (
            <Link
              key={item.path}
              to={item.path}
              className={clsx(
                'flex min-h-[3.8rem] min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-[10px] font-medium leading-tight transition',
                active
                  ? 'bg-primary/18 text-primary'
                  : 'text-text-secondary hover:bg-white/7 hover:text-white'
              )}
            >
              <item.icon className="h-4 w-4 shrink-0" />
              <span className="max-w-full break-words text-center">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};

export default MobileBottomNav;
