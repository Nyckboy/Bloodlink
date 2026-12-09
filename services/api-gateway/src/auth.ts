import { createRemoteJWKSet, jwtVerify, JWTPayload, JWTVerifyGetKey } from 'jose';
import type { RequestHandler } from 'express';
import { AuthUser, HEADERS, HttpError, ROLES, Role } from '@bloodlink/common';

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

const IDENTITY_HEADERS = [HEADERS.userId, HEADERS.userRoles, HEADERS.userEmail, HEADERS.userName];

/** Never trust identity headers coming from outside: always remove them first. */
export const stripIdentityHeaders: RequestHandler = (req, _res, next) => {
  for (const h of IDENTITY_HEADERS) delete req.headers[h];
  next();
};

function bearer(header: string | undefined): string | null {
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}

/**
 * Verifies the JWT once (CDC A-02) and forwards the identity to services as headers.
 * `isPublic` lets selected paths through without a token (the identity is still added if one is sent).
 */
export function authenticate(verify: TokenVerifier, isPublic: (path: string) => boolean): RequestHandler {
  return async (req, _res, next) => {
    const token = bearer(req.header('authorization'));
    if (!token) {
      return next(isPublic(req.originalUrl) ? undefined : HttpError.unauthorized());
    }
    try {
      const user = await verify(token);
      req.user = user;
      req.headers[HEADERS.userId] = user.id;
      req.headers[HEADERS.userRoles] = user.roles.join(',');
      if (user.email) req.headers[HEADERS.userEmail] = user.email;
      if (user.name) req.headers[HEADERS.userName] = encodeURIComponent(user.name);
      next();
    } catch (err) {
      req.log?.info({ reason: (err as Error).message }, 'Rejected token');
      next(HttpError.unauthorized('Invalid or expired token'));
    }
  };
}
