import { NextResponse } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import connectDB from "@/lib/mongoose";
import { Attendance } from "@/models/Attendance";
import { Employee } from "@/models/Employee";
import { Setting } from "@/models/Setting";
import {
  DEFAULT_IDLE_THRESHOLD_MINUTES,
  applyAutoLogoutAtCutoff,
  getIstDateKey,
  recalculateAttendanceTotals,
} from "@/lib/attendance-activity";

export async function GET() {
  try {
    await connectDB();
    const now = new Date();
    const nowMs = now.getTime();
    const today = getIstDateKey(now);

    const [thresholdSetting, enabledSetting, employees, todayRecords, allRecentRecords] =
      await Promise.all([
        Setting.findOne({ key: "idle_threshold_minutes" }).lean() as Promise<{ value?: string } | null>,
        Setting.findOne({ key: "idle_monitoring_enabled" }).lean() as Promise<{ value?: string } | null>,
        Employee.find(
          { status: "Active" },
          { id: 1, name: 1, department: 1, designation: 1, avatar: 1 },
        ).lean(),
        Attendance.find({ date: today }),
        Attendance.find({ "idleLogs.0": { $exists: true } }).sort({ date: -1 }).limit(100).lean(),
      ]);

    const monitoringEnabled = enabledSetting?.value !== "false";
    const thresholdMinutes = Math.max(
      1,
      Number(thresholdSetting?.value || DEFAULT_IDLE_THRESHOLD_MINUTES) || DEFAULT_IDLE_THRESHOLD_MINUTES,
    );
    const thresholdSeconds = thresholdMinutes * 60;

    const employeeMap = new Map<string, any>();
    for (const emp of employees as any[]) {
      employeeMap.set(emp.id, emp);
    }

    const liveRows: any[] = [];

    for (const rec of todayRecords) {
      if (applyAutoLogoutAtCutoff(rec, today, now)) {
        if (typeof rec.markModified === "function") rec.markModified("idleLogs");
        await rec.save();
      }

      const hasOpenSession = (rec.sessions || []).some((s: any) => !s.logoutAt);
      const refActivityMs = rec.lastActivityAt
        ? new Date(rec.lastActivityAt).getTime()
        : rec.firstLoginAt
          ? new Date(rec.firstLoginAt).getTime()
          : nowMs;
      const idleSec =
        hasOpenSession && !rec.isTabHidden
          ? Math.max(0, Math.floor((nowMs - refActivityMs) / 1000))
          : 0;

      if (
        monitoringEnabled &&
        hasOpenSession &&
        !rec.isTabHidden &&
        rec.currentActivityStatus !== "meeting" &&
        rec.currentActivityStatus !== "break"
      ) {
        if (idleSec >= thresholdSeconds) {
          rec.currentActivityStatus = "stopped";
          const openIdle = (rec.idleLogs || []).find((l: any) => l.isActiveIdle && !l.endedAt);
          if (!openIdle) {
            rec.idleLogs.push({
              id: `IDL${Date.now()}${Math.floor(Math.random() * 1000)}`,
              startedAt: new Date(refActivityMs),
              endedAt: null,
              durationSeconds: idleSec,
              deductedSeconds: idleSec,
              reason: "",
              category: "other",
              submittedAt: null,
              reviewStatus: "pending",
              isActiveIdle: true,
            });
          } else {
            const dur = Math.max(0, Math.floor((nowMs - new Date(openIdle.startedAt).getTime()) / 1000));
            openIdle.durationSeconds = dur;
            openIdle.deductedSeconds = openIdle.reviewStatus === "approved_as_work" ? 0 : dur;
          }
          if (typeof rec.markModified === "function") rec.markModified("idleLogs");
          await rec.save();
        } else if (rec.currentActivityStatus === "idle") {
          rec.currentActivityStatus = "active";
          await rec.save();
        }
      }

      const totals = recalculateAttendanceTotals(rec, now);
      const emp = employeeMap.get(rec.employeeId);
      const heartbeatAgeSec = rec.lastHeartbeatAt
        ? Math.max(0, Math.floor((nowMs - new Date(rec.lastHeartbeatAt).getTime()) / 1000))
        : null;

      const effectiveStatus = !hasOpenSession
        ? "offline"
        : rec.currentActivityStatus === "idle"
          ? "active"
          : rec.currentActivityStatus || "active";

      liveRows.push({
        attendanceId: rec.id,
        employeeId: rec.employeeId,
        employeeName: emp?.name || rec.employeeId,
        department: emp?.department || "",
        designation: emp?.designation || "",
        avatar: emp?.avatar || "",
        firstLoginAt: rec.firstLoginAt,
        lastActivityAt: rec.lastActivityAt,
        lastHeartbeatAt: rec.lastHeartbeatAt,
        heartbeatAgeSec,
        currentActivityStatus: effectiveStatus,
        activityModeNote: rec.activityModeNote || "",
        currentIdleSeconds:
          effectiveStatus === "stopped" || effectiveStatus === "break" ? idleSec : 0,
        activityStats: rec.activityStats || { mouseMoves: 0, clicks: 0, keyEvents: 0 },
        hasSuspiciousJiggle: (rec.idleLogs || []).some((l: any) => l.suspiciousJiggle),
        ...totals,
      });
    }

    const idleReviewItems: any[] = [];
    for (const rec of allRecentRecords as any[]) {
      const emp = employeeMap.get(rec.employeeId);
      const recTotals = recalculateAttendanceTotals({ ...rec }, now);
      for (const log of rec.idleLogs || []) {
        if (log.durationSeconds < thresholdSeconds && log.category !== "break" && !log.submittedAt) {
          continue;
        }
        idleReviewItems.push({
          attendanceId: rec.id,
          date: rec.date,
          employeeId: rec.employeeId,
          employeeName: emp?.name || rec.employeeId,
          department: emp?.department || "",
          avatar: emp?.avatar || "",
          netWorkingSeconds: recTotals.netWorkingSeconds,
          grossWorkingSeconds: recTotals.grossSeconds,
          ...log,
        });
      }
    }

    idleReviewItems.sort(
      (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
    );

    return apiSuccess({
      today,
      monitoringEnabled,
      thresholdMinutes,
      liveRows,
      idleReviewItems,
    });
  } catch (error: unknown) {
    return handleApiError(error);
  }
}
