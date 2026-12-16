import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import connectDB from "@/lib/mongoose";
import { Attendance } from "@/models/Attendance";
import { Notification } from "@/models/Notification";
import { Activity } from "@/models/Activity";
import { formatShortDuration, recalculateAttendanceTotals } from "@/lib/attendance-activity";

export async function PATCH(req: NextRequest) {
  try {
    await connectDB();
    const body = await req.json().catch(() => ({}));
    const { attendanceId, idleLogId, action, reviewerId, reviewerRole, adminNote = "" } = body as {
      attendanceId?: string;
      idleLogId?: string;
      action?: "approve_as_work" | "keep_deducted";
      reviewerId?: string;
      reviewerRole?: string;
      adminNote?: string;
    };

    if (reviewerRole !== "admin" && reviewerRole !== "hr") {
      return handleApiError(new Error("Only Admin or HR can review idle logs"), 403);
    }

    if (!attendanceId || !idleLogId || !action) {
      return handleApiError(new Error("attendanceId, idleLogId, and action are required"), 400);
    }

    const rec = await Attendance.findOne({ id: attendanceId });
    if (!rec) {
      return handleApiError(new Error("Attendance record not found"), 404);
    }

    const log = (rec.idleLogs || []).find((l: any) => l.id === idleLogId);
    if (!log) {
      return handleApiError(new Error("Idle log entry not found"), 404);
    }

    const now = new Date();
    log.reviewStatus = action;
    log.reviewedBy = reviewerId || reviewerRole;
    log.reviewedAt = now;
    log.adminNote = adminNote.trim();

    if (action === "approve_as_work") {
      log.deductedSeconds = 0;
    } else {
      log.deductedSeconds = log.durationSeconds || 0;
    }

    const totals = recalculateAttendanceTotals(rec, now);
    if (typeof rec.markModified === "function") rec.markModified("idleLogs");
    await rec.save();

    const durationLabel = formatShortDuration(log.durationSeconds);
    const decisionMsg =
      action === "approve_as_work"
        ? `Your ${durationLabel} inactivity was approved as working time by ${reviewerRole.toUpperCase()}.`
        : `Your ${durationLabel} inactivity remains deducted from working hours (${reviewerRole.toUpperCase()}).`;

    await Notification.create({
      id: `NOT${Date.now()}${Math.floor(Math.random() * 1000)}`,
      recipientId: rec.employeeId,
      recipientRole: "employee",
      senderId: reviewerId || reviewerRole,
      senderRole: reviewerRole,
      title: action === "approve_as_work" ? "Idle Time Approved as Work" : "Idle Time Deduction Confirmed",
      message: adminNote.trim() ? `${decisionMsg} Note: ${adminNote.trim()}` : decisionMsg,
      type: "IDLE_REVIEWED",
      module: "ATTENDANCE",
      referenceId: rec.id,
      actionUrl: "/attendance",
    });

    await Activity.create({
      id: `ACT${Date.now()}${Math.floor(Math.random() * 1000)}`,
      employeeId: rec.employeeId,
      actorId: reviewerId || reviewerRole,
      actorRole: reviewerRole,
      type: "IDLE_REVIEWED",
      module: "ATTENDANCE",
      referenceId: rec.id,
      label:
        action === "approve_as_work"
          ? `Approved ${durationLabel} idle time as work.`
          : `Kept ${durationLabel} idle time deducted.`,
      time: now.toISOString(),
    });

    return apiSuccess({
      idleLog: log,
      ...totals,
    });
  } catch (error: unknown) {
    return handleApiError(error);
  }
}
