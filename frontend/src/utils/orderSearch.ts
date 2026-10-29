// Busca da tela de Pedidos: nome do cliente, telefone, rastreio, vendedor ou produto.

export interface SearchableOrder {
  client_name?: string | null;
  client_phone?: string | null;
  order_tracking_code?: string | null;
  seller_name?: string | null;
  products: { name: string }[];
}

const norm = (value: string) => value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

/** Telefone só entra na busca com 3+ dígitos: sem isso, buscar um nome casava com todo telefone. */
const MIN_PHONE_DIGITS = 3;

export const matchesOrderSearch = (order: SearchableOrder, search: string): boolean => {
  const term = norm(search);
  if (!term) return true;
  const digits = search.replace(/\D/g, '');
  return (
    norm(order.client_name ?? '').includes(term) ||
    (digits.length >= MIN_PHONE_DIGITS && (order.client_phone ?? '').replace(/\D/g, '').includes(digits)) ||
    norm(order.order_tracking_code ?? '').includes(term) ||
    norm(order.seller_name ?? '').includes(term) ||
    order.products.some((product) => norm(product.name ?? '').includes(term))
  );
};
