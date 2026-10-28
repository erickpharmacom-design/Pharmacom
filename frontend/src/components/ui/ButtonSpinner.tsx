import clsx from 'clsx';

interface ButtonSpinnerProps {
  className?: string;
}

const ButtonSpinner = ({ className }: ButtonSpinnerProps) => (
  <span
    aria-hidden="true"
    className={clsx('inline-flex h-4 w-4 shrink-0 items-center justify-center', className)}
  >
    <span className="block h-full w-full animate-spin rounded-full border-2 border-current border-t-transparent opacity-80" />
  </span>
);

export default ButtonSpinner;
