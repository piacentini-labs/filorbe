/**
 * Serveur de développement (variable ELECTRON_RENDERER_URL) : accepté seulement hors version installée et sur cet ordinateur.
 * Toute autre adresse recevrait l'accès complet aux données par le preload. Renvoie l'origine terminée par « / », ou null.
 */
export function localDevOrigin(raw: string | undefined, packaged: boolean): string | null {
  if (!raw || packaged) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' && !u.username && !u.password && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) ? u.origin + '/' : null;
  } catch { return null; }
}
