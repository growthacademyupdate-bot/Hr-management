import mongoose from "mongoose";

const SessionSchema = new mongoose.Schema({
  loginAt: { type: Date, required: true },
  logoutAt: { type: Date, default: null },
  durationSeconds: { type: Number, default: 0 },
  forgotLogout: { type: Boolean, default: false },
  autoClosed: { type: Boolean, default: false },
}, { _id: false });

const IdleLogSchema = new mongoose.Schema({
  id: { type: String, required: true },
  startedAt: { type: Date, required: true },
  endedAt: { type: Date, default: null },
  durationSeconds: { type: Number, default: 0 },
  deductedSeconds: { type: Number, default: 0 },
  reason: { type: String, default: "" },
  category: { type: String, default: "other" },
  submittedAt: { type: Date, default: null },
  reviewStatus: { type: String, default: "pending" }, // pending | approved_as_work | kept_deducted
  reviewedBy: { type: String, default: null },
  reviewedAt: { type: Date, default: null },
  adminNote: { type: String, default: "" },
  isActiveIdle: { type: Boolean, default: true },
  suspiciousJiggle: { type: Boolean, default: false },
}, { _id: false });

const AttendanceSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true }, // e.g., employeeId-date
  employeeId: { type: String, required: true },
  date: { type: String, required: true }, // YYYY-MM-DD
  
  firstLoginAt: { type: Date },
  lastLogoutAt: { type: Date },
  
  grossWorkingSeconds: { type: Number, default: 0 },
  activeSeconds: { type: Number, default: 0 },
  idleSeconds: { type: Number, default: 0 },
  totalWorkingSeconds: { type: Number, default: 0 },
  totalWorkingHours: { type: Number, default: 0 },
  
  sessions: [SessionSchema],
  idleLogs: [IdleLogSchema],

  lastActivityAt: { type: Date, default: null },
  lastHeartbeatAt: { type: Date, default: null },
  isTabHidden: { type: Boolean, default: false },
  currentActivityStatus: { type: String, default: "active" }, // active | idle | stopped | meeting | break | offline
  activityModeNote: { type: String, default: "" },
  activityStats: {
    mouseMoves: { type: Number, default: 0 },
    clicks: { type: Number, default: 0 },
    keyEvents: { type: Number, default: 0 },
  },

  status: { type: String, default: "Absent" },
  productivity: { type: Number, default: 0 },
  isForgotLogout: { type: Boolean, default: false },
  
  // Keep legacy string fields to not completely break un-updated frontend components
  loginTime: { type: String },
  logoutTime: { type: String },
  workingHours: { type: Number, default: 0 },
}, { timestamps: true });

AttendanceSchema.index({ employeeId: 1, date: 1 });
AttendanceSchema.index({ status: 1 });
AttendanceSchema.index({ date: 1 });

export const Attendance = mongoose.models.Attendance || mongoose.model("Attendance", AttendanceSchema);
