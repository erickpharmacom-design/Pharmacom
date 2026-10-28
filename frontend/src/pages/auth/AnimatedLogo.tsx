import clsx from 'clsx';
import { useLayoutEffect, useRef } from 'react';
import { animate, createDrawable, stagger } from 'animejs';

interface AnimatedLogoProps {
  className?: string;
}

const AnimatedLogo = ({ className }: AnimatedLogoProps) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const prefersReducedMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  useLayoutEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || prefersReducedMotion) return;

    const textEls = svgEl.querySelectorAll<SVGTextElement>('.logo-text');
    const lineEls = svgEl.querySelectorAll<SVGLineElement>('.logo-line');
    const blockEls = svgEl.querySelectorAll<SVGPathElement>('.logo-block');
    const drawableLines = createDrawable(lineEls);

    animate(textEls, {
      opacity: [0, 1],
      translateY: [6, 0],
      duration: 480,
      delay: stagger(90),
      ease: 'outQuad',
    });

    animate(drawableLines, {
      draw: ['0 0', '0 1'],
      duration: 620,
      delay: 260,
      ease: 'inOutQuad',
    });

    animate(blockEls, {
      opacity: [0, 1],
      scale: [0.35, 1],
      duration: 520,
      delay: stagger(80, { start: 560 }),
      ease: 'outElastic(1, .6)',
    });
  }, [prefersReducedMotion]);

  const hiddenStyle = prefersReducedMotion ? undefined : { opacity: 0 };

  return (
    <svg
      ref={svgRef}
      width="488"
      height="96"
      viewBox="16 28 488 96"
      fill="none"
      preserveAspectRatio="xMinYMid meet"
      className={clsx('text-text-primary', className)}
      role="img"
      aria-label="Pharmacom Labs"
    >
      <text
        className="logo-text"
        style={hiddenStyle}
        x="20"
        y="77"
        fill="currentColor"
        fontFamily="'Arial Narrow', Arial, Helvetica, sans-serif"
        fontSize="58"
        fontStyle="italic"
        fontWeight="300"
        letterSpacing="1.5"
      >
        PHAR
      </text>
      <text
        className="logo-text"
        style={hiddenStyle}
        x="306"
        y="77"
        fill="currentColor"
        fontFamily="'Arial Narrow', Arial, Helvetica, sans-serif"
        fontSize="58"
        fontStyle="italic"
        fontWeight="300"
        letterSpacing="1.5"
      >
        ACOM
      </text>
      <path className="logo-block" style={hiddenStyle} d="M202 43H226L220 84H196L202 43Z" fill="#1FA8FF" />
      <path className="logo-block" style={hiddenStyle} d="M232 43H256L250 84H226L232 43Z" fill="#1FA8FF" />
      <path className="logo-block" style={hiddenStyle} d="M262 43H286L280 84H256L262 43Z" fill="#1FA8FF" />
      <line className="logo-line" x1="22" y1="96" x2="164" y2="96" stroke="currentColor" strokeWidth="3" />
      <line className="logo-line" x1="324" y1="96" x2="498" y2="96" stroke="currentColor" strokeWidth="3" />
      <text
        className="logo-text"
        style={hiddenStyle}
        x="260"
        y="118"
        textAnchor="middle"
        fill="currentColor"
        fontFamily="'Arial Narrow', Arial, Helvetica, sans-serif"
        fontSize="17"
        fontStyle="italic"
        fontWeight="700"
        letterSpacing="1"
      >
        LABS
      </text>
    </svg>
  );
};

export default AnimatedLogo;
