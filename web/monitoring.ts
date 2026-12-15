type SentryModule = typeof import('@sentry/react');

let sentry: SentryModule | null = null;

/** Sentry подключается только если задан VITE_SENTRY_DSN на этапе сборки. */
export async function initMonitoring() {
  const dsn = import.meta.env.VITE_SENTRY_DSN;
  if (!dsn || sentry) return;
  try {
    const S = await import('@sentry/react');
    S.init({
      dsn,
      environment:
        import.meta.env.VITE_SENTRY_ENVIRONMENT || import.meta.env.MODE,
      tracesSampleRate: Number(import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE || 0)
    });
    sentry = S;
  } catch (e) {
    console.warn('[monitoring] init failed', e);
  }
}

export function captureError(
  error: unknown,
  context?: Record<string, unknown>
) {
  try {
    sentry?.captureException(error, context ? { extra: context } : undefined);
  } catch {}
}
