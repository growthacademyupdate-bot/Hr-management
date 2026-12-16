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
export const AUTO_LOGOUT_TIME_IST = "18:30"; // 6:30 PM IST

export function getAutoLogoutCutoff(dateKey: string): Date {
  return new Date(`${dateKey}T18:30:00+05:30`);
}

export function isPastAutoLogoutCutoff(dateKey: string, now: Date = new Date()): boolean {
  const cutoff = getAutoLogoutCutoff(dateKey);
  return now.getTime() >= cutoff.getTime();
}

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
  forgotLogout?: boolean;
  autoClosed?: boolean;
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
  date?: string;
  sessions?: SessionLike[];
  idleLogs?: IdleLogLike[];
  grossWorkingSeconds?: number;
  idleSeconds?: number;
  activeSeconds?: number;
  totalWorkingSeconds?: number;
  totalWorkingHours?: number;
  workingHours?: number;
  productivity?: number;
  lastHeartbeatAt?: Date | string | null;
  lastLogoutAt?: Date | string | null;
  logoutTime?: string;
  isForgotLogout?: boolean;
  isTabHidden?: boolean;
  currentActivityStatus?: string;
  status?: string;
}

export function applyAutoLogoutAtCutoff(
  rec: AttendanceTotalsTarget,
  dateKey: string,
  now: Date = new Date(),
  options: { forcePastDate?: boolean } = {},
): boolean {
  const cutoffDate = getAutoLogoutCutoff(dateKey);
  const cutoffMs = cutoffDate.getTime();
  const isPastDay = Boolean(options.forcePastDate) || getIstDateKey(now) > dateKey;

  if (!isPastDay && now.getTime() < cutoffMs) {
    return false;
  }

  let modified = false;
  for (const session of rec.sessions || []) {
    if (!session.logoutAt && session.loginAt) {
      const loginDate = new Date(session.loginAt);
      const loginMs = loginDate.getTime();

      // For today after 6:30 PM, only auto-close sessions that started BEFORE 6:30 PM
      if (!isPastDay && loginMs >= cutoffMs) {
        continue;
      }

      const autoLogout =
        loginMs >= cutoffMs ? new Date(loginMs + 4 * 3600 * 1000) : cutoffDate;

      session.logoutAt = autoLogout;
      session.durationSeconds = Math.max(0, Math.floor((autoLogout.getTime() - loginMs) / 1000));
      session.forgotLogout = true;
      session.autoClosed = true;
      modified = true;
    }
  }

  if (!modified) {
    return false;
  }

  for (const idle of rec.idleLogs || []) {
    if (idle.isActiveIdle && !idle.endedAt && idle.startedAt) {
      const startMs = new Date(idle.startedAt).getTime();
      const heartbeatMs = rec.lastHeartbeatAt ? new Date(rec.lastHeartbeatAt).getTime() : cutoffMs;
      const clampedEndMs = Math.min(cutoffMs, Math.max(startMs, heartbeatMs));
      const safeEnd = new Date(clampedEndMs > startMs ? clampedEndMs : cutoffMs);
      const dur = Math.max(0, Math.floor((safeEnd.getTime() - startMs) / 1000));
      idle.endedAt = safeEnd;
      idle.durationSeconds = dur;
      idle.deductedSeconds = idle.reviewStatus === "approved_as_work" ? 0 : dur;
      idle.isActiveIdle = false;
    }
  }

  const lastSession = (rec.sessions || [])[Math.max(0, (rec.sessions || []).length - 1)];
  const logoutDate = lastSession?.logoutAt ? new Date(lastSession.logoutAt) : cutoffDate;

  recalculateAttendanceTotals(rec, logoutDate);
  rec.currentActivityStatus = "offline";
  rec.isTabHidden = false;
  rec.lastLogoutAt = logoutDate;
  rec.logoutTime = "Forgot Logout";
  rec.isForgotLogout = true;
  rec.status =
    rec.status === "Late" || rec.status === "Late (Forgot Logout)"
      ? "Late (Forgot Logout)"
      : "Forgot Logout";

  return true;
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
