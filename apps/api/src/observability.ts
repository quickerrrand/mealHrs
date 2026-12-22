/**
 * Error reporting entry point shared by the HTTP error handler and the worker.
 * shortcut: no-op until the ops work wires Sentry (OPS-4); keep the signature stable.
 */
export function reportError(_error: unknown, _context?: Readonly<Record<string, string>>): void {}
