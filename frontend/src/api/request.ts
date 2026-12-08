import axios, {
  AxiosError,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from "axios";
import type { ProblemDetail } from "../types";

export type HttpMethod = "get" | "post" | "put" | "patch" | "delete";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

const AUTH_TOKEN_KEY = "pulsetrade:token";

const readAuthToken = (): string | null => {
  try {
    return sessionStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
};

export const http = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? "",
  timeout: 30_000,
  headers: {
    "Content-Type": "application/json",
  },
});

http.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const token = readAuthToken();
    if (token && !config.headers.Authorization) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error: unknown) => Promise.reject(error),
);

const toApiError = (error: unknown): ApiError => {
  if (error instanceof ApiError) {
    return error;
  }
  if (axios.isAxiosError(error)) {
    const axiosErr = error as AxiosError<ProblemDetail>;
    const status = axiosErr.response?.status ?? 0;
    const problem = axiosErr.response?.data;
    const fallback = axiosErr.response
      ? `${status} ${axiosErr.response.statusText}`
      : axiosErr.message || "Network error";
    const message = problem?.detail ?? problem?.title ?? fallback;
    return new ApiError(status, message);
  }
  return new ApiError(
    0,
    error instanceof Error ? error.message : "Unknown request error",
  );
};

http.interceptors.response.use(
  (response: AxiosResponse) => {
    if (response.status === 204) {
      return undefined;
    }
    return response.data;
  },
  (error: unknown) => Promise.reject(toApiError(error)),
);

/**
 * Unified Axios request gateway.
 * All domain API modules must send requests through this function using async/await.
 */
export const apiInterceptors = async <T>(
  method: HttpMethod,
  url: string,
  data?: unknown,
): Promise<T> => {
  try {
    switch (method) {
      case "get":
        return (await http.get(url, { params: data })) as T;
      case "post":
        return (await http.post(url, data)) as T;
      case "put":
        return (await http.put(url, data)) as T;
      case "patch":
        return (await http.patch(url, data)) as T;
      case "delete":
        return (await http.delete(url, { data })) as T;
    }
  } catch (error) {
    throw toApiError(error);
  }
};
