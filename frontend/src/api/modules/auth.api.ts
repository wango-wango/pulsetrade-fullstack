import type { AuthMeResponse, LoginResponse } from "../../types";
import { apiInterceptors } from "../request";

export const authApi = {
  login: async (username: string, password: string): Promise<LoginResponse> =>
    apiInterceptors<LoginResponse>("post", "/api/v1/auth/login", {
      username,
      password,
    }),

  me: async (): Promise<AuthMeResponse> =>
    apiInterceptors<AuthMeResponse>("get", "/api/v1/auth/me"),
};
