import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { GLASS_CARD, GLASS_CARD_INTERACTIVE, GLASS_POPOVER } from '@/styles/glass';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MoreHorizontal, Package, PackagePlus, Pencil, Trash2 } from 'lucide-react';
import ImagePreview from '@/components/ui/ImagePreview';
import { Product } from '@/types/domain';
import { formatCurrency } from '@/utils/format';
import { calculateSalesMarginPercent } from '@/utils/profitability';

interface ProductListProps {
  products: Product[];
  loading?: boolean;
  brandOf: (product: Product) => string;
  costOf: (product: Product) => number;
  onEdit: (product: Product) => void;
  onDelete: (product: Product) => void;
  onAdjustStock: (product: Product) => void;
  /** Chamado quando o fim da lista aparece na tela (carregar mais). */
  onReachEnd?: () => void;
  emptyMessage?: string;
}

const formatPercent = (value: number) =>
  new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);

type StockTone = 'out' | 'low' | 'ok';

const stockTone = (product: Product): StockTone => {
  const qty = product.stock ?? 0;
  if (qty <= 0) return 'out';
  if ((product.minimumStock ?? 0) > 0 && qty < (product.minimumStock ?? 0)) return 'low';
  return 'ok';
};

const TONE_TEXT: Record<StockTone, string> = { out: 'text-danger', low: 'text-warn', ok: 'text-text-primary' };
const TONE_BAR: Record<StockTone, string> = { out: 'bg-danger', low: 'bg-warn', ok: 'bg-primary' };

// Nível de estoque: a barra enche até 2× o mínimo (sem mínimo definido, só o número).
const StockLevel = ({ product, align = 'left' }: { product: Product; align?: 'left' | 'right' }) => {
  const qty = product.stock ?? 0;
  const minimum = product.minimumStock ?? 0;
  const tone = stockTone(product);
  const fill = minimum > 0 ? Math.min(1, Math.max(0, qty) / (minimum * 2)) : null;
  const label = tone === 'out' ? 'Sem estoque' : `${qty} em estoque`;

  return (
    <div className={clsx('flex min-w-0 flex-col gap-1.5', align === 'right' ? 'items-end' : 'items-start')}>
      <span className={clsx('text-[13px] tabular-nums', TONE_TEXT[tone])} title={minimum > 0 ? `Mínimo: ${minimum}` : undefined}>
        {label}
      </span>
      {fill !== null ? (
        <span className="h-[3px] w-16 overflow-hidden rounded-full bg-white/[0.08]" aria-hidden="true">
          <span className={clsx('block h-full rounded-full', TONE_BAR[tone])} style={{ width: `${Math.max(fill, qty > 0 ? 0.06 : 0) * 100}%` }} />
        </span>
      ) : null}
    </div>
  );
};

// Com foto: clicar amplia a imagem (sem abrir a edição da linha).
const Thumb = ({ product, onPreview }: { product: Product; onPreview: (product: Product) => void }) =>
  product.imageUrl ? (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onPreview(product);
      }}
      className="shrink-0 cursor-zoom-in rounded-lg transition-opacity hover:opacity-80"
      aria-label={`Ver foto de ${product.name}`}
      title="Ver foto"
    >
      <img
        src={product.imageUrl}
        alt=""
        loading="lazy"
        className="h-10 w-10 rounded-lg bg-white/[0.04] object-cover"
      />
    </button>
  ) : (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/[0.04] text-text-muted" aria-hidden="true">
      <Package className="h-[18px] w-[18px]" strokeWidth={1.6} />
    </span>
  );

const menuItemCls =
  'flex h-9 cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 text-sm outline-none data-[highlighted]:bg-white/[0.07]';

const RowMenu = ({ product, onEdit, onDelete, onAdjustStock }: Pick<ProductListProps, 'onEdit' | 'onDelete' | 'onAdjustStock'> & { product: Product }) => (
  <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger asChild>
      <button
        type="button"
        onClick={(event) => event.stopPropagation()}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-white/[0.06] hover:text-text-primary data-[state=open]:bg-white/[0.06] data-[state=open]:text-text-primary"
        aria-label={`Ações de ${product.name}`}
      >
        <MoreHorizontal className="h-[18px] w-[18px]" />
      </button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        align="end"
        sideOffset={4}
        onClick={(event) => event.stopPropagation()}
        className={`z-50 min-w-[11rem] rounded-xl p-1 ${GLASS_POPOVER}`}
      >
        <DropdownMenu.Item className={clsx(menuItemCls, 'text-text-primary')} onSelect={() => onEdit(product)}>
          <Pencil className="h-4 w-4 text-text-secondary" /> Editar
        </DropdownMenu.Item>
        <DropdownMenu.Item className={clsx(menuItemCls, 'text-text-primary')} onSelect={() => onAdjustStock(product)}>
          <PackagePlus className="h-4 w-4 text-text-secondary" /> Ajustar estoque
        </DropdownMenu.Item>
        <DropdownMenu.Separator className="my-1 h-px bg-line" />
        <DropdownMenu.Item className={clsx(menuItemCls, 'text-danger data-[highlighted]:bg-danger/10')} onSelect={() => onDelete(product)}>
          <Trash2 className="h-4 w-4" /> Excluir
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
);

