import axios from 'axios';
import { serverReady } from './serverBatch.ts';
import { serverCall } from '../lib/serverStatus.ts';

const STORAGE_KEY = 'ips_api_key';

const axiosClient = axios.create({
  baseURL: (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL) || 'http://localhost:8000',
  headers: {
    'Content-Type': 'application/json',
  },
});

// A registered callback to fetch Clerk's JWT token dynamically from React context
let getClerkToken: ((options?: { skipCache?: boolean }) => Promise<string | null>) | null = null;

// Loading calls should be quick, so a slow one is worth telling the user about. Calculations may take their time.
const send = axios.getAdapter(axiosClient.defaults.adapter);
axiosClient.defaults.adapter = config => {
  if (config.method !== 'get' && !config.url?.startsWith('/batching/')) return send(config);
  return send(config).finally(serverCall());
};

export const setClerkTokenFetcher = (
  fetcher: (options?: { skipCache?: boolean }) => Promise<string | null>
) => {
  getClerkToken = fetcher;
};

export const clearStoredApiKey = () => {
  localStorage.removeItem(STORAGE_KEY);
};

/**
 * Bearer token for requests made outside axios (e.g. fetch-based SSE streams).
 * Same priority as the request interceptor: stored API key, then fresh Clerk JWT.
 */
export const getAuthToken = async (): Promise<string | null> => {
  const storedApiKey = localStorage.getItem(STORAGE_KEY);
  if (storedApiKey) return storedApiKey;
  if (!getClerkToken) return null;
  try {
    return await getClerkToken({ skipCache: true });
  } catch (err) {
    console.error('Failed to get Clerk token:', err);
    return null;
  }
};

/** fetch() for streams, with the same sign-in rules as axios: a refused key is renewed once. */
export const authFetch = async (path: string, init: RequestInit = {}): Promise<Response> => {
  const url = path.startsWith('http') ? path : `${String(axiosClient.defaults.baseURL ?? '').replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
  const send = (token: string | null) => fetch(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  const res = await send(await getAuthToken());
  if (res.status !== 401) return res;
  clearStoredApiKey();
  const fresh = await getAuthToken();
  return fresh ? send(fresh) : res;
};

axiosClient.interceptors.request.use(
  async (config) => {
    // These endpoints read the server's active workspace: make sure it is the one open in this tab
    if (config.url?.startsWith('/optimization/')) await serverReady();

    // 1. Check for long-lived backend API key in localStorage (Mode 1 - Section 3 of frontend_auth.md)
    const storedApiKey = localStorage.getItem(STORAGE_KEY);
    if (storedApiKey) {
      config.headers.Authorization = `Bearer ${storedApiKey}`;
      return config;
    }

    // 2. Fall back to fresh Clerk JWT (Mode 2 - Section 4 of frontend_auth.md)
    if (getClerkToken) {
      try {
        const token = await getClerkToken({ skipCache: true });
        if (token) {
          config.headers.Authorization = `Bearer ${token}`;
        }
      } catch (err) {
        console.error('Failed to attach Clerk token to request:', err);
      }
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

axiosClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (
      error.response &&
      error.response.status === 401 &&
      originalRequest &&
      !originalRequest._isRetry
    ) {
      originalRequest._isRetry = true;

      // Clear the stored API key only if it is the one that was refused: a request that was already
      // on its way must not throw away the newer key that replaced it
      const usedKey = String(originalRequest.headers?.Authorization ?? '').replace(/^Bearer /, '');
      const storedKey = localStorage.getItem(STORAGE_KEY);
      if (storedKey && storedKey !== usedKey) {
        originalRequest.headers.Authorization = `Bearer ${storedKey}`;
        return axiosClient(originalRequest);
      }
      if (storedKey) clearStoredApiKey();

      // Fetch fresh Clerk token (bypassing any cached state)
      if (getClerkToken) {
        try {
          const freshToken = await getClerkToken({ skipCache: true });
          if (freshToken) {
            originalRequest.headers.Authorization = `Bearer ${freshToken}`;
            return axiosClient(originalRequest);
          }
        } catch (refreshErr) {
          console.error('Clerk token refresh on 401 failed:', refreshErr);
        }
      }

      return Promise.reject(error);
    }

    return Promise.reject(error);
  }
);

export default axiosClient;

