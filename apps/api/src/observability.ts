import * as Sentry from "@sentry/node";

// Phone numbers (E.164 or local 0-prefixed), emails and bearer tokens that may sit in error messages.
const PII = [/\+?\d{10,15}/g, /[^\s@"']+@[^\s@"']+\.[^\s@"']+/g, /Bearer\s+[\w.~+/=-]+/gi];

function scrubText(text: string): string {
  return PII.reduce((out, pattern) => out.replace(pattern, "[redacted]"), text);
}

/**
 * Sentry beforeSend: drop request bodies, headers, cookies, user and breadcrumbs (they can carry
 * phones, addresses, OTPs or session tokens) and mask PII-looking text in exception messages.
 */
export function scrubEvent<E extends Sentry.ErrorEvent>(event: E): E {
  delete event.user;
  delete event.breadcrumbs;
  if (event.request) {
    const { method, url } = event.request;
    event.request = { ...(method ? { method } : {}), ...(url ? { url: url.split("?")[0] ?? url } : {}) };
  }
  if (event.message) event.message = scrubText(event.message);
  for (const ex of event.exception?.values ?? []) if (ex.value) ex.value = scrubText(ex.value);
  return event;
}

let initialized: boolean | undefined;

function ensureInit(): boolean {
  if (initialized !== undefined) return initialized;
  const dsn = process.env.SENTRY_DSN?.trim();
  initialized = Boolean(dsn);
  if (dsn) {
    Sentry.init({
      dsn,
      environment: process.env.NODE_ENV,
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
      tracesSampleRate: 0,
      beforeSend: scrubEvent,
    });
  }
  return initialized;
}

/**
 * Error reporting entry point shared by the HTTP error handler (5xx) and the worker (job failures).
 * Sends to Sentry only when SENTRY_DSN is set; otherwise a no-op (the caller still logs).
 * `context` becomes Sentry tags: pass ids and job names, never PII.
 */
export function reportError(error: unknown, context?: Readonly<Record<string, string>>): void {
  if (!ensureInit()) return;
  Sentry.captureException(error, context ? { tags: context } : undefined);
}
