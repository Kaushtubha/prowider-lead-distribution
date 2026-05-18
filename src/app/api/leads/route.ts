import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { allocateProviders } from "@/lib/allocationEngine";
import { z } from "zod";
import { Prisma } from "@prisma/client";

const LeadSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters"),
  phone: z
    .string()
    .regex(/^[0-9]{10}$/, "Phone must be a 10-digit number"),
  city: z.string().min(2, "City must be at least 2 characters"),
  serviceId: z.number().int().min(1).max(3),
  description: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = LeadSchema.safeParse(body);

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

    const { name, phone, city, serviceId, description } = parsed.data;

    // Create the lead — the unique constraint on (phone, serviceId) will
    // throw a P2002 error if a duplicate is attempted. This is DB-level enforcement.
    let lead;
    try {
      lead = await prisma.lead.create({
        data: {
          name,
          phone,
          city,
          serviceId,
          description,
        },
        include: {
          service: true,
        },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        return NextResponse.json(
          {
            success: false,
            error: "Duplicate lead: this phone number already has a lead for this service.",
          },
          { status: 409 }
        );
      }
      throw err;
    }

    // Run allocation AFTER lead creation, in its own serializable transaction
    // This separation ensures: if allocation fails, we don't lose the lead,
    // and allocation never creates a lead itself (clean separation of concerns).
    const allocationResult = await allocateProviders(lead.id, serviceId);

    return NextResponse.json(
      {
        success: true,
        data: {
          lead,
          allocation: allocationResult,
        },
        message: `Lead created and assigned to ${allocationResult.assignedProviderIds.length} providers.`,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[POST /api/leads] Error:", err);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}
