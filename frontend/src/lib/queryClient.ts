import { QueryClient } from '@tanstack/react-query';

// Cache e deduplicação de requisições do front.
// - Chamadas iguais em andamento são compartilhadas (inclusive a 2ª montagem do StrictMode).
// - Dados com menos de 30 s são reaproveitados ao voltar para a tela.
// - refetchInterval de cada query para quando a aba fica escondida (padrão do React Query)
//   e, ao voltar o foco, dados vencidos são atualizados.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      retry: 1,
    },
  },
});

// Sessão encerrada (token expirado/recusado): nada da sessão anterior pode
// aparecer para quem logar em seguida no mesmo navegador.
if (typeof window !== 'undefined') {
  window.addEventListener('pharmacom:unauthorized', () => queryClient.clear());
}
