// Shared Axios client for consistent API and auth handling.

import axios from "axios";

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_URL || "http://localhost:3000",
  withCredentials: true,
});

let inMemoryAccessToken = null;
let onAuthFailureCallback = null;

export const getAccessToken = () => inMemoryAccessToken;

export const setAccessToken = (token) => {
  inMemoryAccessToken = token;
};

export const setOnAuthFailure = (callback) => {
  onAuthFailureCallback = callback;
};

// Request Interceptor: Attach in-memory access token if available
apiClient.interceptors.request.use((config) => {
  if (inMemoryAccessToken) {
    config.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }
  return config;
});

// Response Interceptor: Silent refresh on 401 with concurrency queuing
let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Do not attempt refresh on auth endpoints (login, register, verify, password reset, refresh itself)
    const isAuthRequest =
      originalRequest?.url?.includes("/api/v1/auth/login") ||
      originalRequest?.url?.includes("/api/v1/auth/register") ||
      originalRequest?.url?.includes("/api/v1/auth/verify") ||
      originalRequest?.url?.includes("/api/v1/auth/re-verify") ||
      originalRequest?.url?.includes("/api/v1/auth/forgot-password") ||
      originalRequest?.url?.includes("/api/v1/auth/verify-otp") ||
      originalRequest?.url?.includes("/api/v1/auth/change-password") ||
      originalRequest?.url?.includes("/api/v1/auth/refresh");

    if (error.response?.status === 401 && !isAuthRequest && !originalRequest?._retry) {
      if (isRefreshing) {
        // Queue this request until current refresh finishes
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return apiClient(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const refreshResponse = await apiClient.post("/api/v1/auth/refresh");
        const newAccessToken = refreshResponse.data.accessToken;

        setAccessToken(newAccessToken);
        processQueue(null, newAccessToken);

        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        return apiClient(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);
        setAccessToken(null);
        if (typeof onAuthFailureCallback === "function") {
          onAuthFailureCallback();
        }

        // Redirect to login if user is on a protected route or session expired
        const publicPaths = [
          "/",
          "/login",
          "/get-started",
          "/forgot-password",
          "/verify",
          "/algorithms",
          "/simulation",
          "/monitor",
          "/docs",
        ];
        const currentPath = window.location.pathname;
        if (!publicPaths.some((path) => currentPath === path || currentPath.startsWith("/verify/"))) {
          window.location.href = "/login";
        }
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);
