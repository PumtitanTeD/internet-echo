export type Role = 'member' | 'admin';
export type UserStatus = 'active' | 'suspended' | 'banned';
export type EditOperation = 'replace' | 'insert' | 'delete';
export type RevisionOperation = EditOperation | 'create' | 'revert' | 'admin_edit';
export type ReportStatus = 'open' | 'resolved' | 'dismissed';
export type SeasonStatus = 'active' | 'closed';

export interface PublicUser {
  id: number;
  username: string;
  role: Role;
  status: UserStatus;
  suspendedUntil: string | null;
  mustChangePassword: boolean;
  createdAt: string;
  lastEditAt: string | null;
  lastLoginAt: string | null;
}

export interface SeasonSummary {
  id: number;
  status: SeasonStatus;
  startingSentence: string;
  durationSeconds: number;
  startsAt: string;
  endsAt: string;
  closedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  version: number;
  wordCount: number;
  sentence: string;
}

export interface EchoState {
  seasonId: number;
  version: number;
  words: string[];
  updatedAt: string;
  updatedBy: string | null;
}

export interface Revision {
  id: number;
  seasonId: number;
  version: number;
  actor: string | null;
  operation: RevisionOperation;
  position: number | null;
  oldWord: string | null;
  newWord: string | null;
  oldWords: string[] | null;
  newWords: string[];
  note: string | null;
  createdAt: string;
}

export interface CooldownInfo {
  seconds: number;
  remaining: number;
  lastEditAt: string | null;
  active: boolean;
}

export interface Report {
  id: number;
  revisionId: number;
  version: number;
  reporter: string;
  reason: string;
  status: ReportStatus;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  resolutionNote: string | null;
  revisionSentence?: string;
  revisionActor?: string;
}

export interface AuditEntry {
  id: number;
  actor: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface AdminOverview {
  members: number;
  admins: number;
  suspended: number;
  banned: number;
  revisions: number;
  openReports: number;
  activeSeasonId: number | null;
  activeSeasonVersion: number | null;
}

export interface Settings {
  cooldownSeconds: number;
  blockedWords: string[];
}

export interface StateResponse {
  serverTime: string;
  season: SeasonSummary | null;
  echo: EchoState | null;
  cooldown: CooldownInfo | null;
  user: PublicUser | null;
}

export interface AuthResponse {
  user: PublicUser;
}

export interface HistoryResponse {
  season: SeasonSummary | null;
  revisions: Revision[];
  nextBeforeVersion: number | null;
}

export interface SeasonDetailResponse {
  season: SeasonSummary;
  echo: EchoState | null;
  revisionCount: number;
}

export interface SeasonsResponse {
  seasons: SeasonSummary[];
}

export interface EditResponse {
  echo: EchoState;
  revision: Revision;
  cooldown: CooldownInfo;
}

export interface ReportsResponse {
  reports: Report[];
}

export interface UsersResponse {
  users: PublicUser[];
}

export interface AdminOverviewResponse {
  overview: AdminOverview;
  settings: Settings;
}

export interface SettingsResponse {
  settings: Settings;
}

export interface AuditResponse {
  entries: AuditEntry[];
  nextBeforeId: number | null;
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details?: Record<string, any>;
  };
}

export interface LastChange {
  version: number;
  position: number | null;
  operation: RevisionOperation;
  actor: string | null;
}
