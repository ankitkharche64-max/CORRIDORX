/**
 * Resolves the CorridorX backend base URL cleanly for both Vite dev proxy
 * and standalone/preview builds without hardcoding conflicting localhost/IPv6 hosts.
 */
export function getApiBaseUrl() {
  const configured = import.meta.env.VITE_BACKEND_URL || import.meta.env.VITE_API_URL;
  if (configured && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, '');
  }

  // In Vite dev mode, proxy /api and /socket.io through the active origin -> 127.0.0.1:5000
  if (import.meta.env.DEV) {
    return '';
  }

  if (typeof window !== 'undefined' && window.location?.hostname) {
    return `http://${window.location.hostname}:5000`;
  }

  return 'http://127.0.0.1:5000';
}

export function getSocketBaseUrl() {
  const apiBase = getApiBaseUrl();
  if (apiBase) return apiBase;
  return typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:5000';
}