// Desktop: colunas alinhadas sob um cabeçalho discreto. Celular: nome primeiro, preço e estoque à direita.
const DESKTOP_GRID = 'md:grid md:grid-cols-[minmax(0,1fr)_9rem_7rem_6rem_7.5rem_2.25rem] md:items-center md:gap-6';

const ProductList = ({
  products,
  loading = false,
  brandOf,
  costOf,
  onEdit,
  onDelete,
  onAdjustStock,
  onReachEnd,
  emptyMessage = 'Nenhum produto encontrado. Ajuste a busca ou os filtros.'
}: ProductListProps) => {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const [preview, setPreview] = useState<Product | null>(null);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !onReachEnd || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onReachEnd();
      },
      { rootMargin: '0px 0px 320px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [onReachEnd, products]);

  if (loading && products.length === 0) {
    return (
      <div className="space-y-2" aria-busy="true" aria-label="Carregando produtos">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className={`flex items-center gap-3 px-4 py-4 ${GLASS_CARD}`}>
            <span className="h-10 w-10 animate-pulse rounded-lg bg-white/[0.05]" />
            <span className="flex flex-1 flex-col gap-2">
              <span className="h-3.5 w-1/2 animate-pulse rounded bg-white/[0.06]" />
              <span className="h-3 w-1/3 animate-pulse rounded bg-white/[0.04]" />
            </span>
          </div>
        ))}
      </div>
    );
  }

  if (products.length === 0) {
    return <p className={`py-12 text-center text-sm text-text-secondary ${GLASS_CARD}`}>{emptyMessage}</p>;
  }

  return (
    <div className={clsx('min-w-0 transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
      <div className={clsx('hidden px-4 pb-2.5 text-[12.5px] text-text-secondary', DESKTOP_GRID)} role="presentation">
        <span>Produto</span>
        <span>Estoque</span>
        <span className="text-right">Custo</span>
        <span className="text-right">Margem</span>
        <span className="text-right">Venda</span>
        <span />
      </div>

      <ul className="space-y-2">
        {products.map((product) => {
          const brand = brandOf(product);
          const cost = costOf(product);
          const margin = calculateSalesMarginPercent(cost, product.price);
          const inactive = product.status === 'inativo';

          return (
            <li
              key={product.id}
              onClick={() => onEdit(product)}
              className={clsx(
                'group flex cursor-pointer items-center gap-3 px-4 py-3.5',
                GLASS_CARD_INTERACTIVE,
                DESKTOP_GRID
              )}
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Thumb product={product} onPreview={setPreview} />
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onEdit(product);
                    }}
                    className="block max-w-full truncate text-left text-[15px] font-medium text-text-primary"
                  >
                    {product.name}
                  </button>
                  <p className="mt-0.5 flex min-w-0 items-center gap-2 truncate text-[13px] text-text-secondary">
                    {brand ? <span className="truncate">{brand}</span> : null}
                    {product.code ? <span className="shrink-0 tabular-nums text-text-muted">{product.code}</span> : null}
                    {inactive ? <span className="shrink-0 text-warn">Inativo</span> : null}
                  </p>
                </div>
              </div>

              {/* Celular: preço e estoque empilhados à direita. */}
              <div className="flex shrink-0 flex-col items-end gap-1 md:hidden">
                <span className="text-[15px] font-medium tabular-nums text-text-primary">{formatCurrency(product.price)}</span>
                <StockLevel product={product} align="right" />
              </div>

              <div className="hidden md:block">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onAdjustStock(product);
                  }}
                  className="-m-1.5 rounded-md p-1.5 text-left transition-colors hover:bg-white/[0.05]"
                  title="Ajustar estoque"
                  aria-label={`Ajustar estoque de ${product.name}`}
                >
                  <StockLevel product={product} />
                </button>
              </div>
              <span className="hidden text-right text-sm tabular-nums text-text-secondary md:block">{formatCurrency(cost)}</span>
              <span className="hidden text-right text-sm tabular-nums text-text-secondary md:block" title="Margem sobre a venda">
                {formatPercent(margin)}%
              </span>
              <span className="hidden text-right text-[15px] font-medium tabular-nums text-text-primary md:block">
                {formatCurrency(product.price)}
              </span>

              <div className="flex justify-end">
                <RowMenu product={product} onEdit={onEdit} onDelete={onDelete} onAdjustStock={onAdjustStock} />
              </div>
            </li>
          );
        })}
      </ul>
      {onReachEnd ? <div ref={sentinelRef} className="h-px" aria-hidden="true" /> : null}
      <ImagePreview src={preview?.imageUrl ?? null} title={preview?.name} onClose={() => setPreview(null)} />
    </div>
  );
};

export default ProductList;
