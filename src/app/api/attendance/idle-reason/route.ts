import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import connectDB from "@/lib/mongoose";
import { Attendance } from "@/models/Attendance";
import { Employee } from "@/models/Employee";
import { Notification } from "@/models/Notification";
import { Activity } from "@/models/Activity";
import { formatShortDuration, recalculateAttendanceTotals } from "@/lib/attendance-activity";

export async function POST(req: NextRequest) {
  try {
    await connectDB();
    const body = await req.json().catch(() => ({}));
    const {
      employeeId,
      attendanceId,
      idleLogId,
      category = "other",
      reason = "",
      skipped = false,
    } = body as {
      employeeId?: string;
      attendanceId?: string;
      idleLogId?: string;
      category?: string;
      reason?: string;
      skipped?: boolean;
    };

    if (!employeeId || !idleLogId) {
      return handleApiError(new Error("employeeId and idleLogId are required"), 400);
    }

    if (!skipped && !reason?.trim()) {
      return handleApiError(new Error("reason is required unless skipped"), 400);
    }

    const query = attendanceId ? { id: attendanceId, employeeId } : { employeeId, "idleLogs.id": idleLogId };
    const rec = await Attendance.findOne(query);
    if (!rec) {
      return handleApiError(new Error("Attendance record not found"), 404);
    }

    const log = (rec.idleLogs || []).find((l: any) => l.id === idleLogId);
    if (!log) {
      return handleApiError(new Error("Idle log entry not found"), 404);
    }

    const now = new Date();
    const isSkipped = Boolean(skipped);
    log.reason = isSkipped ? "Skipped by employee" : reason.trim();
    log.category = isSkipped ? "other" : category || "other";
    log.submittedAt = now;
    if (!log.endedAt) {
      log.endedAt = now;
      log.durationSeconds = Math.max(0, Math.floor((now.getTime() - new Date(log.startedAt).getTime()) / 1000));
      log.isActiveIdle = false;
    }

    if (isSkipped) {
      // Skipped without reason -> keep idle duration deducted from working hours
      log.deductedSeconds = log.durationSeconds || 0;
      log.reviewStatus = "kept_deducted";
    } else {
      // Reason submitted -> immediately add idle time back to working hours (no HR/Admin approval wait)
      log.deductedSeconds = 0;
      log.reviewStatus = "approved_as_work";
    }

    const totals = recalculateAttendanceTotals(rec, now);
    if (typeof rec.markModified === "function") rec.markModified("idleLogs");
    await rec.save();

    const emp = (await Employee.findOne({ id: employeeId }, { name: 1 }).lean()) as { name?: string } | null;
    const empName = emp?.name || employeeId;

    const fmtTime = (d: Date) =>
      new Date(d).toLocaleTimeString("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });

    const rangeLabel = `${fmtTime(log.startedAt)} - ${fmtTime(log.endedAt)}`;
    const durationLabel = formatShortDuration(log.durationSeconds);
    const totalWorkingLabel = formatShortDuration(totals.netWorkingSeconds);

    const recipients = ["u_admin", "u_hr"];
    await Notification.insertMany(
      recipients.map((rid) => ({
        id: `NOT${Date.now()}${Math.floor(Math.random() * 10000)}${rid}`,
        recipientId: rid,
        recipientRole: rid === "u_admin" ? "admin" : "hr",
        senderId: employeeId,
        senderRole: "employee",
        title: isSkipped ? `Idle Time Skipped: ${empName}` : `Idle Reason: ${empName}`,
        message: isSkipped
          ? `${empName} skipped entering a reason for ${durationLabel} (${rangeLabel}); time stays deducted. • Total Working Hours: ${totalWorkingLabel}`
          : `${empName} submitted reason for ${durationLabel} (${rangeLabel}): "${log.reason}" • Total Working Hours: ${totalWorkingLabel}`,
        type: "IDLE_REASON_SUBMITTED",
        module: "ATTENDANCE",
        referenceId: rec.id,
        actionUrl: "/attendance?tab=idle-reviews",
        metadata: {
          attendanceId: rec.id,
          idleLogId: log.id,
          employeeId,
          durationSeconds: log.durationSeconds,
          netWorkingSeconds: totals.netWorkingSeconds,
          category: log.category,
          reason: log.reason,
          skipped: isSkipped,
        },
      })),
    );

    await Activity.create({
      id: `ACT${Date.now()}${Math.floor(Math.random() * 1000)}`,
      employeeId,
      actorId: employeeId,
      actorRole: "employee",
      type: "IDLE_REASON_SUBMITTED",
      module: "ATTENDANCE",
      referenceId: rec.id,
      label: isSkipped
        ? `Skipped idle reason (${rangeLabel}, ${durationLabel} deducted)`
        : `Submitted idle reason (${rangeLabel}, ${durationLabel}): ${log.reason}`,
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
