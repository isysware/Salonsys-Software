// Thin fetch wrapper for the SalonOS Express API.
// - Access token lives in memory only; the refresh token is an httpOnly cookie set by the API.
// - On a 401 the client refreshes once and retries the request.
// - API errors ({ error: { code, message } }) are thrown as Error(message) so existing UI
//   error handling (err.message) keeps working unchanged.

const configuredApiUrl = String(import.meta.env?.VITE_API_URL || '').trim();
function normalizeApiOrigin(value: string): string {
  if (!value) {
    if (import.meta.env.PROD) throw new Error('VITE_API_URL must be set for production builds.');
    return '';
  }
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error('VITE_API_URL must be an absolute HTTP(S) URL.'); }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('VITE_API_URL must use HTTP or HTTPS.');
  if (parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error('VITE_API_URL must not contain credentials, query, or hash values.');
  const path = parsed.pathname.replace(/\/+$/, '');
  if (path && !/^\/api\/v1$/i.test(path)) throw new Error('VITE_API_URL must be an API origin, optionally ending in /api/v1.');
  return parsed.origin;
}
export const API_BASE_URL = `${normalizeApiOrigin(configuredApiUrl)}/api/v1`;

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type Query = Record<string, string | number | boolean | undefined | null>;

interface RequestOptions {
  body?: unknown;
  query?: Query;
  headers?: Record<string, string>;
  /** Money/stock writes: sends an Idempotency-Key so a retried request is never applied twice. */
  idempotencyKey?: string;
  /** Internal: prevents refresh loops. */
  skipRefresh?: boolean;
  /** In-memory cache bypass: forces a fresh network call */
  bypassCache?: boolean;
  /** Custom TTL in ms for in-memory cache */
  ttl?: number;
}

const TOKEN_STORAGE_KEY = 'salonos_access_token';

/**
 * Extracts an opaque cache partition key from the active JWT purely to isolate
 * browser in-memory GET responses across sessions/tenants. Never used for auth.
 */
const extractCachePartition = (token: string | null): string => {
  if (!token) return 'anon';
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return 'anon';
    const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const decoded = JSON.parse(atob(normalized));
    if (decoded?.tenantId && decoded?.sub) {
      return `${String(decoded.tenantId)}:${String(decoded.sub)}`;
    }
  } catch {
    /* ignore malformed token */
  }
  return 'auth';
};

let accessToken: string | null = (() => {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
})();
let sessionGeneration = 0;
let refreshInFlight: Promise<boolean> | null = null;
let onSessionExpired: (() => void) | null = null;

// ============================================================================
// CLIENT-SIDE IN-MEMORY SWR (STALE-WHILE-REVALIDATE) API CACHE
// Eliminates 1.5 - 2s page switching loading spinners by immediately returning
// in-memory cached responses and silently revalidating in the background.
// Cache entries are strictly partitioned by active session/tenant.
// ============================================================================
interface CacheEntry {
  data: any;
  timestamp: number;
}

const GET_CACHE = new Map<string, CacheEntry>();
const IN_FLIGHT_GETS = new Map<string, Promise<any>>();
const DEFAULT_CACHE_TTL_MS = 90 * 1000; // 90 seconds fresh TTL
const MAX_CACHE_ENTRIES = 200;

export const clearApiCache = (pathPrefix?: string) => {
  if (!pathPrefix) {
    sessionGeneration += 1;
    GET_CACHE.clear();
    IN_FLIGHT_GETS.clear();
    return;
  }
  for (const key of GET_CACHE.keys()) {
    if (key.includes(pathPrefix)) {
      GET_CACHE.delete(key);
    }
  }
};

export const setAccessToken = (token: string | null) => {
  if (accessToken !== token) {
    clearApiCache();
  }
  accessToken = token;
  try {
    if (token) sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    else sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
};

export const getAccessToken = () => accessToken;

/** Called when the refresh token is no longer valid (user must log in again). */
export const setSessionExpiredHandler = (handler: (() => void) | null) => {
  onSessionExpired = handler;
};

export const newIdempotencyKey = () =>
  uuidV4();

const buildUrl = (path: string, query?: Query) => {
  const qs = query
    ? Object.entries(query)
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join('&')
    : '';
  return `${API_BASE_URL}${path}${qs ? `?${qs}` : ''}`;
};

/** Exchanges the refresh cookie for a new access token. Returns the raw session payload or null. */
export const refreshSession = async (tenantSlug?: string): Promise<any | null> => {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (tenantSlug) headers['X-Tenant-Slug'] = tenantSlug;
  const res = await fetch(`${API_BASE_URL}/auth/refresh`, { method: 'POST', headers, credentials: 'include' });
  if (!res.ok) return null;
  const json = await res.json();
  setAccessToken(json.data?.token ?? null);
  return json.data ?? null;
};

const tryRefresh = async (): Promise<boolean> => {
  if (!refreshInFlight) {
    refreshInFlight = refreshSession()
      .then((s) => !!s)
      .catch(() => false)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
};

async function fetchFromNetwork<T = any>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', ...(opts.headers || {}) };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;

  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method,
      headers,
      credentials: 'include',
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the SalonOS server. Please check your connection and that the API is running.');
  }

  if (res.status === 401 && !opts.skipRefresh && !path.startsWith('/auth/')) {
    if (await tryRefresh()) return apiRequest<T>(method, path, { ...opts, skipRefresh: true });
    setAccessToken(null);
    onSessionExpired?.();
  }

  const json = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const err = json?.error;
    if (
      !path.startsWith('/auth/') &&
      (res.status === 401 || err?.code === 'SESSION_NOT_ALLOWED' || err?.code === 'TENANT_SUSPENDED')
    ) {
      setAccessToken(null);
      onSessionExpired?.();
    }
    throw new ApiError(res.status, err?.code || 'HTTP_ERROR', err?.message || `Request failed (${res.status})`, err?.details);
  }
  if (res.status !== 204 && json === null) {
    throw new ApiError(res.status, 'INVALID_RESPONSE', 'Invalid JSON response from server. Please verify your API URL.');
  }
  return (json?.data ?? json) as T;
}

