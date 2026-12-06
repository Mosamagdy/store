export type UserRole = 'ADMIN' | 'STAFF' | 'CUSTOMER';

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole | string;
  isGuest: boolean;
  name?: string | null;
  phone?: string | null;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface AuthResult {
  user: AuthUser;
  tokens: AuthTokens;
}

export interface ApiEnvelope<T> {
  data: T;
  meta: Record<string, unknown> | null;
}

export interface ApiErrorResponse {
  error: {
    code: string;
    statusCode: number;
    message: string;
    details?: Array<{ field?: string; message: string }> | string[] | any;
    requestId?: string;
  };
}
