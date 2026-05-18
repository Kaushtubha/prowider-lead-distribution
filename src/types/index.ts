export interface LeadFormData {
  name: string;
  phone: string;
  city: string;
  serviceId: number;
  description?: string;
}

export interface ProviderWithStats {
  id: number;
  name: string;
  monthlyQuota: number;
  leadsReceived: number;
  remainingQuota: number;
  assignments: AssignmentWithLead[];
}

export interface AssignmentWithLead {
  id: string;
  assignedAt: string;
  lead: {
    id: string;
    name: string;
    phone: string;
    city: string;
    description: string | null;
    createdAt: string;
    service: {
      id: number;
      name: string;
    };
  };
}

export interface DashboardData {
  providers: ProviderWithStats[];
  totalLeads: number;
  recentLeads: RecentLead[];
}

export interface RecentLead {
  id: string;
  name: string;
  phone: string;
  city: string;
  serviceName: string;
  createdAt: string;
  assignedProviders: string[];
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}
