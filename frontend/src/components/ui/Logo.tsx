interface LogoProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

const sizeStyles: Record<NonNullable<LogoProps['size']>, string> = {
  sm: 'scale-75',
  md: 'scale-90',
  lg: 'scale-100'
};

const Logo = ({ className = '', size = 'md' }: LogoProps) => {
  return (
    <div className={`flex flex-col items-center ${sizeStyles[size]} ${className}`}>
      {/* Main logo text */}
      <div className="flex items-center gap-1 mb-1">
        <span className="text-white font-bold tracking-tighter" style={{ fontSize: '24px' }}>
          PHAR
        </span>
        <div className="flex gap-0.5 items-center" style={{ height: '24px' }}>
          <div className="w-1 h-6 bg-primary" />
          <div className="w-1 h-6 bg-primary" />
          <div className="w-1 h-6 bg-primary" />
        </div>
        <span className="text-white font-bold tracking-tighter" style={{ fontSize: '24px' }}>
          ACOM
        </span>
      </div>
      {/* Sports badge */}
      <span className="text-primary font-bold tracking-wider" style={{ fontSize: '10px' }}>
        SPORTS
      </span>
    </div>
  );
};

export default Logo;
