// Login, logout e refresh vão para o backend próprio quando VITE_AUTH_API_URL existe;
// sem ela continuam na Hyperflow (rollback = remover a variável).
export const resolveAuthWebsiteHost = (
  authApiUrl: string | undefined,
  fallbackWebsiteHost: string
): string => {
  const base = authApiUrl?.trim().replace(/\/+$/, '');
  return base ? `${base}/website` : fallbackWebsiteHost;
};
