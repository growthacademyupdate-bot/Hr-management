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
    const { employeeId, attendanceId, idleLogId, category = "other", reason } = body as {
      employeeId?: string;
      attendanceId?: string;
      idleLogId?: string;
      category?: string;
      reason?: string;
    };

    if (!employeeId || !idleLogId || !reason?.trim()) {
      return handleApiError(new Error("employeeId, idleLogId, and reason are required"), 400);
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
    log.reason = reason.trim();
    log.category = category || "other";
    log.submittedAt = now;
    if (!log.endedAt) {
      log.endedAt = now;
      log.durationSeconds = Math.max(0, Math.floor((now.getTime() - new Date(log.startedAt).getTime()) / 1000));
      log.deductedSeconds = log.reviewStatus === "approved_as_work" ? 0 : log.durationSeconds;
      log.isActiveIdle = false;
    }

    const totals = recalculateAttendanceTotals(rec, now);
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

    const recipients = ["u_admin", "u_hr"];
    await Notification.insertMany(
      recipients.map((rid) => ({
        id: `NOT${Date.now()}${Math.floor(Math.random() * 10000)}${rid}`,
        recipientId: rid,
        recipientRole: rid === "u_admin" ? "admin" : "hr",
        senderId: employeeId,
        senderRole: "employee",
        title: `Idle Time Reason: ${empName}`,
        message: `${empName} was inactive (${rangeLabel}, ${durationLabel} deducted). Reason: "${log.reason}"`,
        type: "IDLE_REASON_SUBMITTED",
        module: "ATTENDANCE",
        referenceId: rec.id,
        actionUrl: "/attendance?tab=idle-reviews",
        metadata: {
          attendanceId: rec.id,
          idleLogId: log.id,
          employeeId,
          durationSeconds: log.durationSeconds,
          category: log.category,
          reason: log.reason,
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
      label: `Submitted idle reason (${rangeLabel}, ${durationLabel}): ${log.reason}`,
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
