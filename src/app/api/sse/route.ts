import { NextResponse } from "next/server";
import { addSseClient, removeSseClient } from "@/lib/sse";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const encoder = new TextEncoder();

  let clientController: ReadableStreamDefaultController | null = null;

  const stream = new ReadableStream({
    start(controller) {
      clientController = controller;
      addSseClient(controller);

      // Send an initial connection acknowledgement
      const init = encoder.encode(
        `data: ${JSON.stringify({ type: "connected", timestamp: new Date().toISOString() })}\n\n`
      );
      controller.enqueue(init);

      // Heartbeat every 25 seconds to keep connection alive through proxies
      const heartbeatInterval = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: heartbeat\n\n`));
        } catch {
          clearInterval(heartbeatInterval);
          if (clientController) removeSseClient(clientController);
        }
      }, 25000);

      // Cleanup on stream close
      return () => {
        clearInterval(heartbeatInterval);
        if (clientController) {
          removeSseClient(clientController);
          clientController = null;
        }
      };
    },
    cancel() {
      if (clientController) {
        removeSseClient(clientController);
        clientController = null;
      }
    },
  });

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no", // Disable nginx buffering
    },
  });
}
