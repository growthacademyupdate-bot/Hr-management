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
  DEFAULT_HEARTBEAT_INTERVAL_SECONDS,
  DEFAULT_IDLE_THRESHOLD_MINUTES,
  computeDeductedIdleSeconds,
  computeGrossSessionSeconds,
  formatShortDuration,
  getIstDateKey,
  getIstTimeString,
  recalculateAttendanceTotals,
} = await import("@/lib/attendance-activity");

describe("attendance-activity helpers", () => {
  it("exposes expected default monitoring constants", () => {
    assert.equal(DEFAULT_IDLE_THRESHOLD_MINUTES, 120);
    assert.equal(DEFAULT_HEARTBEAT_INTERVAL_SECONDS, 30);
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
});
