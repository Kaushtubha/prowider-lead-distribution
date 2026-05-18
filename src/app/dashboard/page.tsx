"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import {
  Users,
  TrendingUp,
  Activity,
  Clock,
  RefreshCw,
  Wifi,
  WifiOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { DashboardData } from "@/types";

type ConnectionStatus = "connecting" | "connected" | "disconnected";

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [connStatus, setConnStatus] = useState<ConnectionStatus>("connecting");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [updateCount, setUpdateCount] = useState(0);
  const esRef = useRef<EventSource | null>(null);

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch("/api/providers");
      const json = await res.json();
      if (json.success) {
        setData(json.data);
        setLastUpdated(new Date());
        setUpdateCount((c) => c + 1);
      }
    } catch {
      console.error("Failed to fetch dashboard data");
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial data load
  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // SSE connection for realtime updates
  useEffect(() => {
    const connectSSE = () => {
      setConnStatus("connecting");
      const es = new EventSource("/api/sse");
      esRef.current = es;

      es.onopen = () => {
        setConnStatus("connected");
      };

      es.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "dashboard_update" || msg.type === "connected") {
            fetchData();
          }
        } catch {
          // Ignore parse errors
        }
      };

      es.onerror = () => {
        setConnStatus("disconnected");
        es.close();
        // Reconnect after 3 seconds
        setTimeout(connectSSE, 3000);
      };
    };

    connectSSE();

    return () => {
      esRef.current?.close();
    };
  }, [fetchData]);

  if (loading) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-24 bg-secondary animate-pulse rounded-lg" />
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[...Array(8)].map((_, i) => (
            <div key={i} className="h-40 bg-secondary animate-pulse rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  const totalLeads = data?.totalLeads ?? 0;
  const providers = data?.providers ?? [];
  const recentLeads = data?.recentLeads ?? [];
  const providersAtQuota = providers.filter((p) => p.remainingQuota === 0).length;
  const avgLeads = providers.length
    ? (providers.reduce((s, p) => s + p.leadsReceived, 0) / providers.length).toFixed(1)
    : "0";

  return (
    <div className="container mx-auto px-4 py-6 max-w-7xl">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            Provider lead allocation overview
          </p>
        </div>
        <div className="flex items-center gap-3">
          {/* Connection indicator */}
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {connStatus === "connected" ? (
              <>
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
                </span>
                <Wifi className="w-3 h-3 text-green-500" />
                <span className="text-green-600 dark:text-green-400">Live</span>
              </>
            ) : connStatus === "connecting" ? (
              <>
                <RefreshCw className="w-3 h-3 animate-spin" />
                Connecting...
              </>
            ) : (
              <>
                <WifiOff className="w-3 h-3 text-destructive" />
                <span className="text-destructive">Offline</span>
              </>
            )}
          </div>

          {lastUpdated && (
            <span className="text-xs text-muted-foreground hidden sm:block">
              Updated{" "}
              {lastUpdated.toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })}
              {updateCount > 1 && (
                <span className="ml-1 text-green-500">({updateCount} updates)</span>
              )}
            </span>
          )}

          <Button variant="outline" size="sm" onClick={fetchData}>
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
            Refresh
          </Button>
        </div>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center">
                <TrendingUp className="w-4 h-4 text-blue-500" />
              </div>
              <div>
                <div className="text-2xl font-bold">{totalLeads}</div>
                <div className="text-xs text-muted-foreground">Total Leads</div>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-green-500/10 flex items-center justify-center">
                <Users className="w-4 h-4 text-green-500" />
              </div>
              <div>
                <div className="text-2xl font-bold">{providers.length}</div>
                <div className="text-xs text-muted-foreground">Providers</div>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center">
                <Activity className="w-4 h-4 text-amber-500" />
              </div>
              <div>
                <div className="text-2xl font-bold">{avgLeads}</div>
                <div className="text-xs text-muted-foreground">Avg Leads/Provider</div>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-red-500/10 flex items-center justify-center">
                <Clock className="w-4 h-4 text-red-500" />
              </div>
              <div>
                <div className="text-2xl font-bold">{providersAtQuota}</div>
                <div className="text-xs text-muted-foreground">At Quota</div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Provider Cards */}
      <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">
        Provider Status
      </h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {providers.map((provider) => {
          const pct = Math.round(
            (provider.leadsReceived / provider.monthlyQuota) * 100
          );
          const isAtQuota = provider.remainingQuota === 0;
          return (
            <Card
              key={provider.id}
              className={
                isAtQuota ? "border-red-500/30 bg-red-500/5" : ""
              }
            >
              <CardContent className="p-4">
                <div className="flex items-center justify-between mb-3">
                  <div className="font-semibold text-sm">{provider.name}</div>
                  <Badge
                    variant={isAtQuota ? "destructive" : "secondary"}
                    className="text-xs"
                  >
                    {isAtQuota ? "Full" : `${provider.remainingQuota} left`}
                  </Badge>
                </div>

                {/* Quota bar */}
                <div className="w-full h-1.5 bg-secondary rounded-full mb-3 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-700 ${
                      pct >= 100
                        ? "bg-red-500"
                        : pct >= 70
                        ? "bg-amber-500"
                        : "bg-green-500"
                    }`}
                    style={{ width: `${Math.min(pct, 100)}%` }}
                  />
                </div>

                <div className="flex justify-between text-xs text-muted-foreground mb-3">
                  <span>{provider.leadsReceived} received</span>
                  <span>{provider.monthlyQuota} quota</span>
                </div>

                {/* Recent assignments */}
                {provider.assignments.length > 0 ? (
                  <div className="space-y-1 max-h-20 overflow-y-auto">
                    {provider.assignments.slice(0, 3).map((a) => (
                      <div
                        key={a.id}
                        className="text-xs text-muted-foreground flex items-center justify-between"
                      >
                        <span className="truncate flex-1">{a.lead.name}</span>
                        <span className="ml-2 text-xs bg-secondary rounded px-1 flex-shrink-0">
                          {a.lead.service.name.replace("Service ", "S")}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground italic">
                    No leads yet
                  </p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Recent Leads Table */}
      {recentLeads.length > 0 && (
        <>
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">
            Recent Leads
          </h2>
          <Card>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead>City</TableHead>
                    <TableHead>Service</TableHead>
                    <TableHead>Assigned Providers</TableHead>
                    <TableHead>Time</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recentLeads.map((lead) => (
                    <TableRow key={lead.id}>
                      <TableCell className="font-medium text-sm">
                        {lead.name}
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm font-mono">
                        {lead.phone}
                      </TableCell>
                      <TableCell className="text-sm">{lead.city}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-xs">
                          {lead.serviceName}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {lead.assignedProviders.map((p) => (
                            <span
                              key={p}
                              className="px-1.5 py-0.5 bg-primary/10 text-primary rounded text-xs"
                            >
                              {p}
                            </span>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground text-xs">
                        {new Date(lead.createdAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        </>
      )}

      {recentLeads.length === 0 && (
        <div className="text-center py-16 text-muted-foreground">
          <Activity className="w-8 h-8 mx-auto mb-3 opacity-50" />
          <p className="text-sm">No leads yet. Submit one from the form to see realtime updates here.</p>
        </div>
      )}
    </div>
  );
}
