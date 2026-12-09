/**
 * Headers set by the API gateway after verifying the Keycloak JWT.
 * Services must only be reachable through the internal Docker network,
 * so they can trust these headers.
 */
export const HEADERS = {
  correlationId: 'x-correlation-id',
  userId: 'x-user-id',
  userRoles: 'x-user-roles',
  userEmail: 'x-user-email',
  userName: 'x-user-name'
} as const;

export const ROLES = ['DONOR', 'CENTER_AGENT', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];
