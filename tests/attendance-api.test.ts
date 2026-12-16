import { describe, it, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import mongoose from "mongoose";

// Resolve TypeScript "@/*" alias and "next/server" for Node native ESM test execution
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, "../src");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/server") {
      return nextResolve("next/server.js", context);
    }
    if (specifier.startsWith("@/")) {
      const subPath = specifier.slice(2);
      const candidates = [
        path.join(srcRoot, `${subPath}.ts`),
        path.join(srcRoot, `${subPath}.tsx`),
        path.join(srcRoot, subPath, "index.ts"),
        path.join(srcRoot, subPath),
      ];
      for (const candidate of candidates) {
        try {
          return nextResolve(pathToFileURL(candidate).href, context);
        } catch {
          // Try next extension
        }
      }
    }
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !path.extname(specifier) &&
      context.parentURL?.startsWith("file://")
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      for (const ext of [".ts", ".tsx"]) {
        try {
          return nextResolve(pathToFileURL(path.join(parentDir, `${specifier}${ext}`)).href, context);
        } catch {
          // Try next extension
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

// Prevent real MongoDB connections during unit tests
process.env.MONGO_URI = "mongodb://localhost:27017/unit_test_mock";
(globalThis as any).mongoose = { conn: mongoose, promise: Promise.resolve(mongoose) };

const { NextRequest } = await import("next/server");
const { Attendance } = await import("@/models/Attendance");
const { Setting } = await import("@/models/Setting");
const { Notification } = await import("@/models/Notification");
const { Employee } = await import("@/models/Employee");
const { Activity } = await import("@/models/Activity");

const { POST: heartbeatPOST } = await import("@/app/api/attendance/heartbeat/route");
const { POST: idleReasonPOST } = await import("@/app/api/attendance/idle-reason/route");
const { PATCH: idleReviewPATCH } = await import("@/app/api/attendance/idle-review/route");
const { POST: modePOST } = await import("@/app/api/attendance/mode/route");
const { GET: liveMonitorGET } = await import("@/app/api/attendance/live-monitor/route");

function makeJsonRequest(url: string, method: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

function makeLeanQuery<T>(value: T) {
  return {
    lean: async () => value,
    sort: () => ({
      limit: () => ({
        lean: async () => value,
      }),
    }),
  } as any;
}

describe("Attendance Activity API Route Handlers", () => {
  let savedRecords: any[] = [];
  let createdNotifications: any[] = [];
  let createdActivities: any[] = [];

  beforeEach(() => {
    // Anchor wall clock to 15:00 IST so daytime heartbeat tests stay before the 18:30 IST auto-logout cutoff
    mock.timers.enable({
      apis: ["Date"],
      now: new Date("2026-12-16T09:30:00.000Z").getTime(),
    });
    savedRecords = [];
    createdNotifications = [];
    createdActivities = [];

    mock.method(Setting, "findOne", (query: any) => {
      if (query?.key === "idle_threshold_minutes") return makeLeanQuery({ value: "120" });
      if (query?.key === "idle_monitoring_enabled") return makeLeanQuery({ value: "true" });
      return makeLeanQuery(null);
    });

    mock.method(Employee, "findOne", () => makeLeanQuery({ id: "EMP001", name: "Sameer Pise" }));
    mock.method(Employee, "find", () =>
      makeLeanQuery([{ id: "EMP001", name: "Sameer Pise", department: "Tech", designation: "Dev" }]),
    );

    mock.method(Notification, "insertMany", async (docs: any[]) => {
      createdNotifications.push(...docs);
      return docs;
    });
    mock.method(Notification, "create", async (doc: any) => {
      createdNotifications.push(doc);
      return doc;
    });
    mock.method(Activity, "create", async (doc: any) => {
      createdActivities.push(doc);
      return doc;
    });
  });

  afterEach(() => {
    mock.timers.reset();
    mock.restoreAll();
  });

  it("heartbeat returns 400 when employeeId is missing", async () => {
    const res = await heartbeatPOST(makeJsonRequest("http://localhost/api/attendance/heartbeat", "POST", {}));
    const json = await res.json();
    assert.equal(res.status, 400);
    assert.equal(json.success, false);
  });

  it("heartbeat stays active at 70 min, ignores tab-switched time, and stops/deducts only at >= 120 min", async () => {
    const now = Date.now();
    const seventyMinAgo = new Date(now - 70 * 60 * 1000);
    const oneThirtyMinAgo = new Date(now - 130 * 60 * 1000);

    const record: any = {
      id: "EMP001-2026-12-09",
      employeeId: "EMP001",
      date: "2026-12-09",
      firstLoginAt: new Date(now - 3 * 3600 * 1000),
      lastActivityAt: seventyMinAgo,
      currentActivityStatus: "active",
      sessions: [{ loginAt: new Date(now - 3 * 3600 * 1000), logoutAt: null }],
      idleLogs: [],
      activityStats: { mouseMoves: 0, clicks: 0, keyEvents: 0 },
      save: async function () {
        savedRecords.push(this);
        return this;
      },
    };

    mock.method(Attendance, "findOne", async () => record);

    // 1. 70 minutes no mouse move (< 120 min limit) -> still "active", 0 deducted idle seconds
    const res70 = await heartbeatPOST(
      makeJsonRequest("http://localhost/api/attendance/heartbeat", "POST", {
        employeeId: "EMP001",
        hasActivity: false,
        tabHidden: false,
        lastActivityAtMs: seventyMinAgo.getTime(),
        activityCounts: { moves: 0, clicks: 0, keys: 0 },
      }),
    );
    const json70 = await res70.json();
    assert.equal(json70.success, true);
    assert.equal(json70.data.currentActivityStatus, "active");
    assert.equal(json70.data.deductedIdleSeconds, 0);
    assert.equal(record.idleLogs.length, 0);

    // 2. Tab switched (tabHidden: true) even with older timestamp -> stays "active", 0 deduction, sets isTabHidden
    record.lastActivityAt = oneThirtyMinAgo;
    const resTabSwitch = await heartbeatPOST(
      makeJsonRequest("http://localhost/api/attendance/heartbeat", "POST", {
        employeeId: "EMP001",
        hasActivity: false,
        tabHidden: true,
        lastActivityAtMs: oneThirtyMinAgo.getTime(),
        activityCounts: { moves: 0, clicks: 0, keys: 0 },
      }),
    );
    const jsonTabSwitch = await resTabSwitch.json();
    assert.equal(jsonTabSwitch.success, true);
    assert.equal(jsonTabSwitch.data.currentActivityStatus, "active");
    assert.equal(jsonTabSwitch.data.deductedIdleSeconds, 0);
    assert.equal(record.isTabHidden, true);
    assert.equal(record.idleLogs.length, 0);

    // 2b. Switching back after background throttling (wasTabHidden=true, hasActivity=false, stale lastActivityAtMs) -> still 0 idle calculation!
    record.lastActivityAt = oneThirtyMinAgo;
    const resReturnFromTab = await heartbeatPOST(
      makeJsonRequest("http://localhost/api/attendance/heartbeat", "POST", {
        employeeId: "EMP001",
        hasActivity: false,
        tabHidden: false,
        lastActivityAtMs: oneThirtyMinAgo.getTime(),
        activityCounts: { moves: 0, clicks: 0, keys: 0 },
      }),
    );
    const jsonReturnFromTab = await resReturnFromTab.json();
    assert.equal(jsonReturnFromTab.success, true);
    assert.equal(jsonReturnFromTab.data.currentActivityStatus, "active");
    assert.equal(jsonReturnFromTab.data.deductedIdleSeconds, 0);
    assert.equal(record.isTabHidden, false);
    assert.equal(record.idleLogs.length, 0);

    // 3. 130 minutes no mouse move on visible tab (>= 120 min) -> "stopped", opens idleLog, deducts ~130 min, notifies Admin & HR
    record.lastActivityAt = oneThirtyMinAgo;
    const res130 = await heartbeatPOST(
      makeJsonRequest("http://localhost/api/attendance/heartbeat", "POST", {
        employeeId: "EMP001",
        hasActivity: false,
        tabHidden: false,
        lastActivityAtMs: oneThirtyMinAgo.getTime(),
        activityCounts: { moves: 0, clicks: 0, keys: 0 },
      }),
    );
    const json130 = await res130.json();
    assert.equal(json130.success, true);
    assert.equal(json130.data.currentActivityStatus, "stopped");
    assert.equal(record.idleLogs.length, 1);
    assert.equal(record.idleLogs[0].isActiveIdle, true);
    assert.ok(json130.data.deductedIdleSeconds >= 7795);
    assert.equal(createdNotifications.length, 2); // u_admin and u_hr
    assert.deepEqual(
      createdNotifications.map((n) => n.recipientId).sort(),
      ["u_admin", "u_hr"],
    );

    // 4. Employee moves mouse again -> closes idleLog & returns pendingReasonLog for modal
    const resResume = await heartbeatPOST(
      makeJsonRequest("http://localhost/api/attendance/heartbeat", "POST", {
        employeeId: "EMP001",
        hasActivity: true,
        tabHidden: false,
        activityCounts: { moves: 12, clicks: 1, keys: 0 },
      }),
    );
    const jsonResume = await resResume.json();
    assert.equal(jsonResume.success, true);
    assert.equal(jsonResume.data.currentActivityStatus, "active");
    assert.equal(record.idleLogs[0].isActiveIdle, false);
    assert.ok(jsonResume.data.pendingReasonLog);
    assert.equal(jsonResume.data.pendingReasonLog.id, record.idleLogs[0].id);
  });

  it("heartbeat flags suspicious mouse-only jiggler activity", async () => {
    const now = Date.now();
    const record: any = {
      id: "EMP001-2026-12-09",
      employeeId: "EMP001",
      date: "2026-12-09",
      firstLoginAt: new Date(now - 3600 * 1000),
      lastActivityAt: new Date(now - 10 * 1000),
      currentActivityStatus: "active",
      sessions: [{ loginAt: new Date(now - 3600 * 1000), logoutAt: null }],
      idleLogs: [],
      activityStats: { mouseMoves: 0, clicks: 0, keyEvents: 0 },
      save: async function () {
        return this;
      },
    };
    mock.method(Attendance, "findOne", async () => record);

    const res = await heartbeatPOST(
      makeJsonRequest("http://localhost/api/attendance/heartbeat", "POST", {
        employeeId: "EMP001",
        hasActivity: true,
        activityCounts: { moves: 120, clicks: 0, keys: 0 },
      }),
    );
    const json = await res.json();
    assert.equal(json.data.suspiciousJiggle, true);
  });

  it("idle-reason saves reason, immediately adds time back to working hours, and notifies Admin and HR", async () => {
    const now = new Date();
    const record: any = {
      id: "EMP001-2026-12-09",
      employeeId: "EMP001",
      date: "2026-12-09",
      sessions: [
        {
          loginAt: new Date(now.getTime() - 3 * 3600 * 1000),
          logoutAt: now,
          durationSeconds: 10800, // 3h gross
        },
      ],
      idleLogs: [
        {
          id: "IDL123",
          startedAt: new Date(now.getTime() - 75 * 60 * 1000),
          endedAt: now,
          durationSeconds: 4500,
          deductedSeconds: 4500,
          reason: "",
          category: "other",
          submittedAt: null,
          reviewStatus: "pending",
          isActiveIdle: false,
        },
      ],
      save: async function () {
        return this;
      },
    };
    mock.method(Attendance, "findOne", async () => record);

    const res = await idleReasonPOST(
      makeJsonRequest("http://localhost/api/attendance/idle-reason", "POST", {
        employeeId: "EMP001",
        attendanceId: "EMP001-2026-12-09",
        idleLogId: "IDL123",
        category: "client_call",
        reason: "Client discussion on phone",
      }),
    );
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.success, true);
    assert.equal(record.idleLogs[0].reason, "Client discussion on phone");
    assert.equal(record.idleLogs[0].category, "client_call");
    assert.equal(record.idleLogs[0].deductedSeconds, 0);
    assert.equal(record.idleLogs[0].reviewStatus, "approved_as_work");
    assert.equal(json.data.netWorkingSeconds, 10800); // Restored immediately without Admin/HR approval
    assert.ok(record.idleLogs[0].submittedAt);
    assert.equal(createdNotifications.length, 2);
    assert.equal(createdNotifications[0].type, "IDLE_REASON_SUBMITTED");
    assert.match(createdNotifications[0].message, /Client discussion on phone/);
    assert.match(createdNotifications[0].message, /Total Working Hours/);
    assert.equal(createdActivities.length, 1);
  });

  it("idle-reason supports skipped=true without requiring reason text and keeps time deducted", async () => {
    const now = new Date();
    const record: any = {
      id: "EMP001-2026-12-09",
      employeeId: "EMP001",
      date: "2026-12-09",
      sessions: [
        {
          loginAt: new Date(now.getTime() - 4 * 3600 * 1000),
          logoutAt: now,
          durationSeconds: 14400, // 4h gross
        },
      ],
      idleLogs: [
        {
          id: "IDL999",
          startedAt: new Date(now.getTime() - 130 * 60 * 1000),
          endedAt: now,
          durationSeconds: 7800, // 2h 10m
          deductedSeconds: 7800,
          reason: "",
          category: "other",
          submittedAt: null,
          reviewStatus: "pending",
          isActiveIdle: false,
        },
      ],
      save: async function () {
        return this;
      },
    };
    mock.method(Attendance, "findOne", async () => record);

    const res = await idleReasonPOST(
      makeJsonRequest("http://localhost/api/attendance/idle-reason", "POST", {
        employeeId: "EMP001",
        attendanceId: "EMP001-2026-12-09",
        idleLogId: "IDL999",
        skipped: true,
      }),
    );
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.success, true);
    assert.equal(record.idleLogs[0].reason, "Skipped by employee");
    assert.equal(record.idleLogs[0].reviewStatus, "kept_deducted");
    assert.equal(record.idleLogs[0].deductedSeconds, 7800);
    assert.equal(json.data.netWorkingSeconds, 6600); // 14400 - 7800
    assert.ok(record.idleLogs[0].submittedAt);
  });

  it("idle-review rejects non-Admin/HR with 403 and restores hours on approve_as_work", async () => {
    const now = new Date();
    const record: any = {
      id: "EMP001-2026-12-09",
      employeeId: "EMP001",
      date: "2026-12-09",
      sessions: [
        {
          loginAt: new Date(now.getTime() - 4 * 3600 * 1000),
          logoutAt: now,
          durationSeconds: 14400, // 4h
        },
      ],
      idleLogs: [
        {
          id: "IDL123",
          startedAt: new Date(now.getTime() - 75 * 60 * 1000),
          endedAt: now,
          durationSeconds: 3600, // 1h
          deductedSeconds: 3600,
          reason: "Client meeting",
          reviewStatus: "pending",
          isActiveIdle: false,
        },
      ],
      save: async function () {
        return this;
      },
    };
    mock.method(Attendance, "findOne", async () => record);

    const deniedRes = await idleReviewPATCH(
      makeJsonRequest("http://localhost/api/attendance/idle-review", "PATCH", {
        attendanceId: "EMP001-2026-12-09",
        idleLogId: "IDL123",
        action: "approve_as_work",
        reviewerRole: "employee",
      }),
    );
    assert.equal(deniedRes.status, 403);

    const approveRes = await idleReviewPATCH(
      makeJsonRequest("http://localhost/api/attendance/idle-review", "PATCH", {
        attendanceId: "EMP001-2026-12-09",
        idleLogId: "IDL123",
        action: "approve_as_work",
        reviewerId: "u_hr",
        reviewerRole: "hr",
      }),
    );
    const approveJson = await approveRes.json();
    assert.equal(approveRes.status, 200);
    assert.equal(approveJson.success, true);
    assert.equal(record.idleLogs[0].deductedSeconds, 0);
    assert.equal(approveJson.data.netWorkingSeconds, 14400); // Restored full 4h
    assert.equal(createdNotifications[0].recipientId, "EMP001");
    assert.equal(createdNotifications[0].type, "IDLE_REVIEWED");
  });

  it("mode API toggles break and meeting modes properly", async () => {
    const now = new Date();
    const record: any = {
      id: "EMP001-2026-12-09",
      employeeId: "EMP001",
      date: "2026-12-09",
      sessions: [{ loginAt: new Date(now.getTime() - 3600 * 1000), logoutAt: null }],
      idleLogs: [],
      currentActivityStatus: "active",
      save: async function () {
        return this;
      },
    };
    mock.method(Attendance, "findOne", async () => record);

    const breakRes = await modePOST(
      makeJsonRequest("http://localhost/api/attendance/mode", "POST", {
        employeeId: "EMP001",
        mode: "break",
        note: "Tea Break",
      }),
    );
    const breakJson = await breakRes.json();
    assert.equal(breakJson.data.currentActivityStatus, "break");
    assert.equal(record.idleLogs.length, 1);
    assert.equal(record.idleLogs[0].category, "break");

    const activeRes = await modePOST(
      makeJsonRequest("http://localhost/api/attendance/mode", "POST", {
        employeeId: "EMP001",
        mode: "active",
      }),
    );
    const activeJson = await activeRes.json();
    assert.equal(activeJson.data.currentActivityStatus, "active");
    assert.equal(record.idleLogs[0].isActiveIdle, false);
  });

  it("live-monitor syncs stale sessions >= 120m to stopped and returns review items", async () => {
    const now = Date.now();
    const staleRecord: any = {
      id: "EMP001-2026-12-09",
      employeeId: "EMP001",
      date: "2026-12-09",
      firstLoginAt: new Date(now - 3 * 3600 * 1000),
      lastActivityAt: new Date(now - 125 * 60 * 1000),
      lastHeartbeatAt: new Date(now - 125 * 60 * 1000),
      currentActivityStatus: "active",
      sessions: [{ loginAt: new Date(now - 3 * 3600 * 1000), logoutAt: null }],
      idleLogs: [],
      activityStats: { mouseMoves: 20, clicks: 4, keyEvents: 15 },
      save: async function () {
        return this;
      },
    };

    mock.method(Attendance, "find", (query: any) => {
      if (query?.date) return Promise.resolve([staleRecord]);
      return makeLeanQuery([staleRecord]);
    });

    const res = await liveMonitorGET();
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.success, true);
    assert.equal(json.data.thresholdMinutes, 120);
    assert.equal(json.data.liveRows.length, 1);
    assert.equal(json.data.liveRows[0].currentActivityStatus, "stopped");
    assert.equal(staleRecord.idleLogs.length, 1);
    assert.equal(json.data.idleReviewItems.length, 1);
  });

  it("live-monitor does NOT calculate idle time when employee tab is switched (isTabHidden=true)", async () => {
    const now = Date.now();
    const hiddenTabRecord: any = {
      id: "EMP001-2026-12-09",
      employeeId: "EMP001",
      date: "2026-12-09",
      firstLoginAt: new Date(now - 3 * 3600 * 1000),
      lastActivityAt: new Date(now - 135 * 60 * 1000),
      lastHeartbeatAt: new Date(now - 135 * 60 * 1000),
      isTabHidden: true,
      currentActivityStatus: "active",
      sessions: [{ loginAt: new Date(now - 3 * 3600 * 1000), logoutAt: null }],
      idleLogs: [],
      activityStats: { mouseMoves: 20, clicks: 4, keyEvents: 15 },
      save: async function () {
        return this;
      },
    };

    mock.method(Attendance, "find", (query: any) => {
      if (query?.date) return Promise.resolve([hiddenTabRecord]);
      return makeLeanQuery([]);
    });

    const res = await liveMonitorGET();
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.data.liveRows[0].currentActivityStatus, "active");
    assert.equal(json.data.liveRows[0].currentIdleSeconds, 0);
    assert.equal(json.data.liveRows[0].deductedIdleSeconds, 0);
    assert.equal(hiddenTabRecord.idleLogs.length, 0);
  });

  it("heartbeat automatically logs out pre-6:30 PM open sessions once 6:30 PM IST passes", async () => {
    mock.timers.setTime(new Date("2026-12-16T13:05:00.000Z").getTime()); // 18:35 IST

    const record: any = {
      id: "EMP001-2026-12-16",
      employeeId: "EMP001",
      date: "2026-12-16",
      firstLoginAt: new Date("2026-12-16T04:00:00.000Z"), // 09:30 IST
      lastActivityAt: new Date("2026-12-16T12:55:00.000Z"),
      currentActivityStatus: "active",
      status: "Present",
      sessions: [{ loginAt: new Date("2026-12-16T04:00:00.000Z"), logoutAt: null }],
      idleLogs: [],
      save: async function () {
        return this;
      },
    };
    mock.method(Attendance, "findOne", async () => record);

    const res = await heartbeatPOST(
      makeJsonRequest("http://localhost/api/attendance/heartbeat", "POST", {
        employeeId: "EMP001",
        hasActivity: true,
        tabHidden: false,
      }),
    );
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.success, true);
    assert.equal(json.data.autoLoggedOut, true);
    assert.equal(json.data.currentActivityStatus, "offline");
    assert.equal(record.status, "Forgot Logout");
    assert.equal(record.isForgotLogout, true);
    assert.equal(new Date(record.lastLogoutAt).toISOString(), "2026-12-16T13:00:00.000Z"); // 18:30 IST
    assert.equal(createdActivities.length, 1);
  });
});
