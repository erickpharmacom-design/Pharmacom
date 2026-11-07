import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import clsx from 'clsx';
import { navItems } from '@/constants/nav';
import { PERMISSIONS_NAV_ITEM } from '@/hooks/useAccess';
import AlertsBell from './AlertsBell';

const titleFor = (pathname: string) => [PERMISSIONS_NAV_ITEM, ...navItems].find((item) => pathname.startsWith(item.path))?.label ?? 'Pharmacom';

/**
 * Barra de navegação do celular, como no iOS: com o título grande da página (PageHeader,
 * marcado com data-large-title) visível, a barra fica transparente e sem título; ao rolar e o
 * título grande sair da tela, ela vira material translúcido com o título pequeno centralizado.
 */
const AppTopbar = () => {
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const title = titleFor(location.pathname);

  useEffect(() => {
    let observer: IntersectionObserver | null = null;
    let observed: Element | null = null;

    const attach = () => {
      const target = document.querySelector('[data-large-title]');
      if (target === observed) return;
      observer?.disconnect();
      observed = target;
      if (!target) {
        setCollapsed(true);
        return;
      }
      // A barra ocupa 44px + área segura: o título "sai" quando passa por baixo dela.
      observer = new IntersectionObserver(([entry]) => setCollapsed(!entry.isIntersecting), {
        rootMargin: '-52px 0px 0px 0px',
        threshold: 0
      });
      observer.observe(target);
    };

    attach();
    // Páginas que carregam dados montam o cabeçalho depois: reconecta quando ele aparece
    // (no máximo uma verificação por quadro, para não pesar em listas grandes).
    let frame = 0;
    const mutations = new MutationObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        attach();
      });
    });
    mutations.observe(document.body, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      mutations.disconnect();
      observer?.disconnect();
    };
  }, [location.pathname]);

  return (
    <header
      className={clsx(
        'sticky top-0 z-30 select-none pt-[env(safe-area-inset-top)] transition-colors duration-200 lg:hidden',
        collapsed ? 'border-b border-line bg-background/80 backdrop-blur-xl backdrop-saturate-150' : 'border-b border-transparent bg-background'
      )}
    >
      <div className="relative flex h-11 items-center justify-center px-12">
        <p
          className={clsx(
            'truncate text-[17px] font-semibold text-text-primary transition-opacity duration-200',
            collapsed ? 'opacity-100' : 'opacity-0'
          )}
          aria-hidden={!collapsed}
        >
          {title}
        </p>
        <AlertsBell
          side="bottom"
          className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-white/[0.06]"
        />
      </div>
    </header>
  );
};

export default AppTopbar;
