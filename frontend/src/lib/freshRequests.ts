// "Atualizar" abre uma janela curta em que as chamadas do dashboard pedem dados
// novos ao backend (Cache-Control: no-cache), passando por cima do cache dele.
// Só vale para o backend próprio: a Hyperflow pode recusar o header no preflight.
const FRESH_WINDOW_MS = 5_000;

let freshUntil = 0;

export const requestFresh = (now = Date.now()) => {
  freshUntil = now + FRESH_WINDOW_MS;
};

export const freshHeaders = (enabled: boolean, now = Date.now()): Record<string, string> =>
  enabled && now < freshUntil ? { 'Cache-Control': 'no-cache' } : {};
