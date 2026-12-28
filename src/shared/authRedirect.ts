// Only allow same-origin relative redirects (prevent open-redirect via callbackUrl).
export function safeCallbackUrl(raw: string | null | undefined, fallback = "/dashboard"): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || /[\\\r\n\0]/.test(raw)) return fallback;
  return raw;
}

export function withCallback(path: string, callbackUrl: string): string {
  return `${path}?callbackUrl=${encodeURIComponent(safeCallbackUrl(callbackUrl))}`;
}
