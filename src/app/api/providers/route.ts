import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    const [providers, totalLeads, recentLeads] = await Promise.all([
      prisma.provider.findMany({
        orderBy: { id: "asc" },
        include: {
          assignments: {
            orderBy: { assignedAt: "desc" },
            take: 20,
            include: {
              lead: {
                include: { service: true },
              },
            },
          },
        },
      }),
      prisma.lead.count(),
      prisma.lead.findMany({
        orderBy: { createdAt: "desc" },
        take: 10,
        include: {
          service: true,
          assignments: {
            include: { provider: true },
          },
        },
      }),
    ]);

    const formattedProviders = providers.map((p) => ({
      id: p.id,
      name: p.name,
      monthlyQuota: p.monthlyQuota,
      leadsReceived: p.leadsReceived,
      remainingQuota: Math.max(0, p.monthlyQuota - p.leadsReceived),
      assignments: p.assignments.map((a) => ({
        id: a.id,
        assignedAt: a.assignedAt.toISOString(),
        lead: {
          id: a.lead.id,
          name: a.lead.name,
          phone: a.lead.phone,
          city: a.lead.city,
          description: a.lead.description,
          createdAt: a.lead.createdAt.toISOString(),
          service: {
            id: a.lead.service.id,
            name: a.lead.service.name,
          },
        },
      })),
    }));

    const formattedRecentLeads = recentLeads.map((l) => ({
      id: l.id,
      name: l.name,
      phone: l.phone,
      city: l.city,
      serviceName: l.service.name,
      createdAt: l.createdAt.toISOString(),
      assignedProviders: l.assignments.map((a) => a.provider.name),
    }));

    return NextResponse.json({
      success: true,
      data: {
        providers: formattedProviders,
        totalLeads,
        recentLeads: formattedRecentLeads,
      },
    });
  } catch (err) {
    console.error("[GET /api/providers] Error:", err);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}