export async function apiRequest<T = any>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
  const isGet = method === 'GET';

  // Any non-GET mutation (POST/PUT/PATCH/DELETE) modifies data:
  // Invalidate in-memory cache so all subsequent page views fetch fresh data
  if (!isGet) {
    const result = await fetchFromNetwork<T>(method, path, opts);
    clearApiCache();
    return result;
  }

  // Auth endpoints should never be served from client cache
  if (path.startsWith('/auth/')) {
    return fetchFromNetwork<T>(method, path, opts);
  }

  const reqGen = sessionGeneration;
  const partition = extractCachePartition(accessToken);
  const cacheKey = `${partition}::${buildUrl(path, opts.query)}`;
  const now = Date.now();

  if (!opts.bypassCache) {
    const cached = GET_CACHE.get(cacheKey);
    const ttl = opts.ttl ?? DEFAULT_CACHE_TTL_MS;

    // 1. In-Memory Cache Hit: Return cached data instantly (0ms)
    if (cached && now - cached.timestamp < ttl) {
      // Stale-While-Revalidate: If data is older than half its TTL, silently re-fetch in background
      const isPastHalfTtl = now - cached.timestamp > ttl / 2;
      if (isPastHalfTtl && !IN_FLIGHT_GETS.has(cacheKey)) {
        const bgPromise = fetchFromNetwork<T>('GET', path, { ...opts, bypassCache: true })
          .then((fresh) => {
            if (reqGen === sessionGeneration) {
              GET_CACHE.set(cacheKey, { data: fresh, timestamp: Date.now() });
            }
            return fresh;
          })
          .catch(() => cached.data)
          .finally(() => {
            IN_FLIGHT_GETS.delete(cacheKey);
          });
        IN_FLIGHT_GETS.set(cacheKey, bgPromise);
      }
      return Promise.resolve(cached.data as T);
    }

    // 2. In-Flight Request Deduplication (prevents duplicate simultaneous calls)
    if (IN_FLIGHT_GETS.has(cacheKey)) {
      return IN_FLIGHT_GETS.get(cacheKey)! as Promise<T>;
    }
  }

  // 3. Network Fetch: Populate in-memory cache only if the same session generation is still active
  const networkPromise = fetchFromNetwork<T>('GET', path, opts)
    .then((fresh) => {
      if (!opts.bypassCache && reqGen === sessionGeneration) {
        if (GET_CACHE.size >= MAX_CACHE_ENTRIES) {
          const oldest = GET_CACHE.keys().next().value;
          if (oldest) GET_CACHE.delete(oldest);
        }
        GET_CACHE.set(cacheKey, { data: fresh, timestamp: Date.now() });
      }
      return fresh;
    })
    .finally(() => {
      IN_FLIGHT_GETS.delete(cacheKey);
    });

  if (!opts.bypassCache) {
    IN_FLIGHT_GETS.set(cacheKey, networkPromise);
  }

  return networkPromise;
}

export const api = {
  get:    <T = any>(path: string, query?: Query, opts?: { bypassCache?: boolean; ttl?: number; headers?: Record<string, string> }) => apiRequest<T>('GET', path, { query, ...opts }),
  post:   <T = any>(path: string, body?: unknown, idempotencyKey?: string, headers?: Record<string, string>) => apiRequest<T>('POST', path, { body: body ?? {}, idempotencyKey, headers }),
  put:    <T = any>(path: string, body?: unknown) => apiRequest<T>('PUT', path, { body: body ?? {} }),
  patch:  <T = any>(path: string, body?: unknown) => apiRequest<T>('PATCH', path, { body: body ?? {} }),
  delete: <T = any>(path: string) => apiRequest<T>('DELETE', path),
};

/** GET that resolves to null on 404 (for `getX(id): Promise<X | null>` contract methods). */
export async function getOrNull<T>(path: string): Promise<T | null> {
  try {
    return await api.get<T>(path);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}
import { uuidV4 } from '../../lib/uuid';
