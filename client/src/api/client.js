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

let isRefreshing = false;
let failedQueue = [];
let logoutCallback = null;

/**
 * Registers callback invoked when authentication is revoked.
 * Avoids circular dependencies between Axios and React Context.
 */
export const setLogoutCallback = (fn) => {
  logoutCallback = fn;
};

const processQueue = (error) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve();
    }
  });
  failedQueue = [];
};

const isAuthEndpoint = (url) => {
  if (!url) return false;
  return (
    url.includes("/auth/google") ||
    url.includes("/auth/logout") ||
    url.includes("/auth/refresh") ||
    url.includes("/login")
  );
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

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Handle 401 Unauthorized
    if (
      error.response?.status === 401 &&
      !originalRequest?._retry &&
      !isAuthEndpoint(originalRequest?.url)
    ) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then(() => api(originalRequest))
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        await api.post("/auth/refresh", {});
        processQueue(null);
        return api(originalRequest);
      } catch (refreshErr) {
        processQueue(refreshErr);
        if (typeof logoutCallback === "function") {
          logoutCallback();
        }
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    if (error.response?.status === 401 && isAuthEndpoint(originalRequest?.url)) {
      if (typeof logoutCallback === "function" && originalRequest?.url?.includes("/logout")) {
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
