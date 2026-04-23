import clsx from 'clsx';

interface ButtonSpinnerProps {
  className?: string;
}

const ButtonSpinner = ({ className }: ButtonSpinnerProps) => (
  <span
    aria-hidden="true"
    className={clsx(
      'inline-block h-4 w-4 animate-spin rounded-full border-2 border-current/30 border-t-current',
      className
    )}
  />
);

export default ButtonSpinner;
