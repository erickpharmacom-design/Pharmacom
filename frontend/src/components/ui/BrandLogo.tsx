import clsx from 'clsx';

interface BrandLogoProps {
  className?: string;
  title?: string;
}

// Logo Pharmacom Labs em SVG inline: letras e linhas na cor do texto do tema (prata no escuro,
// tinta no claro); os três blocos sempre no azul da marca. viewBox recortado ao desenho, para
// alinhar sem margem fantasma.
const BrandLogo = ({ className, title = 'Pharmacom Labs' }: BrandLogoProps) => (
  <svg
    viewBox="16 28 488 96"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    preserveAspectRatio="xMinYMid meet"
    role="img"
    aria-label={title}
    className={clsx('text-text-primary', className)}
  >
    <g fill="currentColor" fontFamily="'Arial Narrow', Arial, Helvetica, sans-serif" fontStyle="italic">
      <text x="20" y="77" fontSize="58" fontWeight="300" letterSpacing="1.5">PHAR</text>
      <text x="306" y="77" fontSize="58" fontWeight="300" letterSpacing="1.5">ACOM</text>
      <text x="260" y="118" textAnchor="middle" fontSize="17" fontWeight="700" letterSpacing="1">LABS</text>
    </g>
    <g fill="#1FA8FF">
      <path d="M202 43H226L220 84H196L202 43Z" />
      <path d="M232 43H256L250 84H226L232 43Z" />
      <path d="M262 43H286L280 84H256L262 43Z" />
    </g>
    <g stroke="currentColor" strokeWidth="3">
      <line x1="22" y1="96" x2="164" y2="96" />
      <line x1="324" y1="96" x2="498" y2="96" />
    </g>
  </svg>
);

export default BrandLogo;
