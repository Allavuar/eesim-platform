export type Role = 'ADMIN' | 'USER';
export type Status = 'ACTIVE' | 'BLOCKED' | 'PENDING';

export interface User {
  id: string;
  email: string;
  role: Role;
  status: Status;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface GridSummary {
  id: string;
  title: string;
  description: string | null;
  version: number;
  isPublic: boolean;
  shareSlug: string | null;
  createdAt: string;
  updatedAt: string;
  counts: { stations: number; substations: number; loads: number; lines: number };
}

export interface GridFull extends Omit<GridSummary, 'counts'> {
  schemaData: Record<string, unknown>;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface AdminUser extends User {
  gridCount: number;
  lockedUntil: string | null;
  emailVerified: boolean;
}

export interface AuditItem {
  id: string;
  userId: string | null;
  email: string | null;
  action: string;
  ip: string | null;
  userAgent: string | null;
  details: Record<string, unknown> | null;
  timestamp: string;
}
