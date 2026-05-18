import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { allocateProviders } from "@/lib/allocationEngine";
import { Prisma } from "@prisma/client";

// Test tool route: generate N leads simultaneously to test concurrency
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const count = Math.min(body.count || 10, 20); // Cap at 20 for safety
    const serviceId = body.serviceId || 1;

    const results: {
      success: boolean;
      leadId?: string;
      assignedProviders?: number[];
      error?: string;
      duplicate?: boolean;
    }[] = [];

    // Create leads concurrently — this intentionally tests our concurrency handling
    const promises = Array.from({ length: count }, (_, i) => async () => {
      const phone = `99${String(Date.now()).slice(-6)}${String(i).padStart(2, "0")}`;
      try {
        const lead = await prisma.lead.create({
          data: {
            name: `Test User ${i + 1}`,
            phone,
            city: "TestCity",
            serviceId,
            description: `Concurrency test lead #${i + 1}`,
          },
        });
        const allocation = await allocateProviders(lead.id, serviceId);
        return {
          success: true,
          leadId: lead.id,
          assignedProviders: allocation.assignedProviderIds,
        };
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === "P2002"
        ) {
          return { success: false, duplicate: true, error: "Duplicate lead" };
        }
        return { success: false, error: String(err) };
      }
    });

    // Fire all concurrently — the allocation engine handles this safely
    const settled = await Promise.allSettled(promises.map((fn) => fn()));
    for (const r of settled) {
      results.push(r.status === "fulfilled" ? r.value : { success: false, error: "Promise rejected" });
    }

    return NextResponse.json({
      success: true,
      data: {
        requested: count,
        successful: results.filter((r) => r.success).length,
        failed: results.filter((r) => !r.success).length,
        results,
      },
    });
  } catch (err) {
    console.error("[POST /api/leads/bulk] Error:", err);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}
