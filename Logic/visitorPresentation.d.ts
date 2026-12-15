type LeadSummary = { createdAt: string; leadImportance: string };
type Searchable = { name: string; company: string; email: string; whatsapp: string; designation: string; secondaryEmail?: string; secondaryPhone?: string; companyWebsite?: string; personalWebsite?: string };
export function dashboardCounts(records: LeadSummary[], now?: Date): { today: number; importantToday: number; total: number };
export function filterVisitors<T extends Searchable>(records: T[], query: string): T[];
export type VisitorFilters = { query?: string; exhibition?: string; priority?: string; category?: string; client?: string; today?: boolean; period?: 'week' | 'all' };
export function applyVisitorFilters<T extends Searchable & LeadSummary & { exhibitionId?: string; visitorCategory?: string; clientType?: string }>(records: T[], filters: VisitorFilters, now?: Date): T[];
