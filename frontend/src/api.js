import axios from 'axios';

export const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
export const TOKEN_KEY = 'duediss-token';

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000, // roasts can take a few seconds (ML API + Gemini)
});

// Attach the JWT to every request
apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Token expired or user deleted -> back to the login screen
apiClient.interceptors.response.use(
  (res) => res,
  (err) => {
    const url = err?.config?.url || '';
    // A wrong password (login, Google, or "current password" in Settings) is not an expired session
    const isPasswordCheck = /\/auth\/(login|register|google|password)/.test(url);
    if (err?.response?.status === 401 && !isPasswordCheck) {
      localStorage.removeItem(TOKEN_KEY);
      window.dispatchEvent(new Event('duediss-logout'));
    }
    return Promise.reject(err);
  }
);
