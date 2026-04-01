import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { navItems } from '@/constants/nav';
import { ChevronLeft, Command } from 'lucide-react';
import clsx from 'clsx';
import pharmacomSportsLogo from '@/assets/brand/pharmacom-sports-logo.svg';

const AppSidebar = () => {
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();

  return (
    <aside
      className={clsx(
        'h-screen sticky top-0 flex flex-col justify-between border-r border-white/5 bg-surface/90 backdrop-blur-xl shadow-elevated transition-all duration-300',
        collapsed ? 'w-20' : 'w-64'
      )}
    >
      <div className="px-4 py-6 space-y-6">
        <div className={clsx('flex items-center', collapsed ? 'justify-center' : 'justify-center')}>
          {collapsed ? (
            <div className="h-10 w-10 rounded-xl bg-primary/10 flex items-center justify-center glow-ring text-primary font-semibold">
              PL
            </div>
          ) : (
            <img
              src={pharmacomSportsLogo}
              alt="Pharmacom Sports"
              className="h-12 w-[180px] object-contain"
            />
          )}
        </div>
        <nav className="space-y-1">
          {navItems.map((item) => {
            const active = location.pathname.startsWith(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                className={clsx(
                  'group flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition-colors',
                  active
                    ? 'bg-primary/15 text-primary shadow-card'
                    : 'text-text-secondary hover:text-white hover:bg-white/5'
                )}
              >
                <item.icon className="h-5 w-5" />
                {!collapsed && <span>{item.label}</span>}
              </Link>
            );
          })}
        </nav>
      </div>
      <div className="px-4 py-4 border-t border-white/5 flex items-center justify-between">
        {!collapsed && (
          <button className="flex items-center gap-2 text-xs text-text-secondary hover:text-white transition-colors">
            <Command className="h-4 w-4" />
            <span>Command Palette</span>
          </button>
        )}
        <button
          onClick={() => setCollapsed((v) => !v)}
          className="h-8 w-8 rounded-full border border-white/10 hover:border-white/30 flex items-center justify-center"
          aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
        >
          <ChevronLeft className={clsx('h-4 w-4 transition-transform', collapsed && 'rotate-180')} />
        </button>
      </div>
    </aside>
  );
};

export default AppSidebar;
