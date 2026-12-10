export type ActivityStatus = "active" | "stopped" | "meeting" | "break" | "offline";

export type IdleReasonCategory =
  | "meeting"
  | "client_call"
  | "break"
  | "technical"
  | "personal"
  | "other";

export type IdleReviewStatus = "pending" | "approved_as_work" | "kept_deducted";

export const DEFAULT_IDLE_THRESHOLD_MINUTES = 120;
export const DEFAULT_HEARTBEAT_INTERVAL_SECONDS = 30;

export function getIstDateKey(date: Date = new Date()): string {
  const dateStr = date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const [day, month, year] = dateStr.split("/");
  return `${year}-${month}-${day}`;
}

export function getIstTimeString(date: Date = new Date()): string {
  return date.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatShortDuration(seconds?: number): string {
  const total = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}

export interface SessionLike {
  loginAt?: Date | string;
  logoutAt?: Date | string | null;
  durationSeconds?: number;
}

export interface IdleLogLike {
  startedAt?: Date | string;
  endedAt?: Date | string | null;
  durationSeconds?: number;
  deductedSeconds?: number;
  reviewStatus?: string;
  isActiveIdle?: boolean;
}

export interface AttendanceTotalsTarget {
  sessions?: SessionLike[];
  idleLogs?: IdleLogLike[];
  grossWorkingSeconds?: number;
  idleSeconds?: number;
  activeSeconds?: number;
  totalWorkingSeconds?: number;
  totalWorkingHours?: number;
  workingHours?: number;
  productivity?: number;
}

export function computeGrossSessionSeconds(sessions: SessionLike[] = [], nowMs: number = Date.now()): number {
  let total = 0;
  for (const s of sessions) {
    if (s.logoutAt) {
      total += Math.max(0, s.durationSeconds || 0);
    } else if (s.loginAt) {
      total += Math.max(0, Math.floor((nowMs - new Date(s.loginAt).getTime()) / 1000));
    }
  }
  return total;
}

export function computeDeductedIdleSeconds(idleLogs: IdleLogLike[] = [], nowMs: number = Date.now()): number {
  let total = 0;
  for (const log of idleLogs) {
    if (log.reviewStatus === "approved_as_work") continue;
    if (log.isActiveIdle && !log.endedAt && log.startedAt) {
      total += Math.max(0, Math.floor((nowMs - new Date(log.startedAt).getTime()) / 1000));
    } else {
      total += Math.max(0, Number(log.deductedSeconds ?? log.durationSeconds ?? 0));
    }
  }
  return total;
}

export function recalculateAttendanceTotals(rec: AttendanceTotalsTarget, now: Date = new Date()) {
  const nowMs = now.getTime();
  const grossSeconds = computeGrossSessionSeconds(rec.sessions || [], nowMs);
  const deductedIdleSeconds = computeDeductedIdleSeconds(rec.idleLogs || [], nowMs);
  const netWorkingSeconds = Math.max(0, grossSeconds - deductedIdleSeconds);

  rec.grossWorkingSeconds = grossSeconds;
  rec.idleSeconds = deductedIdleSeconds;
  rec.activeSeconds = netWorkingSeconds;

  // Store closed-session net working seconds when no open session, or live net when computed
  const hasOpenSession = (rec.sessions || []).some((s: any) => !s.logoutAt);
  if (!hasOpenSession) {
    rec.totalWorkingSeconds = netWorkingSeconds;
    rec.totalWorkingHours = Number((netWorkingSeconds / 3600).toFixed(2));
    rec.workingHours = rec.totalWorkingHours;
  }

  rec.productivity =
    grossSeconds > 0 ? Math.min(100, Math.max(0, Math.round((netWorkingSeconds / grossSeconds) * 100))) : 100;

  return {
    grossSeconds,
    deductedIdleSeconds,
    netWorkingSeconds,
    productivity: rec.productivity,
  };
}
