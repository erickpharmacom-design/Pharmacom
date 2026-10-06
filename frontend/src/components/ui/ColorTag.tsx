const TAG_PALETTE = [
  'border-sky-400/30 bg-sky-500/10 text-sky-200',
  'border-emerald-400/30 bg-emerald-500/10 text-emerald-200',
  'border-amber-400/30 bg-amber-500/10 text-amber-200',
  'border-rose-400/30 bg-rose-500/10 text-rose-200',
  'border-violet-400/30 bg-violet-500/10 text-violet-200',
  'border-fuchsia-400/30 bg-fuchsia-500/10 text-fuchsia-200',
  'border-cyan-400/30 bg-cyan-500/10 text-cyan-200',
  'border-orange-400/30 bg-orange-500/10 text-orange-200',
  'border-lime-400/30 bg-lime-500/10 text-lime-200',
  'border-indigo-400/30 bg-indigo-500/10 text-indigo-200'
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
    className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-medium leading-none ${getTagColorClasses(label)} ${className}`}
    title={label}
  >
    {label}
  </span>
);

export default ColorTag;
