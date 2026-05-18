/**
 * SSE REALTIME LAYER
 * ==================
 * Simple server-sent events for dashboard push updates.
 * In a multi-instance deployment, replace with Redis pub/sub.
 *
 * Pattern: after any lead assignment completes, we call
 * broadcastDashboardUpdate() which pushes a "refresh" event
 * to all connected dashboard clients.
 */

// Module-level set of active SSE response writers
// NOTE: This works for single-instance deployments.
// For multi-instance: use Redis pub/sub or Pusher.
const clients = new Set<ReadableStreamDefaultController>();

export function addSseClient(controller: ReadableStreamDefaultController) {
  clients.add(controller);
}

export function removeSseClient(controller: ReadableStreamDefaultController) {
  clients.delete(controller);
}

export function getClientCount() {
  return clients.size;
}

/**
 * Broadcast a dashboard refresh event to all connected SSE clients.
 * Called after every successful lead allocation.
 */
export async function broadcastDashboardUpdate(data?: object) {
  const payload = JSON.stringify({
    type: "dashboard_update",
    timestamp: new Date().toISOString(),
    ...data,
  });

  const message = `data: ${payload}\n\n`;
  const encoder = new TextEncoder();
  const encoded = encoder.encode(message);

  const deadClients: ReadableStreamDefaultController[] = [];

  for (const controller of clients) {
    try {
      controller.enqueue(encoded);
    } catch {
      // Client disconnected — clean up
      deadClients.push(controller);
    }
  }

  for (const dead of deadClients) {
    clients.delete(dead);
  }
}
