import { Children, Fragment, isValidElement, type ChangeEvent, type ReactNode } from 'react';
import clsx from 'clsx';
import { Check, ChevronDown } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { GLASS_POPOVER } from '@/styles/glass';

// Mesma API do <select> (value, onChange com event.target.value, <option> e <optgroup> como filhos),
// mas com o menu do app: o menu nativo abre solto, sem o estilo do tema e passando da largura do modal.

type Entry = { kind: 'option'; value: string; label: string; disabled: boolean } | { kind: 'group'; label: string };

const textOf = (node: ReactNode): string => {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return '';
};

/** Lê <option>/<optgroup> (inclusive dentro de fragmentos e listas) numa lista plana. */
const collect = (children: ReactNode, out: Entry[] = []): Entry[] => {
  Children.forEach(children, (child) => {
    if (!isValidElement<{ children?: ReactNode; value?: string | number; label?: string; disabled?: boolean }>(child)) return;
    if (child.type === 'option') {
      out.push({ kind: 'option', value: String(child.props.value ?? textOf(child.props.children)), label: textOf(child.props.children), disabled: Boolean(child.props.disabled) });
    } else if (child.type === 'optgroup') {
      out.push({ kind: 'group', label: String(child.props.label ?? '') });
      collect(child.props.children, out);
    } else if (child.type === Fragment) {
      collect(child.props.children, out);
    }
  });
  return out;
};

// Radix não aceita valor vazio no item; "" (ex.: "Todas as contas") vira um valor interno.
const EMPTY = '__empty__';
const toInternal = (value: string) => (value === '' ? EMPTY : value);
const fromInternal = (value: string) => (value === EMPTY ? '' : value);

interface SelectProps {
  value: string | number;
  onChange: (event: ChangeEvent<HTMLSelectElement>) => void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  'aria-label'?: string;
  /** Texto quando nenhuma opção bate com o valor. */
  placeholder?: string;
}

const Select = ({ value, onChange, children, className, disabled = false, placeholder = 'Selecione', 'aria-label': ariaLabel }: SelectProps) => {
  const entries = collect(children);
  const current = String(value ?? '');
  const selected = entries.find((entry) => entry.kind === 'option' && entry.value === current);

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={ariaLabel}
          className={clsx(
            'group flex items-center justify-between gap-2 text-left outline-none disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:border-primary/40',
            className
          )}
        >
          <span className={clsx('min-w-0 flex-1 truncate', !selected && 'text-text-muted')}>{selected?.label || (selected ? '' : placeholder)}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-text-secondary transition-transform duration-200 group-data-[state=open]:rotate-180" />
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          collisionPadding={16}
          // Esc fecha só o menu; sem isso o modal por trás fecha junto.
          onEscapeKeyDown={(event) => event.stopPropagation()}
          className={clsx('z-[10050] min-w-[var(--radix-dropdown-menu-trigger-width)] max-w-[min(92vw,420px)] overflow-hidden rounded-xl p-1 outline-none', GLASS_POPOVER)}
        >
          <DropdownMenu.RadioGroup
            value={toInternal(current)}
            onValueChange={(next) => onChange({ target: { value: fromInternal(next) }, currentTarget: { value: fromInternal(next) } } as unknown as ChangeEvent<HTMLSelectElement>)}
            className="max-h-64 overflow-y-auto p-0.5"
          >
            {entries.map((entry, index) =>
              entry.kind === 'group' ? (
                <DropdownMenu.Label key={`g-${index}`} className="px-2.5 pb-1 pt-2 text-[12px] font-medium text-text-muted first:pt-1">
                  {entry.label}
                </DropdownMenu.Label>
              ) : (
                <DropdownMenu.RadioItem
                  key={`o-${index}-${entry.value}`}
                  value={toInternal(entry.value)}
                  disabled={entry.disabled}
                  className="flex min-h-9 cursor-pointer select-none items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-sm text-text-primary outline-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 data-[highlighted]:bg-white/[0.07] data-[state=checked]:font-medium"
                >
                  <span className="min-w-0 whitespace-normal break-words leading-5">{entry.label || ' '}</span>
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                    <DropdownMenu.ItemIndicator>
                      <Check className="h-4 w-4 text-primary" />
                    </DropdownMenu.ItemIndicator>
                  </span>
                </DropdownMenu.RadioItem>
              )
            )}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
};

export default Select;
