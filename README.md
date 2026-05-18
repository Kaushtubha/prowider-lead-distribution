# Prowider — Lead Distribution System

A production-grade lead distribution platform built for the Prowider engineering internship assignment.

---

## Quick Start

```bash
# 1. Clone and install
git clone <your-repo>
cd prowider-lead-distribution
npm install

# 2. Configure environment
cp .env.example .env.local
# Edit .env.local and set your DATABASE_URL

# 3. Set up database
npm run db:migrate    # Run migrations
npm run db:seed       # Seed providers, services, allocation state

# 4. Run development server
npm run dev           # http://localhost:3000
```

---

## Routes

| Route | Description |
|---|---|
| `/` | Landing page |
| `/request-service` | Public customer lead submission form |
| `/dashboard` | Provider dashboard with realtime updates |
| `/test-tools` | Webhook simulation and concurrency testing |

---

## Architecture Overview

```
Client (Next.js 15 App Router)
  ├── /request-service   → POST /api/leads
  ├── /dashboard         → GET /api/providers + SSE /api/sse
  └── /test-tools        → POST /api/webhook, POST /api/leads/bulk

API Layer (Route Handlers)
  ├── POST /api/leads           → Create lead + trigger allocation
  ├── GET  /api/providers       → Dashboard data
  ├── POST /api/webhook         → Idempotent quota reset
  ├── POST /api/leads/bulk      → Concurrency test tool
  └── GET  /api/sse             → Server-Sent Events stream

Core Services
  ├── Allocation Engine         → lib/allocationEngine.ts
  ├── SSE Broadcast             → lib/sse.ts
  └── Prisma Client             → lib/prisma.ts

Database (PostgreSQL + Prisma)
  ├── Service
  ├── Provider
  ├── Lead                      → unique(phone, serviceId)
  ├── Assignment                → unique(leadId, providerId)
  ├── AllocationState           → round-robin persistence
  └── WebhookEvent              → idempotency store
```

---

## Allocation Engine (Core Logic)

### Business Rules

| Service | Mandatory | Optional Pool |
|---|---|---|
| Service 1 | Provider 1 | P2, P3, P4 (1 slot) |
| Service 2 | Provider 5 | P6, P7, P8 (2 slots) |
| Service 3 | P1 + P4 | P2,P3,P5,P6,P7,P8 (1 slot) |

### Algorithm

```
For every new lead:
1. Resolve mandatory providers (skip if at quota)
2. slots_needed = 3 - mandatory_count
3. For each slot: pick next provider from pool using round-robin index
4. Persist new round-robin index to database
5. Create all assignments atomically
6. Increment leadsReceived for each assigned provider
7. Broadcast SSE update to dashboard clients
```

### Fairness Persistence

The round-robin index is stored in the `AllocationState` table:

```sql
-- One row per service pool, updated atomically on each allocation
SELECT id, "lastIndex" FROM allocation_states
WHERE "serviceId" = $1 AND "poolKey" = 'optional_pool'
FOR UPDATE  -- pessimistic lock
```

This means:
- After 3 Service 1 leads: P2, P3, P4 each get exactly 1 (perfect fairness)
- If server restarts between leads 2 and 3: lead 3 still gets P3 (not P2 again)
- If P2 is at quota when it's P2's turn: skip to P3, continue from P3 next time

---

## Concurrency Handling

This is the most critical engineering decision in the system.

### Problem
Without concurrency control, two simultaneous lead submissions could:
- Both read `lastIndex = 5`
- Both assign Provider 6 to their respective leads
- Both write `lastIndex = 6`
- Result: Provider 6 gets 2 leads, Provider 7 gets 0 → unfair distribution

### Solution: Serializable Transactions + Row Locking

```typescript
await prisma.$transaction(
  async (tx) => {
    // 1. Lock the AllocationState row for this service
    const lockedState = await tx.$queryRaw`
      SELECT id, "lastIndex" FROM allocation_states
      WHERE "serviceId" = ${serviceId} AND "poolKey" = 'optional_pool'
      FOR UPDATE  // ← CRITICAL: other transactions wait here
    `;

    // 2. Full allocation logic runs with locked state
    // 3. Update index atomically
    // 4. Create assignments
    // 5. Update provider counts
  },
  {
    isolationLevel: "Serializable",  // Strongest PostgreSQL isolation
    maxWait: 10000,                  // Wait up to 10s for lock
    timeout: 15000,                  // Transaction timeout
  }
);
```

