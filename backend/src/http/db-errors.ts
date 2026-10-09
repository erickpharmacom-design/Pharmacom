import type { FastifyReply } from 'fastify';

// RAISE EXCEPTION sem SQLSTATE explícito chega como P0001.
export const isRaisedException = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P0001';

const GENERIC = 'Não foi possível salvar. Revise os dados e tente novamente.';

// Erros do banco que o usuário consegue resolver viram 4xx com mensagem legível;
// o resto sobe para o tratador global (500 genérico).
export const sendDbError = (
  reply: FastifyReply,
  error: unknown,
  { foreignKey = 'Algum dado relacionado não existe. Revise e tente novamente.' } = {},
) => {
  const code = String((error as { code?: unknown } | null)?.code ?? '');
  if (code === 'P0001') {
    // Mensagens de regra em português passam; as que expõem detalhes internos não.
    const message = (error as Error).message;
    const internal = /service_role|\b[a-z_]+\.[a-z_]+\b/i.test(message);
    return reply.code(400).send({ success: false, message: internal ? GENERIC : message });
  }
  if (code === '42883') {
    // Função chamada sem um parâmetro obrigatório (o cliente não enviou o campo).
    return reply.code(400).send({ success: false, message: 'Dados incompletos. Preencha todos os campos obrigatórios.' });
  }
  if (code === '23505') {
    return reply.code(409).send({ success: false, message: 'Já existe um cadastro com esses dados.' });
  }
  if (code === '23503') {
    return reply.code(400).send({ success: false, message: foreignKey });
  }
  if (code.startsWith('22') || code === '23502' || code === '23514') {
    return reply.code(400).send({ success: false, message: 'Dados inválidos. Revise os campos e tente novamente.' });
  }
  throw error;
};
