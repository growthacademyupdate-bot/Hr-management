import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, "../src");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const candidate = path.join(srcRoot, `${specifier.slice(2)}.ts`);
      return nextResolve(pathToFileURL(candidate).href, context);
    }
    return nextResolve(specifier, context);
  },
});

const {
  AUTO_LOGOUT_TIME_IST,
  DEFAULT_HEARTBEAT_INTERVAL_SECONDS,
  DEFAULT_IDLE_THRESHOLD_MINUTES,
  applyAutoLogoutAtCutoff,
  computeDeductedIdleSeconds,
  computeGrossSessionSeconds,
  formatShortDuration,
  getAutoLogoutCutoff,
  getIstDateKey,
  getIstTimeString,
  isPastAutoLogoutCutoff,
  recalculateAttendanceTotals,
} = await import("@/lib/attendance-activity");

describe("attendance-activity helpers", () => {
  it("exposes expected default monitoring constants", () => {
    assert.equal(DEFAULT_IDLE_THRESHOLD_MINUTES, 120);
    assert.equal(DEFAULT_HEARTBEAT_INTERVAL_SECONDS, 30);
    assert.equal(AUTO_LOGOUT_TIME_IST, "18:30");
  });

  it("formats durations cleanly and clamps negative values to 0m", () => {
    assert.equal(formatShortDuration(undefined), "0m");
    assert.equal(formatShortDuration(-120), "0m");
    assert.equal(formatShortDuration(59), "0m");
    assert.equal(formatShortDuration(60), "1m");
    assert.equal(formatShortDuration(3600), "1h 0m");
    assert.equal(formatShortDuration(4500), "1h 15m");
  });

  it("formats IST date keys and 24h time strings", () => {
    // 2026-12-09T04:00:00.000Z === 2026-12-09 09:30 IST
    const sample = new Date("2026-12-09T04:00:00.000Z");
    assert.equal(getIstDateKey(sample), "2026-12-09");
    assert.equal(getIstTimeString(sample), "09:30");
  });

  it("computes gross session seconds across closed and open sessions", () => {
    const nowMs = new Date("2026-12-09T12:00:00.000Z").getTime();
    const sessions = [
      {
        loginAt: "2026-12-09T08:00:00.000Z",
        logoutAt: "2026-12-09T09:00:00.000Z",
        durationSeconds: 3600,
      },
      {
        loginAt: "2026-12-09T10:30:00.000Z",
        logoutAt: null,
      },
    ];
    // 3600s closed + 5400s open (1.5h) = 9000s
    assert.equal(computeGrossSessionSeconds(sessions, nowMs), 9000);
    assert.equal(computeGrossSessionSeconds([], nowMs), 0);
  });

  it("computes deducted idle seconds excluding approved_as_work logs", () => {
    const nowMs = new Date("2026-12-09T12:00:00.000Z").getTime();
    const idleLogs = [
      {
        startedAt: "2026-12-09T09:00:00.000Z",
        endedAt: "2026-12-09T10:15:00.000Z",
        durationSeconds: 4500,
        deductedSeconds: 4500,
        reviewStatus: "pending",
        isActiveIdle: false,
      },
      {
        startedAt: "2026-12-09T10:30:00.000Z",
        endedAt: "2026-12-09T11:30:00.000Z",
        durationSeconds: 3600,
        deductedSeconds: 0,
        reviewStatus: "approved_as_work",
        isActiveIdle: false,
      },
      {
        startedAt: "2026-12-09T11:45:00.000Z",
        endedAt: null,
        isActiveIdle: true,
        reviewStatus: "pending",
      },
    ];
    // 4500s (pending) + 0s (approved) + 900s (ongoing 15m) = 5400s
    assert.equal(computeDeductedIdleSeconds(idleLogs, nowMs), 5400);
  });

  it("recalculates gross, idle, net working hours, and productivity accurately", () => {
    const now = new Date("2026-12-09T12:00:00.000Z");
    const closedRecord: Record<string, any> = {
      sessions: [
        {
          loginAt: "2026-12-09T04:00:00.000Z",
          logoutAt: "2026-12-09T12:00:00.000Z",
          durationSeconds: 28800, // 8 hours
        },
      ],
      idleLogs: [
        {
          durationSeconds: 3600, // 1 hour idle
          deductedSeconds: 3600,
          reviewStatus: "kept_deducted",
          isActiveIdle: false,
        },
      ],
    };

    const result = recalculateAttendanceTotals(closedRecord, now);
    assert.equal(result.grossSeconds, 28800);
    assert.equal(result.deductedIdleSeconds, 3600);
    assert.equal(result.netWorkingSeconds, 25200); // 7 hours
    assert.equal(result.productivity, 88); // Math.round(7/8 * 100)
    assert.equal(closedRecord.totalWorkingSeconds, 25200);
    assert.equal(closedRecord.totalWorkingHours, 7);
    assert.equal(closedRecord.workingHours, 7);
  });

  it("clamps netWorkingSeconds to 0 and returns 100% productivity when gross is 0", () => {
    const now = new Date("2026-12-09T12:00:00.000Z");
    const emptyRecord: Record<string, any> = { sessions: [], idleLogs: [] };
    const result = recalculateAttendanceTotals(emptyRecord, now);
    assert.equal(result.grossSeconds, 0);
    assert.equal(result.netWorkingSeconds, 0);
    assert.equal(result.productivity, 100);
  });

  it("auto-closes pre-6:30 PM open sessions at 6:30 PM IST and leaves post-6:30 PM logins open", () => {
    const dateKey = "2026-12-16";
    const cutoff = getAutoLogoutCutoff(dateKey); // 18:30 IST = 13:00 UTC
    assert.equal(cutoff.toISOString(), "2026-12-16T13:00:00.000Z");

    const beforeCutoff = new Date("2026-12-16T12:59:00.000Z"); // 18:29 IST
    const afterCutoff = new Date("2026-12-16T13:05:00.000Z"); // 18:35 IST
    assert.equal(isPastAutoLogoutCutoff(dateKey, beforeCutoff), false);
    assert.equal(isPastAutoLogoutCutoff(dateKey, afterCutoff), true);

    const morningRecord: any = {
      date: dateKey,
      status: "Present",
      sessions: [{ loginAt: new Date("2026-12-16T04:00:00.000Z"), logoutAt: null }], // 09:30 IST
      idleLogs: [],
    };
    assert.equal(applyAutoLogoutAtCutoff(morningRecord, dateKey, beforeCutoff), false);
    assert.equal(applyAutoLogoutAtCutoff(morningRecord, dateKey, afterCutoff), true);
    assert.equal(new Date(morningRecord.lastLogoutAt).toISOString(), "2026-12-16T13:00:00.000Z");
    assert.equal(morningRecord.sessions[0].autoClosed, true);
    assert.equal(morningRecord.sessions[0].forgotLogout, true);
    assert.equal(morningRecord.totalWorkingHours, 9); // 09:30 -> 18:30 IST = 9h
    assert.equal(morningRecord.status, "Forgot Logout");
    assert.equal(morningRecord.currentActivityStatus, "offline");

    // A user who intentionally logs in AFTER 6:30 PM today should NOT be immediately auto-closed
    const eveningRecord: any = {
      date: dateKey,
      status: "Present",
      sessions: [{ loginAt: new Date("2026-12-16T13:15:00.000Z"), logoutAt: null }], // 18:45 IST
      idleLogs: [],
    };
    assert.equal(applyAutoLogoutAtCutoff(eveningRecord, dateKey, new Date("2026-12-16T13:30:00.000Z")), false);
    assert.equal(eveningRecord.sessions[0].logoutAt, null);
  });
});
