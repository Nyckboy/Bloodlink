import type { Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import webpush from 'web-push';
import nodemailer from 'nodemailer';
import { ResilientClient, type Logger, type TokenVerifier } from '@bloodlink/common';
import type { Directory, Mailer, PushSender, PushSubscriptionData, Realtime } from './model';

/**
 * Socket.IO on the service's own HTTP server. The gateway only tunnels /socket.io:
 * the browser sends its Keycloak token in the handshake and it is verified here.
 */
export function createRealtime(
  server: HttpServer,
  verify: TokenVerifier,
  corsOrigins: string[],
  logger: Logger
) {
  const io = new Server(server, { path: '/socket.io', cors: { origin: corsOrigins } });
  io.use(async (socket, next) => {
    const token = (socket.handshake.auth as { token?: unknown })?.token;
    if (typeof token !== 'string') return next(new Error('unauthorized'));
    try {
      const user = await verify(token);
      socket.data.userId = user.id;
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });
  io.on('connection', (socket) => {
    void socket.join(`user:${socket.data.userId}`);
    logger.debug({ userId: socket.data.userId }, 'Socket connected');
  });
  const realtime: Realtime = {
    toUser: (userId, event, data) => {
      io.to(`user:${userId}`).emit(event, data);
    }
  };
  return { io, realtime };
}

export function createPushSender(
  keys: { publicKey: string; privateKey: string },
  subject: string
): PushSender {
  webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
  return {
    send: async (sub: PushSubscriptionData, payload) => {
      await webpush.sendNotification(sub, JSON.stringify(payload), { TTL: 12 * 3600 });
    }
  };
}

export function createMailer(url: string, from: string): Mailer {
  const transport = nodemailer.createTransport(url);
  return {
    send: async (to, subject, text) => {
      await transport.sendMail({ from, to, subject, text });
    }
  };
}

/** Who to notify: donor contact (donor-service), centre agents (inventory-service), donors of a type (matching). */
export class HttpDirectory implements Directory {
  constructor(
    private readonly donors: ResilientClient,
    private readonly inventory: ResilientClient,
    private readonly matching: ResilientClient
  ) {}

  async donorsOfType(bloodType: string, lat: number, lng: number) {
    const res = await this.matching.post<{ donors: { donorId: string; distanceKm: number }[] }>(
      '/internal/match',
      {
        requiredTypes: [bloodType],
        exact: true,
        lat,
        lng
      }
    );
    return res.donors;
  }

  async donorContact(donorId: string) {
    return this.donors.get<{ firstName: string; email: string | null }>(
      `/internal/donors/${encodeURIComponent(donorId)}/contact`
    );
  }

  async centerAgents(centerId: string) {
    const res = await this.inventory.get<{ agentIds: string[] }>(
      `/internal/centers/${encodeURIComponent(centerId)}/members`
    );
    return res.agentIds;
  }
}