**What happens under concurrency:**
- Request A acquires the `FOR UPDATE` lock
- Request B tries to acquire the same lock → PostgreSQL queues it
- Request A completes and releases the lock
- Request B acquires the lock and sees the already-updated index
- Result: deterministic, fair, sequential allocation regardless of concurrency

---

## Webhook Idempotency

### Problem
Payment gateways retry webhooks on network failures. Without idempotency:
- First call: quota reset from 3 → 10 ✅
- Retry call: quota reset from 10 → 10 (harmless but could cause bugs)
- In a different scenario: quota reset could trigger other side effects twice

### Solution: Inbox Idempotency Pattern

```typescript
// The webhook event table acts as a deduplication log
// WebhookEvent.id = the external eventId (UUID from caller)

try {
  await tx.webhookEvent.create({
    data: { id: eventId, ... }  // will throw P2002 if duplicate
  });
  
  // Only runs if event creation succeeded (= first time seeing this eventId)
  await tx.provider.updateMany({ data: { leadsReceived: 0 } });
  
} catch (err) {
  if (err.code === "P2002") {
    // Already processed — return 200 OK (acknowledge but don't re-process)
    return { success: true, idempotent: true };
  }
}
```

**Guarantees:**
- First call with `eventId`: processes and returns `{ idempotent: false }`
- Any retry with same `eventId`: acknowledges and returns `{ idempotent: true }`
- No quota double-reset possible — the DB unique constraint is the guard

---

## Duplicate Lead Prevention

The unique constraint on `(phone, serviceId)` in the `leads` table is enforced at the PostgreSQL level:

```prisma
@@unique([phone, serviceId])
```

The API catches `P2002` errors from this constraint and returns a proper `409 Conflict` response. Frontend validation is a UX aid only — the database is the true source of truth.

---

## Realtime Updates

Dashboard uses Server-Sent Events (SSE):

1. Dashboard opens `EventSource("/api/sse")`
2. Server adds the SSE controller to a module-level `Set<controllers>`
3. After every successful lead allocation → `broadcastDashboardUpdate()` fires
4. All connected dashboards receive the event and re-fetch provider data

**Heartbeat**: SSE sends a comment line every 25 seconds to keep connections alive through load balancers and proxies.

**Multi-instance note**: The current SSE implementation uses an in-memory `Set`. For multi-instance production deployments (e.g. 3 Vercel serverless instances), replace with Redis pub/sub:
```typescript
// Replace module-level Set with:
await redis.publish("dashboard:update", JSON.stringify(payload));
// In SSE handler: await redis.subscribe("dashboard:update", ...)
```

---

## Database Schema

```prisma
Lead       @@unique([phone, serviceId])          // Duplicate prevention
Assignment @@unique([leadId, providerId])         // No double-assignment
AllocationState @@unique([serviceId, poolKey])    // Round-robin state
WebhookEvent    id: String @id                   // Idempotency key
```

---

## Deployment (Vercel + Supabase)

```bash
# 1. Create PostgreSQL DB on Supabase (free tier)
#    Get connection strings from Settings > Database

# 2. Set env vars in Vercel:
#    DATABASE_URL = pooled connection (port 6543)
#    DIRECT_URL   = direct connection (port 5432, for migrations)

# 3. Update prisma/schema.prisma for connection pooling:
datasource db {
  provider  = "postgresql"
  url       = env("DATABASE_URL")
  directUrl = env("DIRECT_URL")
}

# 4. Deploy
vercel deploy

# 5. Run migrations on production
npx prisma migrate deploy
npx prisma db seed
```

---

## Evaluation Criteria Checklist

| Criterion | Implementation |
|---|---|
| ✅ Correct provider allocation | `allocationEngine.ts` — mandatory + round-robin |
| ✅ Data consistency under concurrency | Serializable transactions + `SELECT FOR UPDATE` |
| ✅ Webhook safety & idempotency | `WebhookEvent` table with unique `eventId` |
| ✅ Real-time dashboard | SSE (`/api/sse`) broadcasts on every allocation |
| ✅ Database design quality | Proper indexes, unique constraints, relational integrity |
| ✅ Code clarity | Separated concerns: engine / API / SSE / types |
| ✅ Duplicate lead prevention | DB-level `@@unique([phone, serviceId])` |
| ✅ Monthly quota enforcement | `leadsReceived >= monthlyQuota` check in engine |
| ✅ Allocation state persistence | `AllocationState` table survives restarts |
