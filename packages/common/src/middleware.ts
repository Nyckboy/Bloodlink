import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import { HEADERS, ROLES, Role } from './headers';
import { HttpError } from './errors';

export interface AuthUser {
  id: string;
  roles: Role[];
  email?: string;
  name?: string;
}

declare module 'http' {
  interface IncomingMessage {
    correlationId?: string;
  }
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/** Reuses the incoming correlation id or creates one, and echoes it in the response. */
export const correlationId: RequestHandler = (req, res, next) => {
  const incoming = req.header(HEADERS.correlationId);
  const id = incoming && incoming.length <= 128 ? incoming : randomUUID();
  req.correlationId = id;
  req.headers[HEADERS.correlationId] = id;
  res.setHeader(HEADERS.correlationId, id);
  next();
};

/** Builds req.user from gateway headers. Does not reject anonymous requests. */
export const authContext: RequestHandler = (req, _res, next) => {
  const id = req.header(HEADERS.userId);
  if (id) {
    const roles = (req.header(HEADERS.userRoles) ?? '')
      .split(',')
      .map((r) => r.trim())
      .filter((r): r is Role => (ROLES as readonly string[]).includes(r));
    req.user = {
      id,
      roles,
      email: req.header(HEADERS.userEmail) ?? undefined,
      name: req.header(HEADERS.userName) ? decodeURIComponent(req.header(HEADERS.userName)!) : undefined
    };
  }
  next();
};

export const requireAuth: RequestHandler = (req, _res, next) => {
  next(req.user ? undefined : HttpError.unauthorized());
};

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(HttpError.unauthorized());
    if (!req.user.roles.some((r) => roles.includes(r))) return next(HttpError.forbidden());
    next();
  };
}
