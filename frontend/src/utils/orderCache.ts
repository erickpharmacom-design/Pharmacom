// Atualiza a lista de pedidos guardada no cache do React Query.
// Se o período ainda não carregou (undefined), não grava nada: gravar [] faria
// a tabela mostrar "nenhum pedido" até a busca terminar.
export const updateCachedOrders = <T>(
  prev: T[] | undefined,
  update: (orders: T[]) => T[]
): T[] | undefined => (prev ? update(prev) : prev);
