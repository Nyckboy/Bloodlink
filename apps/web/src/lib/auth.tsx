import Keycloak from 'keycloak-js';
import { createContext, ReactNode, useContext, useEffect, useState } from 'react';

export type Role = 'DONOR' | 'CENTER_AGENT' | 'ADMIN';

export const keycloak = new Keycloak({
  url: import.meta.env.VITE_KEYCLOAK_URL ?? 'http://localhost:8080',
  realm: import.meta.env.VITE_KEYCLOAK_REALM ?? 'bloodlink',
  clientId: import.meta.env.VITE_KEYCLOAK_CLIENT ?? 'bloodlink-web'
});

export interface AuthUser {
  id: string;
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  roles: Role[];
}

interface AuthState {
  ready: boolean;
  user: AuthUser | null;
  login: () => void;
  register: () => void;
  logout: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

function readUser(): AuthUser | null {
  const t = keycloak.tokenParsed as
    (Record<string, unknown> & { realm_access?: { roles?: string[] } }) | undefined;
  if (!t?.sub) return null;
  const roles = (t.realm_access?.roles ?? []).filter((r): r is Role =>
    ['DONOR', 'CENTER_AGENT', 'ADMIN'].includes(r)
  );
  return {
    id: t.sub as string,
    name: (t.name as string) ?? (t.preferred_username as string) ?? '',
    firstName: (t.given_name as string) ?? '',
    lastName: (t.family_name as string) ?? '',
    email: (t.email as string) ?? '',
    roles
  };
}

// Init once (React StrictMode mounts effects twice in dev).
let initPromise: Promise<boolean> | null = null;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    initPromise ??= keycloak.init({
      onLoad: 'check-sso',
      pkceMethod: 'S256',
      silentCheckSsoRedirectUri: `${window.location.origin}/silent-check-sso.html`,
      checkLoginIframe: false
    });
    initPromise
      .then(() => setUser(readUser()))
      .catch(() => setUser(null))
      .finally(() => setReady(true));
    keycloak.onAuthLogout = () => setUser(null);
  }, []);

  const value: AuthState = {
    ready,
    user,
    login: () => keycloak.login({ locale: document.documentElement.lang }),
    register: () => keycloak.register({ locale: document.documentElement.lang }),
    logout: () => keycloak.logout({ redirectUri: window.location.origin })
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}

/** Fresh access token (refreshed when it expires in less than 30 s). */
export async function accessToken(): Promise<string | undefined> {
  if (!keycloak.authenticated) return undefined;
  try {
    await keycloak.updateToken(30);
  } catch {
    keycloak.login();
  }
  return keycloak.token;
}
