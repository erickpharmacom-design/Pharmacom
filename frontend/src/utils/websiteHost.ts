// Um grupo de rotas vai para o backend próprio quando a variável dele existe
// (ex.: VITE_AUTH_API_URL, VITE_DASHBOARD_API_URL); sem ela continua na Hyperflow.
// Rollback = remover a variável.
export const resolveWebsiteHost = (
  apiUrl: string | undefined,
  fallbackWebsiteHost: string
): string => {
  const base = apiUrl?.trim().replace(/\/+$/, '');
  return base ? `${base}/website` : fallbackWebsiteHost;
};
