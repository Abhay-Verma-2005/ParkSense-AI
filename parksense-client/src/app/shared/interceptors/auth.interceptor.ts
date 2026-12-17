import { HttpInterceptorFn } from '@angular/common/http';

const SESSION_KEY = 'parksense.session';

/** Attaches the active ParkSense JWT bearer token to API requests when not already present. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.headers.has('Authorization') || (!req.url.includes('/api/') && !req.url.includes('/v1/'))) return next(req);
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    const parsed = raw ? (JSON.parse(raw) as { apiToken?: string } | null) : null;
    if (parsed?.apiToken) {
      return next(req.clone({ setHeaders: { Authorization: `Bearer ${parsed.apiToken}` } }));
    }
  } catch { /* ignore storage errors */ }
  return next(req);
};
