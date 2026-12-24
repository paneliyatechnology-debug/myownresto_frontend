import { io, type Socket } from 'socket.io-client';
import { backendUrl, socketAuth, getToken } from '../../api/client';

export interface OrdersSocketHandlers {
  outletId: string;
  onOrderSnapshot?: (payload: any) => void;
  onTableUpdated?: (payload: any) => void;
  onOrderActivity?: (payload: any) => void;
  onKotUpdated?: (payload: any) => void;
  onReconnect?: () => void;
  onConnectionChange?: (connected: boolean) => void;
}

/**
 * Connects to the authenticated `/ws/orders` Socket.IO namespace for a given outlet.
 * Automatically re-joins the outlet room and triggers `onReconnect` after network drops.
 */
export function connectOrdersSocket(handlers: OrdersSocketHandlers): () => void {
  const token = getToken();
  if (!token) {
    handlers.onConnectionChange?.(false);
    return () => {};
  }

  let connectedBefore = false;
  const socket: Socket = io(backendUrl('/ws/orders'), {
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 8000,
    auth: socketAuth(handlers.outletId),
  });

  socket.on('connect', () => {
    handlers.onConnectionChange?.(true);
    socket.emit('joinOutlet', { outletId: handlers.outletId });
    if (connectedBefore) {
      handlers.onReconnect?.();
    }
    connectedBefore = true;
  });

  socket.on('disconnect', () => {
    handlers.onConnectionChange?.(false);
  });

  if (handlers.onOrderSnapshot) socket.on('order.snapshot', handlers.onOrderSnapshot);
  if (handlers.onTableUpdated) socket.on('table.updated', handlers.onTableUpdated);
  if (handlers.onOrderActivity) socket.on('order.activity', handlers.onOrderActivity);
  if (handlers.onKotUpdated) socket.on('kot.updated', handlers.onKotUpdated);

  return () => {
    socket.disconnect();
  };
}
