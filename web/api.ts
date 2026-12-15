let refreshPromise: Promise<boolean> | null = null;

function tryRefresh(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include'
    })
      .then(r => r.ok)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

const NO_REFRESH_PATHS = [
  '/api/auth/',
  '/api/login',
  '/api/register',
  '/api/logout'
];

export async function api<T>(url: string, opts: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { ...((opts.headers as any) || {}) };

  if (opts.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const doFetch = () =>
    fetch(url, {
      credentials: 'include',
      ...opts,
      headers
    });

  let res = await doFetch();

  // Access-token живёт 30 минут. При 401 один раз пробуем обновить
  // сессию через refresh-cookie и повторяем исходный запрос.
  if (res.status === 401 && !NO_REFRESH_PATHS.some(p => url.startsWith(p))) {
    if (await tryRefresh()) {
      res = await doFetch();
    }
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const error: any = new Error((err as any).error || 'error');
    error.data = err;
    throw error;
  }

  return res.json();
}
