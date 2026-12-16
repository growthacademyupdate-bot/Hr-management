import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import connectDB from "@/lib/mongoose";
import { Attendance } from "@/models/Attendance";
import { Setting } from "@/models/Setting";
import { Notification } from "@/models/Notification";
import { Employee } from "@/models/Employee";
import { Activity } from "@/models/Activity";
import {
  DEFAULT_IDLE_THRESHOLD_MINUTES,
  applyAutoLogoutAtCutoff,
  getIstDateKey,
  getIstTimeString,
  recalculateAttendanceTotals,
  formatShortDuration,
} from "@/lib/attendance-activity";

export async function POST(req: NextRequest) {
  try {
    await connectDB();
    const body = await req.json().catch(() => ({}));
    const {
      employeeId,
      hasActivity = false,
      tabHidden = false,
      lastActivityAtMs,
      activityCounts,
      source = "web",
    } = body as {
      employeeId?: string;
      hasActivity?: boolean;
      tabHidden?: boolean;
      lastActivityAtMs?: number;
      activityCounts?: { moves?: number; clicks?: number; keys?: number };
      source?: "web" | "desktop";
    };

    if (!employeeId) {
      return handleApiError(new Error("employeeId is required"), 400);
    }

    const [thresholdSetting, enabledSetting] = await Promise.all([
      Setting.findOne({ key: "idle_threshold_minutes" }).lean() as Promise<{ value?: string } | null>,
      Setting.findOne({ key: "idle_monitoring_enabled" }).lean() as Promise<{ value?: string } | null>,
    ]);

    const monitoringEnabled = enabledSetting?.value !== "false";
    const thresholdMinutes = Math.max(
      1,
      Number(thresholdSetting?.value || DEFAULT_IDLE_THRESHOLD_MINUTES) || DEFAULT_IDLE_THRESHOLD_MINUTES,
    );
    const thresholdSeconds = thresholdMinutes * 60;

    const now = new Date();
    const nowMs = now.getTime();
    const today = getIstDateKey(now);
    const timeStr = getIstTimeString(now);

    let rec = await Attendance.findOne({ employeeId, date: today });

    if (!rec) {
      const initialStatus = timeStr > "09:45" ? "Late" : "Present";
      rec = new Attendance({
        id: `${employeeId}-${today}`,
        employeeId,
        date: today,
        firstLoginAt: now,
        lastActivityAt: now,
        lastHeartbeatAt: now,
        currentActivityStatus: "active",
        sessions: [{ loginAt: now }],
        idleLogs: [],
        status: initialStatus,
        productivity: 100,
        loginTime: timeStr,
      });
    }

    const hasOpenSession = (rec.sessions || []).some((s: any) => !s.logoutAt);
    if (!hasOpenSession && (!rec.sessions || rec.sessions.length === 0)) {
      rec.sessions.push({ loginAt: now });
      if (!rec.firstLoginAt) rec.firstLoginAt = now;
      if (!rec.loginTime) rec.loginTime = timeStr;
    }

    if (!hasOpenSession && rec.sessions && rec.sessions.length > 0 && rec.lastLogoutAt) {
      const totals = recalculateAttendanceTotals(rec, now);
      return apiSuccess({
        monitoringEnabled,
        thresholdMinutes,
        currentActivityStatus: "offline",
        idleSecondsCurrent: 0,
        autoLoggedOut: Boolean(rec.isForgotLogout),
        ...totals,
        pendingReasonLog: null,
      });
    }

    // Automatically log out at 6:30 PM (18:30 IST) if user forgot to log out
    if (applyAutoLogoutAtCutoff(rec, today, now)) {
      if (typeof rec.markModified === "function") rec.markModified("idleLogs");
      await rec.save();
      await Activity.create({
        id: `ACT${Date.now()}${Math.floor(Math.random() * 1000)}`,
        employeeId,
        actorId: employeeId,
        actorRole: "employee",
        type: "ATTENDANCE_LOGOUT",
        module: "ATTENDANCE",
        referenceId: rec.id,
        label: "Automatically logged out at 6:30 PM (Forgot Logout).",
        time: now.toISOString(),
      });
      const totals = recalculateAttendanceTotals(rec, rec.lastLogoutAt ? new Date(rec.lastLogoutAt) : now);
      return apiSuccess({
        attendanceId: rec.id,
        monitoringEnabled,
        thresholdMinutes,
        currentActivityStatus: "offline",
        idleSecondsCurrent: 0,
        autoLoggedOut: true,
        ...totals,
        pendingReasonLog: null,
      });
    }

    const movesDelta = Math.max(0, Number(activityCounts?.moves || 0));
    const clicksDelta = Math.max(0, Number(activityCounts?.clicks || 0));
    const keysDelta = Math.max(0, Number(activityCounts?.keys || 0));
    rec.activityStats = {
      mouseMoves: (rec.activityStats?.mouseMoves || 0) + movesDelta,
      clicks: (rec.activityStats?.clicks || 0) + clicksDelta,
      keyEvents: (rec.activityStats?.keyEvents || 0) + keysDelta,
    };

    const suspiciousJiggle = movesDelta > 80 && clicksDelta === 0 && keysDelta === 0;
    const prevLastActivityMs = rec.lastActivityAt
      ? new Date(rec.lastActivityAt).getTime()
      : rec.firstLoginAt
        ? new Date(rec.firstLoginAt).getTime()
        : nowMs;

    const effectiveClientLastMs =
      typeof lastActivityAtMs === "number" && lastActivityAtMs > 0 && lastActivityAtMs <= nowMs
        ? lastActivityAtMs
        : prevLastActivityMs;

    const referenceLastActivityMs = hasActivity
      ? prevLastActivityMs
      : Math.min(prevLastActivityMs, effectiveClientLastMs);

    const gapSeconds = Math.max(0, Math.floor((nowMs - referenceLastActivityMs) / 1000));

    if (!rec.idleLogs) rec.idleLogs = [];
    const openIdleLog = rec.idleLogs.find((l: any) => l.isActiveIdle && !l.endedAt);

    if (rec.currentActivityStatus === "meeting") {
      rec.lastHeartbeatAt = now;
      if (hasActivity || tabHidden) rec.lastActivityAt = now;
      const totals = recalculateAttendanceTotals(rec, now);
      await rec.save();
      return apiSuccess({
        monitoringEnabled,
        thresholdMinutes,
        currentActivityStatus: "meeting",
        activityModeNote: rec.activityModeNote || "",
        idleSecondsCurrent: 0,
        source,
        ...totals,
        pendingReasonLog: null,
      });
    }

    if (rec.currentActivityStatus === "break") {
      rec.lastHeartbeatAt = now;
      const totals = recalculateAttendanceTotals(rec, now);
      await rec.save();
      return apiSuccess({
        monitoringEnabled,
        thresholdMinutes,
        currentActivityStatus: "break",
        activityModeNote: rec.activityModeNote || "On Break",
        idleSecondsCurrent: openIdleLog
          ? Math.max(0, Math.floor((nowMs - new Date(openIdleLog.startedAt).getTime()) / 1000))
          : 0,
        source,
        ...totals,
        pendingReasonLog: null,
      });
    }

    const wasTabHidden = Boolean(rec.isTabHidden);

    if (monitoringEnabled) {
      if (tabHidden) {
        // Tab was switched — persist isTabHidden so throttled/discarded background tabs never count idle time
        rec.isTabHidden = true;
        if (!openIdleLog) {
          rec.lastActivityAt = now;
          rec.currentActivityStatus = "active";
        }
      } else if (wasTabHidden) {
        // Returning from a switched tab: do NOT calculate idle time for the period spent in another tab
        rec.isTabHidden = false;
        if (!openIdleLog) {
          rec.lastActivityAt = now;
          rec.currentActivityStatus = "active";
        }
      } else if (hasActivity) {
        rec.isTabHidden = false;
        if (openIdleLog) {
          const startedMs = new Date(openIdleLog.startedAt).getTime();
          const dur = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
          openIdleLog.endedAt = now;
          openIdleLog.durationSeconds = dur;
          openIdleLog.deductedSeconds = openIdleLog.reviewStatus === "approved_as_work" ? 0 : dur;
          openIdleLog.isActiveIdle = false;
          if (suspiciousJiggle) openIdleLog.suspiciousJiggle = true;
        } else if (gapSeconds >= thresholdSeconds) {
          const startedAt = new Date(referenceLastActivityMs);
          rec.idleLogs.push({
            id: `IDL${Date.now()}${Math.floor(Math.random() * 1000)}`,
            startedAt,
            endedAt: now,
            durationSeconds: gapSeconds,
            deductedSeconds: gapSeconds,
            reason: "",
            category: "other",
            submittedAt: null,
            reviewStatus: "pending",
            isActiveIdle: false,
            suspiciousJiggle,
          });
        }

        rec.lastActivityAt = now;
        rec.currentActivityStatus = "active";
      } else {
        rec.isTabHidden = false;
        // Count ONLY if mouse hasn't moved on the active tab for thresholdMinutes (default 120 min)
        if (gapSeconds >= thresholdSeconds) {
          rec.currentActivityStatus = "stopped";
          if (!openIdleLog) {
            const startedAt = new Date(referenceLastActivityMs);
            rec.idleLogs.push({
              id: `IDL${Date.now()}${Math.floor(Math.random() * 1000)}`,
              startedAt,
              endedAt: null,
              durationSeconds: gapSeconds,
              deductedSeconds: gapSeconds,
              reason: "",
              category: "other",
              submittedAt: null,
              reviewStatus: "pending",
              isActiveIdle: true,
              suspiciousJiggle,
            });

            const emp = (await Employee.findOne({ id: employeeId }, { name: 1 }).lean()) as {
              name?: string;
            } | null;
            const empName = emp?.name || employeeId;
            const stopTimeLabel = startedAt.toLocaleTimeString("en-IN", {
              timeZone: "Asia/Kolkata",
              hour: "2-digit",
              minute: "2-digit",
              hour12: true,
            });
            const recipients = ["u_admin", "u_hr"];
            await Notification.insertMany(
              recipients.map((rid) => ({
                id: `NOT${Date.now()}${Math.floor(Math.random() * 10000)}${rid}`,
                recipientId: rid,
                recipientRole: rid === "u_admin" ? "admin" : "hr",
                senderId: employeeId,
                senderRole: "employee",
                title: "Employee Activity Stopped",
                message: `${empName} has been inactive since ${stopTimeLabel} (${formatShortDuration(gapSeconds)}). Working hours paused.`,
                type: "IDLE_ALERT",
                module: "ATTENDANCE",
                referenceId: rec.id,
                actionUrl: "/attendance?tab=live-monitor",
              })),
            );
          } else {
            const startedMs = new Date(openIdleLog.startedAt).getTime();
            const dur = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
            openIdleLog.durationSeconds = dur;
            openIdleLog.deductedSeconds = openIdleLog.reviewStatus === "approved_as_work" ? 0 : dur;
          }
        } else {
          // Never show "idle" before 120 min threshold is exceeded
          rec.currentActivityStatus = "active";
        }
      }
    } else {
      if (hasActivity || tabHidden) rec.lastActivityAt = now;
      rec.currentActivityStatus = "active";
    }

    rec.lastHeartbeatAt = now;
    const totals = recalculateAttendanceTotals(rec, now);
    if (typeof rec.markModified === "function") rec.markModified("idleLogs");
    await rec.save();

    const pendingReasonLog =
      (rec.idleLogs || []).find(
        (l: any) =>
          !l.isActiveIdle &&
          !l.submittedAt &&
          l.durationSeconds >= thresholdSeconds &&
          l.reviewStatus !== "approved_as_work",
      ) || null;

    const currentIdleSeconds =
      !monitoringEnabled || hasActivity || tabHidden || wasTabHidden || gapSeconds < thresholdSeconds
        ? 0
        : openIdleLog
          ? Math.max(0, Math.floor((nowMs - new Date(openIdleLog.startedAt).getTime()) / 1000))
          : gapSeconds;

    return apiSuccess({
      attendanceId: rec.id,
      monitoringEnabled,
      thresholdMinutes,
      currentActivityStatus: rec.currentActivityStatus,
      idleSecondsCurrent: currentIdleSeconds,
      suspiciousJiggle,
      source,
      ...totals,
      pendingReasonLog: pendingReasonLog
        ? {
            id: pendingReasonLog.id,
            startedAt: pendingReasonLog.startedAt,
            endedAt: pendingReasonLog.endedAt,
            durationSeconds: pendingReasonLog.durationSeconds,
            deductedSeconds: pendingReasonLog.deductedSeconds,
          }
        : null,
    });
  } catch (error: unknown) {
    return handleApiError(error);
  }
}
