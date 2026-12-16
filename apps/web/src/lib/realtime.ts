import { useEffect } from 'react';
import { io, Socket } from 'socket.io-client';
import { accessToken } from './auth';

/**
 * One Socket.IO connection per tab, through the gateway (/socket.io). The Keycloak token is sent
 * in the handshake and checked by notification-service; a fresh one is sent on every reconnect.
 */
let socket: Socket | null = null;

function connect(): Socket {
  socket ??= io({
    path: '/socket.io',
    auth: (cb) => {
      void accessToken().then((token) => cb({ token }));
    }
  });
  return socket;
}

export function disconnectRealtime() {
  socket?.disconnect();
  socket = null;
}

/** Calls `handler` each time the server sends `event` to the signed-in user. */
export function useRealtime<T = unknown>(event: string, handler: (data: T) => void) {
  useEffect(() => {
    const s = connect();
    s.on(event, handler);
    return () => {
      s.off(event, handler);
    };
  }, [event, handler]);
}
