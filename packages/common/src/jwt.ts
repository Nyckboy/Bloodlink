import { createRemoteJWKSet, jwtVerify, JWTPayload, JWTVerifyGetKey } from 'jose';
import { ROLES, type Role } from './headers';
import type { AuthUser } from './middleware';

/**
 * Keycloak access-token verification, shared by the gateway (every HTTP call)
 * and notification-service (Socket.IO handshakes, which the gateway only tunnels).
 */
export interface KeycloakClaims extends JWTPayload {
  azp?: string;
  email?: string;
  name?: string;
  preferred_username?: string;
  realm_access?: { roles?: string[] };
}

export type TokenVerifier = (token: string) => Promise<AuthUser>;

export function createVerifier(opts: {
  issuer: string;
  allowedClients: string[];
  keys?: JWTVerifyGetKey;
  jwksUrl?: string;
}): TokenVerifier {
  const keys = opts.keys ?? createRemoteJWKSet(new URL(opts.jwksUrl!));
  return async (token) => {
    const { payload } = await jwtVerify<KeycloakClaims>(token, keys, {
      issuer: opts.issuer,
      algorithms: ['RS256'],
      clockTolerance: 5
    });
    if (!payload.sub) throw new Error('Token has no subject');
    if (!payload.azp || !opts.allowedClients.includes(payload.azp)) {
      throw new Error(`Token issued for unexpected client ${payload.azp}`);
    }
    const roles = (payload.realm_access?.roles ?? []).filter((r): r is Role =>
      (ROLES as readonly string[]).includes(r)
    );
    return { id: payload.sub, roles, email: payload.email, name: payload.name ?? payload.preferred_username };
  };
}
