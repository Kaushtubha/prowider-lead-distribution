import Link from "next/link";
import { ArrowRight, Zap, Shield, Activity, Database } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default function HomePage() {
  return (
    <div className="min-h-[calc(100vh-3.5rem)] flex flex-col items-center justify-center p-8">
      <div className="max-w-2xl w-full text-center">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-primary/10 text-primary text-sm font-medium mb-6">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-primary"></span>
          </span>
          Production-ready lead distribution system
        </div>

        <h1 className="text-4xl sm:text-5xl font-bold tracking-tight mb-4">
          Prowider
          <br />
          <span className="text-muted-foreground font-normal">
            Lead Distribution
          </span>
        </h1>

        <p className="text-muted-foreground text-lg mb-8 max-w-md mx-auto">
          Enterprise-grade lead allocation with fair round-robin distribution,
          concurrency safety, and realtime dashboards.
        </p>

        <div className="flex flex-wrap gap-3 justify-center mb-12">
          <Button asChild size="lg">
            <Link href="/request-service">
              Submit a Lead <ArrowRight className="w-4 h-4 ml-2" />
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg">
            <Link href="/dashboard">View Dashboard</Link>
          </Button>
          <Button asChild variant="ghost" size="lg">
            <Link href="/test-tools">Test Tools</Link>
          </Button>
        </div>

        {/* Feature cards */}
        <div className="grid sm:grid-cols-2 gap-3 text-left">
          {[
            {
              icon: <Zap className="w-4 h-4 text-amber-500" />,
              title: "Fair Round-Robin Allocation",
              desc: "Persistent round-robin state across service restarts. No random selection, guaranteed fairness.",
            },
            {
              icon: <Shield className="w-4 h-4 text-blue-500" />,
              title: "Idempotent Webhooks",
              desc: "UUID-based event deduplication. Repeated webhook calls are safe — no duplicate quota resets.",
            },
            {
              icon: <Database className="w-4 h-4 text-green-500" />,
              title: "DB-Level Consistency",
              desc: "Serializable transactions + row locking. 10 concurrent leads → always correct allocation.",
            },
            {
              icon: <Activity className="w-4 h-4 text-purple-500" />,
              title: "Realtime Dashboard",
              desc: "Server-Sent Events push updates to all connected dashboards within seconds of a new lead.",
            },
          ].map((f) => (
            <Card key={f.title}>
              <CardContent className="p-4 flex gap-3">
                <div className="mt-0.5 flex-shrink-0">{f.icon}</div>
                <div>
                  <div className="font-medium text-sm mb-1">{f.title}</div>
                  <div className="text-xs text-muted-foreground">{f.desc}</div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
