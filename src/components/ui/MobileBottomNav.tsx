import clsx from 'clsx';
import { Link, useLocation } from 'react-router-dom';
import { navItems } from '@/constants/nav';

const MobileBottomNav = () => {
  const location = useLocation();

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[linear-gradient(180deg,rgba(9,16,27,0.96),rgba(7,13,22,0.98))] shadow-[0_-10px_30px_rgba(0,0,0,0.35)] backdrop-blur-xl lg:hidden">
      <div className="mx-auto grid max-w-full grid-cols-4 gap-1 px-2 pb-[calc(0.55rem+env(safe-area-inset-bottom))] pt-2">
        {navItems.map((item) => {
          const active = location.pathname.startsWith(item.path);
          return (
            <Link
              key={item.path}
              to={item.path}
              className={clsx(
                'flex min-h-[3.8rem] flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-[10px] font-medium leading-tight transition',
                active
                  ? 'bg-primary/18 text-primary'
                  : 'text-text-secondary hover:bg-white/7 hover:text-white'
              )}
            >
              <item.icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};

export default MobileBottomNav;
