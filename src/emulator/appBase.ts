const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;

export const APP_BASE = (env?.BASE_URL || '/').replace(/\/?$/, '/');

export function appUrl(path: string): string {
  return `${APP_BASE}${path.replace(/^\/+/, '')}`;
}
