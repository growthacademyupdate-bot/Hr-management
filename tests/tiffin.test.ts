import { describe, it, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import mongoose from "mongoose";
import type { TiffinEntry } from "@/lib/tiffin";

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
          // Try next candidate
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

process.env.MONGO_URI = "mongodb://localhost:27017/unit_test_mock";
(globalThis as unknown as { mongoose: unknown }).mongoose = {
  conn: mongoose,
  promise: Promise.resolve(mongoose),
};

const { NextRequest } = await import("next/server");
const { Tiffin } = await import("@/models/Tiffin");
const {
  getWeekBounds,
  getMonthBounds,
  summarizeTiffins,
  buildDailyBreakdown,
  buildMonthlyWeekBreakdown,
  roundCurrency,
} = await import("@/lib/tiffin");
const { GET: tiffinsGET, POST: tiffinsPOST, DELETE: tiffinsBulkDELETE } = await import("@/app/api/tiffins/route");
const { PATCH: tiffinPATCH, DELETE: tiffinDELETE } = await import("@/app/api/tiffins/[id]/route");

function makeRequest(
  url: string,
  method: string,
  options: { role?: string; userId?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {};
  if (options.role) headers["x-user-role"] = options.role;
  if (options.userId) headers["x-user-id"] = options.userId;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  return new NextRequest(url, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

describe("tiffin calculation helpers", () => {
  it("computes Monday-Sunday week bounds correctly including Sunday edge case", () => {
    assert.deepEqual(getWeekBounds("2026-12-16"), {
      startDate: "2026-12-14",
      endDate: "2026-12-20",
    });
    assert.deepEqual(getWeekBounds("2026-12-20"), {
      startDate: "2026-12-14",
      endDate: "2026-12-20",
    });
    assert.deepEqual(getWeekBounds("2026-12-14"), {
      startDate: "2026-12-14",
      endDate: "2026-12-20",
    });
  });

  it("computes month bounds accurately including leap years", () => {
    assert.deepEqual(getMonthBounds("2026-12"), {
      startDate: "2026-12-01",
      endDate: "2026-12-31",
    });
    assert.deepEqual(getMonthBounds("2024-02"), {
      startDate: "2024-02-01",
      endDate: "2024-02-29",
    });
  });

  it("summarizes tiffin totals and weighted average price across multiple entries", () => {
    const entries: TiffinEntry[] = [
      { id: "1", date: "2026-12-14", mealType: "Lunch", tiffinCount: 10, pricePerTiffin: 100, totalAmount: 1000 },
      { id: "2", date: "2026-12-14", mealType: "Dinner", tiffinCount: 5, pricePerTiffin: 120, totalAmount: 600 },
      { id: "3", date: "2026-12-16", mealType: "Lunch", tiffinCount: 5, pricePerTiffin: 80, totalAmount: 400 },
    ];
    const summary = summarizeTiffins(entries);
    assert.equal(summary.totalTiffins, 20);
    assert.equal(summary.totalAmount, 2000);
    assert.equal(summary.avgPricePerTiffin, 100);
    assert.equal(summary.activeDays, 2);
    assert.equal(summary.entryCount, 3);
  });

  it("builds a 7-day breakdown for a week and week buckets for a month", () => {
    const entries: TiffinEntry[] = [
      { id: "1", date: "2026-12-01", mealType: "Lunch", tiffinCount: 8, pricePerTiffin: 90, totalAmount: 720 },
      { id: "2", date: "2026-12-15", mealType: "Lunch", tiffinCount: 10, pricePerTiffin: 100, totalAmount: 1000 },
      { id: "3", date: "2026-12-31", mealType: "Snacks", tiffinCount: 6, pricePerTiffin: 50, totalAmount: 300 },
    ];

    const weekDays = buildDailyBreakdown(entries, "2026-12-14", "2026-12-20");
    assert.equal(weekDays.length, 7);
    assert.equal(weekDays[0].dayName, "Mon");
    assert.equal(weekDays[1].date, "2026-12-15");
    assert.equal(weekDays[1].totalTiffins, 10);
    assert.equal(weekDays[1].totalAmount, 1000);
    assert.equal(weekDays[2].totalTiffins, 0);

    const monthWeeks = buildMonthlyWeekBreakdown(entries, "2026-12");
    assert.equal(monthWeeks.length, 5);
    assert.equal(monthWeeks[0].startDate, "2026-12-01");
    assert.equal(monthWeeks[0].endDate, "2026-12-06");
    assert.equal(monthWeeks[0].totalAmount, 720);
    assert.equal(monthWeeks[2].totalAmount, 1000);
    assert.equal(monthWeeks[4].startDate, "2026-12-28");
    assert.equal(monthWeeks[4].endDate, "2026-12-31");
    assert.equal(monthWeeks[4].totalAmount, 300);
  });
});

describe("tiffin API routes", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it("blocks unauthenticated and employee role requests with 403", async () => {
    const resMissing = await tiffinsGET(makeRequest("http://localhost/api/tiffins", "GET"));
    assert.equal(resMissing.status, 403);

    const resEmployee = await tiffinsPOST(
      makeRequest("http://localhost/api/tiffins", "POST", {
        role: "employee",
        userId: "u_emp1",
        body: { date: "2026-12-16", tiffinCount: 5, pricePerTiffin: 100 },
      }),
    );
    assert.equal(resEmployee.status, 403);
  });

  it("creates a day-wise tiffin entry for HR and computes totalAmount cleanly", async () => {
    let capturedDoc: Record<string, unknown> | null = null;
    mock.method(Tiffin, "create", async (doc: Record<string, unknown>) => {
      capturedDoc = doc;
      return doc;
    });

    const req = makeRequest("http://localhost/api/tiffins", "POST", {
      role: "hr",
      userId: "u_hr",
      body: {
        date: "2026-12-16",
        mealType: "Lunch",
        tiffinCount: 12,
        pricePerTiffin: 85.5,
        vendor: "Annapurna Kitchen",
        notes: "Regular office lunch",
      },
    });

    const res = await tiffinsPOST(req);
    assert.equal(res.status, 201);
    const json = await res.json();
    assert.equal(json.success, true);
    const doc = capturedDoc as Record<string, unknown> | null;
    assert.equal(doc?.tiffinCount, 12);
    assert.equal(doc?.pricePerTiffin, 85.5);
    assert.equal(doc?.totalAmount, roundCurrency(12 * 85.5));
    assert.equal(doc?.createdByRole, "hr");
  });

  it("queries date ranges cleanly on GET /api/tiffins", async () => {
    let capturedQuery: Record<string, unknown> | null = null;
    const mockRows = [
      { id: "tif_1", date: "2026-12-16", mealType: "Lunch", tiffinCount: 10, pricePerTiffin: 100, totalAmount: 1000 },
    ];
    mock.method(Tiffin, "find", (query: Record<string, unknown>) => {
      capturedQuery = query;
      return {
        sort: () => ({
          lean: async () => mockRows,
        }),
      };
    });

    const res = await tiffinsGET(
      makeRequest("http://localhost/api/tiffins?fromDate=2026-12-14&toDate=2026-12-20", "GET", {
        role: "hr",
        userId: "u_hr",
      }),
    );
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.success, true);
    assert.equal(json.data.length, 1);
    assert.deepEqual(capturedQuery, { date: { $gte: "2026-12-14", $lte: "2026-12-20" } });
  });

  it("updates and recalculates totalAmount on PATCH and deletes on DELETE", async () => {
    const fakeDoc: Record<string, unknown> & { save: () => Promise<unknown> } = {
      id: "tif_abc",
      date: "2026-12-16",
      mealType: "Lunch",
      vendor: "Old Vendor",
      notes: "",
      tiffinCount: 10,
      pricePerTiffin: 100,
      totalAmount: 1000,
      save: async () => fakeDoc,
    };

    mock.method(Tiffin, "findOne", async () => fakeDoc);
    const patchRes = await tiffinPATCH(
      makeRequest("http://localhost/api/tiffins/tif_abc", "PATCH", {
        role: "hr",
        userId: "u_hr",
        body: { tiffinCount: 15, pricePerTiffin: 110, vendor: "New Vendor" },
      }),
      { params: Promise.resolve({ id: "tif_abc" }) },
    );

    assert.equal(patchRes.status, 200);
    const patchJson = await patchRes.json();
    assert.equal(patchJson.data.tiffinCount, 15);
    assert.equal(patchJson.data.pricePerTiffin, 110);
    assert.equal(patchJson.data.totalAmount, 1650);
    assert.equal(patchJson.data.vendor, "New Vendor");

    mock.method(Tiffin, "findOneAndDelete", () => ({
      lean: async () => null,
    }));
    const missingDel = await tiffinDELETE(
      makeRequest("http://localhost/api/tiffins/tif_missing", "DELETE", {
        role: "admin",
        userId: "u_admin",
      }),
      { params: Promise.resolve({ id: "tif_missing" }) },
    );
    assert.equal(missingDel.status, 404);
  });

  it("supports bulk and range DELETE /api/tiffins for HR/Admin", async () => {
    let capturedFilter: Record<string, unknown> | null = null;
    mock.method(Tiffin, "deleteMany", async (filter: Record<string, unknown>) => {
      capturedFilter = filter;
      return { deletedCount: 2 };
    });

    const idsRes = await tiffinsBulkDELETE(
      makeRequest("http://localhost/api/tiffins", "DELETE", {
        role: "hr",
        userId: "u_hr",
        body: { ids: ["tif_1", "tif_2"] },
      }),
    );
    assert.equal(idsRes.status, 200);
    const idsJson = await idsRes.json();
    assert.equal(idsJson.data.deletedCount, 2);
    assert.deepEqual(capturedFilter, { id: { $in: ["tif_1", "tif_2"] } });

    const rangeRes = await tiffinsBulkDELETE(
      makeRequest("http://localhost/api/tiffins", "DELETE", {
        role: "hr",
        userId: "u_hr",
        body: { fromDate: "2026-12-14", toDate: "2026-12-20" },
      }),
    );
    assert.equal(rangeRes.status, 200);
    assert.deepEqual(capturedFilter, { date: { $gte: "2026-12-14", $lte: "2026-12-20" } });

    const emptyRes = await tiffinsBulkDELETE(
      makeRequest("http://localhost/api/tiffins", "DELETE", {
        role: "hr",
        userId: "u_hr",
        body: {},
      }),
    );
    assert.equal(emptyRes.status, 400);
  });
});
