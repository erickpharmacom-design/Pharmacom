// Cor de texto por etiqueta (sem borda nem fundo); o hash mantém a mesma cor para o mesmo rótulo.
const TAG_PALETTE = [
  'text-sky-300',
  'text-emerald-300',
  'text-amber-300',
  'text-rose-300',
  'text-violet-300',
  'text-fuchsia-300',
  'text-cyan-300',
  'text-orange-300',
  'text-lime-300',
  'text-indigo-300'
];

export const getTagColorClasses = (label: string) => {
  let hash = 0;
  for (let i = 0; i < label.length; i += 1) {
    hash = (hash * 31 + label.charCodeAt(i)) >>> 0;
  }
  return TAG_PALETTE[hash % TAG_PALETTE.length];
};

interface ColorTagProps {
  label: string;
  className?: string;
}

const ColorTag = ({ label, className = '' }: ColorTagProps) => (
  <span
    className={`inline-flex max-w-full items-center gap-1.5 whitespace-nowrap text-[12.5px] leading-5 ${getTagColorClasses(label)} ${className}`}
    title={label}
  >
    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
    <span className="truncate">{label}</span>
  </span>
);

export default ColorTag;
