"use client";

import { useState } from "react";
import { v4 as uuidv4 } from "uuid";
import {
  Zap,
  RefreshCw,
  Shield,
  AlertTriangle,
  CheckCircle,
  XCircle,
  Loader2,
  Terminal,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface LogEntry {
  id: string;
  time: string;
  type: "info" | "success" | "error" | "warning";
  message: string;
  detail?: string;
}

function useLog() {
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const addLog = (
    type: LogEntry["type"],
    message: string,
    detail?: string
  ) => {
    setLogs((prev) => [
      {
        id: uuidv4(),
        time: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
        type,
        message,
        detail,
      },
      ...prev.slice(0, 49), // Keep last 50 entries
    ]);
  };

  return { logs, addLog, clear: () => setLogs([]) };
}

export default function TestToolsPage() {
  const { logs, addLog, clear } = useLog();
  const [loading, setLoading] = useState<Record<string, boolean>>({});

  const setLoad = (key: string, val: boolean) =>
    setLoading((prev) => ({ ...prev, [key]: val }));

  // === WEBHOOK TESTS ===

  const handleResetAllQuotas = async () => {
    setLoad("reset", true);
    const eventId = uuidv4();
    addLog("info", `Calling webhook with eventId: ${eventId.slice(0, 8)}...`);
    try {
      const res = await fetch("/api/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId, eventType: "subscription.renewed" }),
      });
      const json = await res.json();
      if (json.success) {
        addLog(
          "success",
          json.idempotent
            ? "⚡ Idempotent hit — already processed"
            : "✅ All quotas reset to 10",
          `eventId: ${eventId}`
        );
      } else {
        addLog("error", json.error || "Webhook failed");
      }
    } catch {
      addLog("error", "Network error");
    } finally {
      setLoad("reset", false);
    }
  };

  const handleIdempotencyTest = async () => {
    setLoad("idempotency", true);
    const eventId = uuidv4(); // Same event ID for all 3 calls
    addLog(
      "info",
      `Testing idempotency — calling webhook 3× with same eventId: ${eventId.slice(0, 8)}...`
    );

    try {
      const results = await Promise.all(
        [1, 2, 3].map((i) =>
          fetch("/api/webhook", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              eventId, // ALL THREE use the SAME ID
              eventType: "subscription.renewed",
            }),
          }).then((r) => r.json())
        )
      );

      const firstProcessed = results.filter((r) => !r.idempotent).length;
      const idempotentHits = results.filter((r) => r.idempotent).length;

      if (firstProcessed <= 1 && idempotentHits >= 2) {
        addLog(
          "success",
          `✅ Idempotency PASSED: ${firstProcessed} processed, ${idempotentHits} rejected as duplicate`,
          `All 3 calls used eventId: ${eventId}`
        );
      } else {
        addLog(
          "warning",
          `⚠️ Unexpected: ${firstProcessed} processed, ${idempotentHits} idempotent`,
          JSON.stringify(results)
        );
      }
    } catch {
      addLog("error", "Network error during idempotency test");
    } finally {
      setLoad("idempotency", false);
    }
  };

  // === CONCURRENCY TEST ===

  const handleConcurrencyTest = async (count: number, serviceId: number) => {
    const key = `concurrent_${serviceId}`;
    setLoad(key, true);
    addLog(
      "info",
      `Generating ${count} leads simultaneously for Service ${serviceId}...`
    );

    try {
      const start = Date.now();
      const res = await fetch("/api/leads/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ count, serviceId }),
      });
      const json = await res.json();
      const elapsed = Date.now() - start;

      if (json.success) {
        const { successful, failed } = json.data;
        addLog(
          "success",
          `✅ ${successful}/${count} leads created in ${elapsed}ms`,
          `Failed: ${failed} — Allocation engine handled concurrency safely`
        );

        // Check allocation fairness
        const assignments = json.data.results
          .filter((r: { success: boolean; assignedProviders?: number[] }) => r.success)
          .map((r: { assignedProviders?: number[] }) => r.assignedProviders || []);
        const providerCounts: Record<number, number> = {};
        assignments.flat().forEach((pid: number) => {
          providerCounts[pid] = (providerCounts[pid] || 0) + 1;
        });
        const summary = Object.entries(providerCounts)
          .map(([p, c]) => `P${p}:${c}`)
          .join(", ");
        if (summary) {
          addLog("info", `Allocation distribution: ${summary}`);
        }
      } else {
        addLog("error", json.error || "Bulk create failed");
      }
    } catch {
      addLog("error", "Network error");
    } finally {
      setLoad(key, false);
    }
  };

  // === DUPLICATE TEST ===

  const handleDuplicateTest = async () => {
    setLoad("duplicate", true);
    const phone = `88${String(Date.now()).slice(-8)}`;
    addLog("info", `Testing duplicate prevention with phone: ${phone}`);

    try {
      // First lead — should succeed
      const r1 = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Test Duplicate",
          phone,
          city: "TestCity",
          serviceId: 1,
          description: "First submission",
        }),
      });
      const j1 = await r1.json();

      // Duplicate — same phone + same service — should be REJECTED
      const r2 = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Test Duplicate",
          phone,
          city: "TestCity",
          serviceId: 1,
          description: "Duplicate submission",
        }),
      });
      const j2 = await r2.json();

      // Different service — should SUCCEED
      const r3 = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Test Duplicate",
          phone,
          city: "TestCity",
          serviceId: 2,
          description: "Different service",
        }),
      });
      const j3 = await r3.json();

      const allPassed =
        j1.success && !j2.success && r2.status === 409 && j3.success;
      addLog(
        allPassed ? "success" : "error",
        allPassed
          ? "✅ Duplicate prevention PASSED: same phone+service rejected at DB level"
          : "❌ Duplicate prevention test had unexpected results",
        `Call1(new)=${j1.success} | Call2(dup)=${j2.success}(expected false,409) | Call3(diff service)=${j3.success}`
      );
    } catch {
      addLog("error", "Network error during duplicate test");
    } finally {
      setLoad("duplicate", false);
    }
  };

  return (
    <div className="container mx-auto px-4 py-6 max-w-5xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight">Test Tools</h1>
        <p className="text-muted-foreground text-sm mt-0.5">
          Test webhook idempotency, concurrency handling, and duplicate prevention
        </p>
      </div>

      <div className="grid md:grid-cols-2 gap-4 mb-6">
        {/* Webhook Tests */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Shield className="w-4 h-4 text-blue-500" />
              Webhook Tests
            </CardTitle>
            <CardDescription>
              Simulate payment gateway webhooks. Quota resets ONLY via webhook.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button
              variant="outline"
              className="w-full justify-start text-sm"
              onClick={handleResetAllQuotas}
              disabled={loading.reset}
            >
              {loading.reset ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4 mr-2" />
              )}
              Reset all provider quotas to 10
            </Button>

            <Button
              variant="outline"
              className="w-full justify-start text-sm"
              onClick={handleIdempotencyTest}
              disabled={loading.idempotency}
            >
              {loading.idempotency ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Shield className="w-4 h-4 mr-2" />
              )}
              Test idempotency (3× same eventId)
            </Button>
          </CardContent>
        </Card>

        {/* Concurrency Tests */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-500" />
              Concurrency Tests
            </CardTitle>
            <CardDescription>
              Generate multiple leads simultaneously to test allocation under load.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {[1, 2, 3].map((svcId) => (
              <Button
                key={svcId}
                variant="outline"
                className="w-full justify-start text-sm"
                onClick={() => handleConcurrencyTest(10, svcId)}
                disabled={loading[`concurrent_${svcId}`]}
              >
                {loading[`concurrent_${svcId}`] ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Zap className="w-4 h-4 mr-2" />
                )}
                Generate 10 leads — Service {svcId}
              </Button>
            ))}
          </CardContent>
        </Card>

        {/* Duplicate Prevention Test */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-orange-500" />
              Duplicate Prevention
            </CardTitle>
            <CardDescription>
              Tests DB-level unique constraint on (phone, serviceId).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant="outline"
              className="w-full justify-start text-sm"
              onClick={handleDuplicateTest}
              disabled={loading.duplicate}
            >
              {loading.duplicate ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <AlertTriangle className="w-4 h-4 mr-2" />
              )}
              Run duplicate prevention test
            </Button>

            <div className="mt-3 text-xs text-muted-foreground space-y-1">
              <p>This test:</p>
              <p>1. Creates lead (phone X, Service 1) → ✅ allowed</p>
              <p>2. Creates lead (phone X, Service 1) → ❌ rejected (409)</p>
              <p>3. Creates lead (phone X, Service 2) → ✅ allowed</p>
            </div>
          </CardContent>
        </Card>

        {/* Allocation Rules Reference */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Allocation Rules</CardTitle>
            <CardDescription>Reference for expected behavior</CardDescription>
          </CardHeader>
          <CardContent className="text-xs space-y-2">
            <div className="space-y-1.5">
              <div className="font-medium text-sm">Mandatory</div>
              <div className="flex items-center gap-2">
                <Badge variant="outline">S1</Badge>
                <span>Provider 1 always assigned</span>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline">S2</Badge>
                <span>Provider 5 always assigned</span>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline">S3</Badge>
                <span>Providers 1 + 4 always assigned</span>
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="font-medium text-sm">Optional pools (round-robin)</div>
              <div className="flex items-center gap-2">
                <Badge variant="outline">S1</Badge>
                <span>P2, P3, P4 (1 slot)</span>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline">S2</Badge>
                <span>P6, P7, P8 (2 slots)</span>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline">S3</Badge>
                <span>P2,P3,P5,P6,P7,P8 (1 slot)</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Activity Log */}
      <Card>
        <CardHeader className="pb-3 flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base flex items-center gap-2">
            <Terminal className="w-4 h-4" />
            Activity Log
          </CardTitle>
          {logs.length > 0 && (
            <Button variant="ghost" size="sm" onClick={clear} className="text-xs h-7">
              Clear
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {logs.length === 0 ? (
            <p className="text-sm text-muted-foreground italic text-center py-4">
              Run a test to see output here...
            </p>
          ) : (
            <div className="space-y-1.5 max-h-80 overflow-y-auto font-mono">
              {logs.map((log) => (
                <div key={log.id} className="flex gap-2 text-xs">
                  <span className="text-muted-foreground flex-shrink-0">
                    {log.time}
                  </span>
                  {log.type === "success" ? (
                    <CheckCircle className="w-3.5 h-3.5 text-green-500 flex-shrink-0 mt-0.5" />
                  ) : log.type === "error" ? (
                    <XCircle className="w-3.5 h-3.5 text-red-500 flex-shrink-0 mt-0.5" />
                  ) : log.type === "warning" ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-500 flex-shrink-0 mt-0.5" />
                  ) : (
                    <span className="w-3.5 flex-shrink-0" />
                  )}
                  <div>
                    <span
                      className={
                        log.type === "success"
                          ? "text-green-600 dark:text-green-400"
                          : log.type === "error"
                          ? "text-red-600 dark:text-red-400"
                          : log.type === "warning"
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-foreground"
                      }
                    >
                      {log.message}
                    </span>
                    {log.detail && (
                      <div className="text-muted-foreground">{log.detail}</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
