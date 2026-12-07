import type { Session, WebContents } from 'electron';

/**
 * Content security policy for the built app. The page only loads its own bundled
 * scripts and styles. Inline styles are allowed because UI components set them.
 * Not used in development, where Vite's live reload needs inline scripts.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
  "frame-src 'none'",
].join('; ');

/**
 * Whether the window may navigate to `target`. Only the app's own page is allowed:
 * in development any page on the dev server, otherwise the same file.
 */
export function isAllowedNavigation(target: string, appUrl: string): boolean {
  let to: URL;
  let app: URL;
  try {
    to = new URL(target);
    app = new URL(appUrl);
  } catch {
    return false;
  }
  if (app.protocol === 'file:') {
    return to.protocol === 'file:' && decodeURIComponent(to.pathname).toLowerCase() === decodeURIComponent(app.pathname).toLowerCase();
  }
  return to.origin === app.origin;
}

/** Applies the content security policy to every response in the session. */
export function applyContentSecurityPolicy(session: Session): void {
  session.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [CONTENT_SECURITY_POLICY] },
    });
  });
}

/** The app needs no browser permissions (camera, notifications, location and so on). */
export function denyAllPermissions(session: Session): void {
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
}

/**
 * Keeps a window on the app's own page: no navigating away, no new windows,
 * no embedded web views. Links to websites are not used anywhere in the app.
 */
export function lockDownWebContents(contents: WebContents, getAppUrl: () => string | null): void {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event, url) => {
    const appUrl = getAppUrl();
    if (!appUrl || !isAllowedNavigation(url, appUrl)) event.preventDefault();
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
}
