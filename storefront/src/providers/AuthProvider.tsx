'use client';

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from 'react';
import dynamic from 'next/dynamic';
import {
  AuthUser,
  AuthResult,
  RegisterInput,
  LoginInput,
  ClaimAccountInput,
  UpdateProfileInput,
  ChangePasswordInput,
} from '@/types';
import { clearLegacyClientAuthCookies, clearAuthSession } from '@/lib/auth-cookies';
import { authService, userService, cartService, getStoredCartToken, ApiRequestError } from '@/lib/api';

const AuthModal = dynamic(
  () => import('@/components/auth/AuthModal').then((mod) => mod.AuthModal),
  { ssr: false }
);

const AccountModal = dynamic(
  () => import('@/components/auth/AccountModal').then((mod) => mod.AccountModal),
  { ssr: false }
);

export type AuthModalView = 'login' | 'register' | 'claim';
export type AccountTab = 'profile' | 'addresses' | 'password' | 'summary';

interface AuthContextType {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (input: LoginInput) => Promise<AuthResult>;
  register: (input: RegisterInput) => Promise<AuthResult>;
  claimAccount: (input: ClaimAccountInput) => Promise<AuthResult>;
  logout: () => Promise<void>;
  updateProfile: (input: UpdateProfileInput) => Promise<AuthUser>;
  changePassword: (input: ChangePasswordInput) => Promise<void>;
  refreshUser: () => Promise<void>;
  isAuthModalOpen: boolean;
  authModalView: AuthModalView;
  authModalTitle?: string;
  authModalSubtitle?: string;
  openAuthModal: (
    view?: AuthModalView,
    onSuccess?: () => void,
    options?: { title?: string; subtitle?: string }
  ) => void;
  closeAuthModal: () => void;
  isAccountModalOpen: boolean;
  accountActiveTab: AccountTab;
  openAccountModal: (tab?: AccountTab) => void;
  closeAccountModal: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalView, setAuthModalView] = useState<AuthModalView>('login');
  const [authModalTitle, setAuthModalTitle] = useState<string | undefined>();
  const [authModalSubtitle, setAuthModalSubtitle] = useState<string | undefined>();
  const authCallbackRef = useRef<(() => void) | null>(null);

  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [accountActiveTab, setAccountActiveTab] = useState<AccountTab>('profile');

  const refreshUser = useCallback(async () => {
    setIsLoading(true);
    clearLegacyClientAuthCookies();
    try {
      let freshUser: AuthUser | null = null;
      try {
        freshUser = await userService.getMe();
      } catch (err) {
        // Expired/missing access token → try refresh below; other failures abort.
        if (!(err instanceof ApiRequestError && err.status === 401)) {
          throw err;
        }
      }

      if (freshUser) {
        setUser(freshUser);
        setIsAuthenticated(true);
        return;
      }

      const rotated = await authService.refreshSession().catch(() => null);
      if (rotated) {
        setUser(rotated);
        setIsAuthenticated(true);
      } else {
        setUser(null);
        setIsAuthenticated(false);
      }
    } catch {
      setUser(null);
      setIsAuthenticated(false);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Defer /me + refresh off the LCP/TBT critical path.
    let idleId: number | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      void refreshUser();
    };
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      idleId = window.requestIdleCallback(run, { timeout: 2000 });
    } else {
      timer = setTimeout(run, 2000);
    }
    return () => {
      if (idleId != null && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
        window.cancelIdleCallback(idleId);
      }
      if (timer) clearTimeout(timer);
    };
  }, [refreshUser]);

  const handlePostAuthMerge = async () => {
    const guestCartToken = getStoredCartToken();
    if (guestCartToken) {
      try {
        await cartService.mergeCart(guestCartToken);
      } catch {
        // continue
      }
    }
  };

  const login = async (input: LoginInput): Promise<AuthResult> => {
    const res = await authService.login(input);
    setUser(res.user);
    setIsAuthenticated(true);
    await handlePostAuthMerge();
    if (authCallbackRef.current) {
      const cb = authCallbackRef.current;
      authCallbackRef.current = null;
      cb();
    }
    setIsAuthModalOpen(false);
    return res;
  };

  const register = async (input: RegisterInput): Promise<AuthResult> => {
    const res = await authService.register(input);
    setUser(res.user);
    setIsAuthenticated(true);
    await handlePostAuthMerge();
    if (authCallbackRef.current) {
      const cb = authCallbackRef.current;
      authCallbackRef.current = null;
      cb();
    }
    setIsAuthModalOpen(false);
    return res;
  };

  const claimAccount = async (input: ClaimAccountInput): Promise<AuthResult> => {
    const res = await authService.claimAccount(input);
    setUser(res.user);
    setIsAuthenticated(true);
    await handlePostAuthMerge();
    if (authCallbackRef.current) {
      const cb = authCallbackRef.current;
      authCallbackRef.current = null;
      cb();
    }
    setIsAuthModalOpen(false);
    return res;
  };

  const logout = async (): Promise<void> => {
    await authService.logout();
    clearAuthSession();
    setUser(null);
    setIsAuthenticated(false);
    setIsAccountModalOpen(false);
  };

  const updateProfile = async (input: UpdateProfileInput): Promise<AuthUser> => {
    const updated = await userService.updateProfile(input);
    setUser(updated);
    return updated;
  };

  const changePassword = async (input: ChangePasswordInput): Promise<void> => {
    await userService.changePassword(input);
  };

  const openAuthModal = (
    view: AuthModalView = 'login',
    onSuccess?: () => void,
    options?: { title?: string; subtitle?: string }
  ) => {
    setAuthModalView(view);
    setAuthModalTitle(options?.title);
    setAuthModalSubtitle(options?.subtitle);
    authCallbackRef.current = onSuccess || null;
    setIsAuthModalOpen(true);
  };

  const closeAuthModal = () => {
    setIsAuthModalOpen(false);
    authCallbackRef.current = null;
    setAuthModalTitle(undefined);
    setAuthModalSubtitle(undefined);
  };

  const openAccountModal = (tab: AccountTab = 'profile') => {
    setAccountActiveTab(tab);
    setIsAccountModalOpen(true);
  };

  const closeAccountModal = () => {
    setIsAccountModalOpen(false);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated,
        isLoading,
        login,
        register,
        claimAccount,
        logout,
        updateProfile,
        changePassword,
        refreshUser,
        isAuthModalOpen,
        authModalView,
        authModalTitle,
        authModalSubtitle,
        openAuthModal,
        closeAuthModal,
        isAccountModalOpen,
        accountActiveTab,
        openAccountModal,
        closeAccountModal,
      }}
    >
      {children}
      <AuthModal />
      <AccountModal />
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}