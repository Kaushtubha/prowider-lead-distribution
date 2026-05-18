/**
 * ALLOCATION ENGINE
 * =================
 * This is the most critical part of the system.
 *
 * RULES:
 * - Service 1 → Provider 1 mandatory
 * - Service 2 → Provider 5 mandatory
 * - Service 3 → Providers 1 AND 4 mandatory
 * - Each lead must be assigned to EXACTLY 3 providers
 * - Remaining slots filled via FAIR ROUND-ROBIN from optional pool
 * - Allocation state persists in DB (survives restarts)
 * - Concurrency-safe via Prisma transactions + SELECT FOR UPDATE
 * - Monthly quota (10) respected — skip providers at quota
 *
 * CONCURRENCY STRATEGY:
 * We use a serializable transaction that:
 * 1. Locks the AllocationState row via raw SELECT ... FOR UPDATE
 * 2. Reads current index atomically
 * 3. Performs full assignment logic within transaction
 * 4. Commits atomically — concurrent requests queue up, never corrupt state
 */

import { prisma } from "./prisma";
import { broadcastDashboardUpdate } from "./sse";

// Service → mandatory provider IDs
const MANDATORY_MAP: Record<number, number[]> = {
  1: [1],
  2: [5],
  3: [1, 4],
};

// Service → optional pool provider IDs
const OPTIONAL_POOL_MAP: Record<number, number[]> = {
  1: [2, 3, 4],
  2: [6, 7, 8],
  3: [2, 3, 5, 6, 7, 8],
};

export interface AllocationResult {
  assignedProviderIds: number[];
  skippedMandatory: number[];
  quotaHits: number[];
}

/**
 * Allocate providers for a newly created lead.
 * Must be called OUTSIDE of the lead-creation transaction
 * because we do our own serializable transaction internally.
 *
 * @param leadId  - The newly created lead's ID
 * @param serviceId - The service type (1, 2, or 3)
 */
export async function allocateProviders(
  leadId: string,
  serviceId: number
): Promise<AllocationResult> {
  const skippedMandatory: number[] = [];
  const quotaHits: number[] = [];

  // We run the ENTIRE allocation in a single serializable transaction.
  // This guarantees that concurrent lead submissions queue up correctly
  // and never double-assign or corrupt round-robin state.
  const result = await prisma.$transaction(
    async (tx) => {
      // STEP 1: Lock the allocation state row for this service.
      // This is a pessimistic lock — concurrent transactions will WAIT
      // until the current one completes. This is the key to concurrency safety.
      const lockedState = await tx.$queryRaw<{ id: number; lastIndex: number }[]>`
        SELECT id, "lastIndex"
        FROM allocation_states
        WHERE "serviceId" = ${serviceId} AND "poolKey" = 'optional_pool'
        FOR UPDATE
      `;

      if (!lockedState.length) {
        throw new Error(`No allocation state for service ${serviceId}`);
      }

      const currentIndex = lockedState[0].lastIndex;
      const stateId = lockedState[0].id;

      // STEP 2: Fetch all provider quota data in one query
      const allProviderIds = [
        ...(MANDATORY_MAP[serviceId] || []),
        ...(OPTIONAL_POOL_MAP[serviceId] || []),
      ];

      const providers = await tx.provider.findMany({
        where: { id: { in: allProviderIds } },
        select: { id: true, leadsReceived: true, monthlyQuota: true },
      });

      const quotaMap = new Map(
        providers.map((p) => ({
          [p.id]: p.monthlyQuota - p.leadsReceived,
        })).flatMap(Object.entries).map(([k, v]) => [parseInt(k), v as number])
      );

      // STEP 3: Resolve mandatory providers (skip if at quota)
      const mandatoryIds = MANDATORY_MAP[serviceId] || [];
      const assignedIds: number[] = [];

      for (const pid of mandatoryIds) {
        const remaining = quotaMap.get(pid) ?? 0;
        if (remaining > 0) {
          assignedIds.push(pid);
        } else {
          skippedMandatory.push(pid);
          quotaHits.push(pid);
        }
      }

      // STEP 4: Fill remaining slots from optional pool via round-robin
      const slotsNeeded = 3 - assignedIds.length;
      const optionalPool = OPTIONAL_POOL_MAP[serviceId] || [];
      let nextIndex = currentIndex;

      for (let filled = 0; filled < slotsNeeded && optionalPool.length > 0; ) {
        // Round-robin: wrap around the pool
        const candidate = optionalPool[nextIndex % optionalPool.length];
        nextIndex++;

        // Skip if already assigned (mandatory overlap) or at quota
        if (assignedIds.includes(candidate)) continue;
        const remaining = quotaMap.get(candidate) ?? 0;
        if (remaining <= 0) {
          quotaHits.push(candidate);
          // If we've cycled through the whole pool and nobody has quota, stop
          if (nextIndex - currentIndex > optionalPool.length * 2) break;
          continue;
        }

        assignedIds.push(candidate);
        filled++;
      }

      // STEP 5: Persist the new round-robin index
      await tx.allocationState.update({
        where: { id: stateId },
        data: { lastIndex: nextIndex % optionalPool.length },
      });

      // STEP 6: Create all assignments atomically
      if (assignedIds.length > 0) {
        await tx.assignment.createMany({
          data: assignedIds.map((providerId) => ({
            leadId,
            providerId,
            serviceId,
          })),
          skipDuplicates: true, // Safety net — unique constraint handles true duplication
        });

        // STEP 7: Increment leadsReceived for each assigned provider
        await tx.provider.updateMany({
          where: { id: { in: assignedIds } },
          data: { leadsReceived: { increment: 1 } },
        });
      }

      return { assignedProviderIds: assignedIds };
    },
    {
      isolationLevel: "Serializable", // Strongest isolation — prevents phantom reads
      maxWait: 10000, // Wait up to 10s to acquire locks
      timeout: 15000, // Transaction timeout
    }
  );

  // STEP 8: Broadcast realtime update after transaction commits
  // This runs outside the transaction — broadcast failure never rolls back assignment
  try {
    await broadcastDashboardUpdate();
  } catch (e) {
    console.error("[SSE] Broadcast failed (non-fatal):", e);
  }

  return {
    assignedProviderIds: result.assignedProviderIds,
    skippedMandatory,
    quotaHits: [...new Set(quotaHits)],
  };
}
