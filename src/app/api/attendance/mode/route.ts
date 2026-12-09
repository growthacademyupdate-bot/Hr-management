import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import connectDB from "@/lib/mongoose";
import { Attendance } from "@/models/Attendance";
import { getIstDateKey, recalculateAttendanceTotals } from "@/lib/attendance-activity";

export async function POST(req: NextRequest) {
  try {
    await connectDB();
    const body = await req.json().catch(() => ({}));
    const { employeeId, mode, note = "" } = body as {
      employeeId?: string;
      mode?: "active" | "meeting" | "break";
      note?: string;
    };

    if (!employeeId || !mode) {
      return handleApiError(new Error("employeeId and mode are required"), 400);
    }

    const now = new Date();
    const today = getIstDateKey(now);
    const rec = await Attendance.findOne({ employeeId, date: today });

    if (!rec) {
      return handleApiError(new Error("No active attendance record found for today"), 404);
    }

    if (!rec.idleLogs) rec.idleLogs = [];
    const openIdleLog = rec.idleLogs.find((l: any) => l.isActiveIdle && !l.endedAt);

    if (mode === "break") {
      // Starting a break pauses working time cleanly
      if (!openIdleLog) {
        rec.idleLogs.push({
          id: `IDL${Date.now()}${Math.floor(Math.random() * 1000)}`,
          startedAt: now,
          endedAt: null,
          durationSeconds: 0,
          deductedSeconds: 0,
          reason: note.trim() || "Scheduled Break",
          category: "break",
          submittedAt: now,
          reviewStatus: "kept_deducted",
          isActiveIdle: true,
        });
      }
      rec.currentActivityStatus = "break";
      rec.activityModeNote = note.trim() || "On Break";
    } else if (mode === "meeting") {
      // Close any open idle log if resuming into a meeting
      if (openIdleLog && openIdleLog.category === "break") {
        const dur = Math.max(0, Math.floor((now.getTime() - new Date(openIdleLog.startedAt).getTime()) / 1000));
        openIdleLog.endedAt = now;
        openIdleLog.durationSeconds = dur;
        openIdleLog.deductedSeconds = dur;
        openIdleLog.isActiveIdle = false;
      }
      rec.currentActivityStatus = "meeting";
      rec.activityModeNote = note.trim() || "In Meeting / Client Call";
      rec.lastActivityAt = now;
    } else {
      // Returning to active mode
      if (openIdleLog) {
        const dur = Math.max(0, Math.floor((now.getTime() - new Date(openIdleLog.startedAt).getTime()) / 1000));
        openIdleLog.endedAt = now;
        openIdleLog.durationSeconds = dur;
        openIdleLog.deductedSeconds = openIdleLog.reviewStatus === "approved_as_work" ? 0 : dur;
        openIdleLog.isActiveIdle = false;
      }
      rec.currentActivityStatus = "active";
      rec.activityModeNote = "";
      rec.lastActivityAt = now;
    }

    rec.lastHeartbeatAt = now;
    const totals = recalculateAttendanceTotals(rec, now);
    await rec.save();

    return apiSuccess({
      currentActivityStatus: rec.currentActivityStatus,
      activityModeNote: rec.activityModeNote,
      ...totals,
    });
  } catch (error: unknown) {
    return handleApiError(error);
  }
}
