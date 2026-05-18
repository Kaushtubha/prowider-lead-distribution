/**
 * WEBHOOK HANDLER
 * ===============
 * Simulates a payment gateway webhook that resets provider quotas.
 *
 * IDEMPOTENCY STRATEGY:
 * 1. Every webhook call must include a unique `eventId` (UUID from caller)
 * 2. On receipt, we try to INSERT into WebhookEvent with that ID
 * 3. If the ID already exists (duplicate call), Prisma throws P2002 → we return 200 OK
 *    This means: repeated calls are safe — they acknowledge but do NOT re-process
 * 4. Only first call with a given eventId actually resets quotas
 *
 * This is the standard "inbox idempotency" pattern used in production systems.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { broadcastDashboardUpdate } from "@/lib/sse";
import { Prisma } from "@prisma/client";
import { z } from "zod";

const WebhookSchema = z.object({
  eventId: z.string().uuid("eventId must be a valid UUID"),
  eventType: z.string().default("subscription.renewed"),
  providerId: z.number().int().positive().optional(), // Optional: reset specific provider, else reset all
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = WebhookSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: "Validation failed",
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { eventId, eventType, providerId } = parsed.data;

    // Attempt to record this webhook event atomically.
    // If the eventId already exists, Prisma throws P2002 (unique violation).
    try {
      await prisma.$transaction(async (tx) => {
        // Record the event first — this is our idempotency check
        await tx.webhookEvent.create({
          data: {
            id: eventId,
            eventType,
            payload: { providerId: providerId ?? "all" },
            status: "processed",
          },
        });

        // Only execute the business logic if event creation succeeded
        if (providerId) {
          // Reset a single provider's quota
          await tx.provider.update({
            where: { id: providerId },
            data: { leadsReceived: 0 },
          });
        } else {
          // Reset all providers' quotas
          await tx.provider.updateMany({
            data: { leadsReceived: 0 },
          });
        }
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        // IDEMPOTENCY HIT: this event was already processed
        return NextResponse.json(
          {
            success: true,
            idempotent: true,
            message: `Event ${eventId} was already processed. No action taken.`,
          },
          { status: 200 }
        );
      }
      throw err;
    }

    // Broadcast realtime update to dashboard clients
    try {
      await broadcastDashboardUpdate({ reason: "quota_reset" });
    } catch (e) {
      console.error("[SSE] Broadcast failed (non-fatal):", e);
    }

    return NextResponse.json({
      success: true,
      idempotent: false,
      message: providerId
        ? `Quota reset for Provider ${providerId}`
        : "Quota reset for all providers",
    });
  } catch (err) {
    console.error("[POST /api/webhook] Error:", err);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}
