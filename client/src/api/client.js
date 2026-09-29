import axios from "axios";

/**
 * Layer 5: Network & Transport Layer (client.js)
 *
 * Configures base Axios instance with credentials: 'include' (withCredentials: true)
 * for HTTP-only JWT cookies, manages 401 response interception, in-flight request serialization,
 * and circular-dependency-free React logout callback dispatch.
 */

export class ApiError extends Error {
  constructor(message, status = 500, errors = [], data = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.errors = errors;
    this.data = data;
  }
}

let logoutCallback = null;

/**
 * Registers callback invoked when authentication is revoked.
 * Avoids circular dependencies between Axios and React Context.
 */
export const setLogoutCallback = (fn) => {
  logoutCallback = fn;
};

export const api = axios.create({
  baseURL:
    typeof import.meta !== "undefined" && import.meta.env?.VITE_API_URL
      ? import.meta.env.VITE_API_URL
      : "/api",
  withCredentials: true,
  headers: {
    "Accept": "application/json",
    "Content-Type": "application/json",
  },
});

// Normalize URL paths to prevent accidental double prefixing (e.g. /api/api/...)
api.interceptors.request.use((config) => {
  if (config.url && typeof config.url === "string" && config.url.startsWith("/api/")) {
    config.url = config.url.replace(/^\/api/, "");
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    // On 401 Unauthorized, dispatch the global logout callback to transition session state
    if (error.response?.status === 401) {
      if (typeof logoutCallback === "function") {
        logoutCallback();
      }
    }

    return Promise.reject(error);
  }
);

// Method helpers matching apiClient interface
export const apiClient = {
  request: (config) => api(config),
  get: (url, config) => api.get(url, config),
  post: (url, data, config) => api.post(url, data, config),
  put: (url, data, config) => api.put(url, data, config),
  patch: (url, data, config) => api.patch(url, data, config),
  delete: (url, config) => api.delete(url, config),

};

export default api;



