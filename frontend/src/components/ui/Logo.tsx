interface LogoProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

const sizeStyles: Record<NonNullable<LogoProps['size']>, string> = {
  sm: 'scale-75',
  md: 'scale-90',
  lg: 'scale-100'
};

// Marca em texto: PHAR ||| ACOM com as três barras no azul da Pharmacom.
const Logo = ({ className = '', size = 'md' }: LogoProps) => {
  return (
    <div className={`flex flex-col items-center ${sizeStyles[size]} ${className}`} role="img" aria-label="Pharmacom">
      <div className="mb-1 flex items-center gap-1" aria-hidden="true">
        <span className="text-[24px] font-bold leading-none tracking-tighter text-text-primary">PHAR</span>
        <span className="flex h-6 items-center gap-0.5">
          <span className="h-6 w-1 bg-primary" />
          <span className="h-6 w-1 bg-primary" />
          <span className="h-6 w-1 bg-primary" />
        </span>
        <span className="text-[24px] font-bold leading-none tracking-tighter text-text-primary">ACOM</span>
      </div>
      <span className="text-[10px] font-semibold tracking-wider text-primary" aria-hidden="true">
        SPORTS
      </span>
    </div>
  );
};

export default Logo;
