import { useEffect, useLayoutEffect, useRef } from 'react';
import { animate, createDrawable, stagger } from 'animejs';

const REST_POINT = { x: 500, y: 300 };
const EASE_FACTOR = 0.06;
const GLOW_OPACITY = 0.9;

const LoginVectorTraces = () => {
  const svgRef = useRef<SVGSVGElement>(null);
  const prefersReducedMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  useLayoutEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || prefersReducedMotion) return;

    const pathEls = svgEl.querySelectorAll<SVGPathElement>('.trace-path');
    const drawables = createDrawable(pathEls);

    animate(drawables, {
      draw: ['0 0', '0 1'],
      duration: 1800,
      delay: stagger(260),
      ease: 'inOutSine',
      onComplete: () => {
        animate(pathEls, {
          opacity: [0.28, 0.1],
          duration: 4200,
          delay: stagger(200),
          loop: true,
          alternate: true,
          ease: 'inOutSine',
        });
      },
    });
  }, [prefersReducedMotion]);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || prefersReducedMotion) return;

    const glowEl = svgEl.querySelector<SVGCircleElement>('.cursor-glow');
    if (!glowEl) return;

    let target = { ...REST_POINT };
    let current = { ...REST_POINT };
    let rafId = 0;
    let isRevealed = false;

    const toViewBoxPoint = (clientX: number, clientY: number) => {
      const rect = svgEl.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return REST_POINT;
      return {
        x: ((clientX - rect.left) / rect.width) * 1000,
        y: ((clientY - rect.top) / rect.height) * 600,
      };
    };

    const handleMouseMove = (event: MouseEvent) => {
      target = toViewBoxPoint(event.clientX, event.clientY);

      if (!isRevealed) {
        isRevealed = true;
        animate(glowEl, { opacity: [0, GLOW_OPACITY], duration: 600, ease: 'outQuad' });
      }
    };

    const handleMouseLeave = () => {
      isRevealed = false;
      animate(glowEl, { opacity: 0, duration: 600, ease: 'outQuad' });
    };

    const tick = () => {
      current.x += (target.x - current.x) * EASE_FACTOR;
      current.y += (target.y - current.y) * EASE_FACTOR;

      glowEl.setAttribute('cx', `${current.x}`);
      glowEl.setAttribute('cy', `${current.y}`);

      rafId = window.requestAnimationFrame(tick);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseleave', handleMouseLeave);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseleave', handleMouseLeave);
    };
  }, [prefersReducedMotion]);

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 1000 600"
      preserveAspectRatio="none"
      className="absolute inset-0 h-full w-full"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="login-cursor-glow-gradient">
          <stop offset="0%" stopColor="#7cc4fb" stopOpacity="0.4" />
          <stop offset="55%" stopColor="#5fb8f8" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#5fb8f8" stopOpacity="0" />
        </radialGradient>
        <filter id="login-trail-glow" x="-200%" y="-200%" width="500%" height="500%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>

      <path
        className="trace-path"
        style={prefersReducedMotion ? { opacity: 0.14 } : undefined}
        d="M -60 120 C 200 30, 380 260, 650 130 S 1040 30, 1080 150"
        fill="none"
        stroke="#5fb8f8"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
      <path
        className="trace-path"
        style={prefersReducedMotion ? { opacity: 0.12 } : undefined}
        d="M -60 470 C 240 560, 470 370, 740 490 S 1010 560, 1080 470"
        fill="none"
        stroke="#5fb8f8"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
      <path
        className="trace-path"
        style={prefersReducedMotion ? { opacity: 0.1 } : undefined}
        d="M 660 -30 C 760 70, 800 30, 940 130"
        fill="none"
        stroke="#5fb8f8"
        strokeWidth="1.25"
        strokeLinecap="round"
      />

      {!prefersReducedMotion && (
        <circle
          className="cursor-glow"
          cx={REST_POINT.x}
          cy={REST_POINT.y}
          r="90"
          fill="url(#login-cursor-glow-gradient)"
          opacity="0"
          filter="url(#login-trail-glow)"
        />
      )}
    </svg>
  );
};

export default LoginVectorTraces;
