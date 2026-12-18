export interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  role: 'member' | 'admin';
  status: 'active' | 'suspended' | 'banned';
  suspended_until: string | null;
  last_edit_at: string | null;
  last_login_at: string | null;
  must_change_password: number;
  created_at: string;
}

export interface PublicUser {
  id: number;
  username: string;
  role: 'member' | 'admin';
  status: 'active' | 'suspended' | 'banned';
  suspendedUntil: string | null;
  mustChangePassword: boolean;
  createdAt: string;
  lastEditAt: string | null;
  lastLoginAt: string | null;
}

export interface SeasonRow {
  id: number;
  status: 'active' | 'closed';
  starting_sentence: string;
  duration_seconds: number;
  starts_at: string;
  ends_at: string;
  closed_at: string | null;
  created_by: number | null;
  created_at: string;
  created_by_username?: string | null;
  version?: number | null;
  words?: string | null;
}

export interface EchoRow {
  season_id: number;
  version: number;
  words: string;
  updated_at: string;
  updated_by: number | null;
  updated_by_username?: string | null;
}

export interface RevisionRow {
  id: number;
  season_id: number;
  version: number;
  actor_id: number | null;
  actor_username: string;
  operation: 'create' | 'replace' | 'insert' | 'delete' | 'revert' | 'admin_edit';
  position: number | null;
  old_word: string | null;
  new_word: string | null;
  old_words: string | null;
  new_words: string;
  note: string | null;
  created_at: string;
}

export interface ReportRow {
  id: number;
  revision_id: number;
  reporter_id: number;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  created_at: string;
  resolved_at: string | null;
  resolved_by: number | null;
  resolution_note: string | null;
  reporter_username?: string;
  resolver_username?: string | null;
  revision_version?: number;
  season_id?: number;
}

export interface AuditRow {
  id: number;
  actor_id: number | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  details: string;
  created_at: string;
  actor_username?: string | null;
}

export interface EchoDto {
  seasonId: number;
  version: number;
  words: string[];
  updatedAt: string;
  updatedBy: string | null;
}

export interface SeasonSummary {
  id: number;
  status: 'active' | 'closed';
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

export interface RevisionDto {
  id: number;
  seasonId: number;
  version: number;
  actor: string | null;
  operation: RevisionRow['operation'];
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

export interface ReportDto {
  id: number;
  revisionId: number;
  version: number;
  reporter: string;
  reason: string;
  status: ReportRow['status'];
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  resolutionNote: string | null;
  revisionSentence?: string;
  revisionActor?: string;
}
