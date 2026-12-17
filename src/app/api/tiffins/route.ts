import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import connectDB from "@/lib/mongoose";
import { getPayrollActor } from "@/lib/payroll-auth";
import { roundCurrency } from "@/lib/tiffin";
import { Tiffin } from "@/models/Tiffin";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_MEAL_TYPES = new Set(["Lunch", "Dinner", "Breakfast", "Snacks"]);

function requireHrOrAdmin(request: NextRequest) {
  const actor = getPayrollActor(request);
  if (actor.role !== "hr" && actor.role !== "admin") {
    throw new Error("Only HR or Admin can access tiffin records");
  }
  return actor;
}

function getErrorStatus(error: unknown): number {
  const msg = error instanceof Error ? error.message : "";
  if (/Authentication required|Only HR or Admin/.test(msg)) return 403;
  if (/Invalid|required|must be|SyntaxError/i.test(msg) || (error instanceof Error && error.name === "SyntaxError")) {
    return 400;
  }
  return 500;
}

export async function GET(request: NextRequest) {
  try {
    requireHrOrAdmin(request);
    await connectDB();

    const { searchParams } = request.nextUrl;
    const fromDate = searchParams.get("fromDate")?.trim();
    const toDate = searchParams.get("toDate")?.trim();

    if (fromDate && !DATE_RE.test(fromDate)) {
      return handleApiError("Invalid fromDate format (expected YYYY-MM-DD)", 400);
    }
    if (toDate && !DATE_RE.test(toDate)) {
      return handleApiError("Invalid toDate format (expected YYYY-MM-DD)", 400);
    }

    const query: Record<string, unknown> = {};
    if (fromDate || toDate) {
      const range: Record<string, string> = {};
      if (fromDate) range.$gte = fromDate;
      if (toDate) range.$lte = toDate;
      query.date = range;
    }

    const entries = await Tiffin.find(query).sort({ date: -1, createdAt: -1 }).lean();
    return apiSuccess(entries);
  } catch (error: unknown) {
    return handleApiError(error, getErrorStatus(error));
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = requireHrOrAdmin(request);
    await connectDB();

    const body = await request.json();
    const date = typeof body?.date === "string" ? body.date.trim() : "";
    if (!DATE_RE.test(date)) {
      return handleApiError("Valid date (YYYY-MM-DD) is required", 400);
    }

    const tiffinCount = Number(body?.tiffinCount);
    if (!Number.isInteger(tiffinCount) || tiffinCount < 1 || tiffinCount > 10000) {
      return handleApiError("tiffinCount must be a whole number of at least 1", 400);
    }

    const pricePerTiffin = Number(body?.pricePerTiffin);
    if (!Number.isFinite(pricePerTiffin) || pricePerTiffin < 0 || pricePerTiffin > 100000) {
      return handleApiError("pricePerTiffin must be a non-negative number", 400);
    }

    const rawMealType = typeof body?.mealType === "string" ? body.mealType.trim() : "Lunch";
    const mealType = ALLOWED_MEAL_TYPES.has(rawMealType) ? rawMealType : "Lunch";
    const vendor = typeof body?.vendor === "string" ? body.vendor.trim().slice(0, 120) : "";
    const notes = typeof body?.notes === "string" ? body.notes.trim().slice(0, 300) : "";

    const roundedPrice = roundCurrency(pricePerTiffin);
    const totalAmount = roundCurrency(tiffinCount * roundedPrice);

    const created = await Tiffin.create({
      id: `tif_${randomUUID()}`,
      date,
      mealType,
      vendor,
      notes,
      tiffinCount,
      pricePerTiffin: roundedPrice,
      totalAmount,
      createdBy: actor.id,
      createdByRole: actor.role,
    });

    return apiSuccess(created, 201);
  } catch (error: unknown) {
    return handleApiError(error, getErrorStatus(error));
  }
}

export async function DELETE(request: NextRequest) {
  try {
    requireHrOrAdmin(request);
    await connectDB();

    const { searchParams } = request.nextUrl;
    let body: { ids?: unknown; date?: unknown; fromDate?: unknown; toDate?: unknown } = {};
    try {
      const text = await request.text();
      if (text.trim()) {
        body = JSON.parse(text);
      }
    } catch {
      return handleApiError("Invalid JSON request body", 400);
    }

    const ids = Array.isArray(body?.ids)
      ? body.ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
      : [];
    const date = typeof body?.date === "string" ? body.date.trim() : searchParams.get("date")?.trim();
    const fromDate =
      typeof body?.fromDate === "string" ? body.fromDate.trim() : searchParams.get("fromDate")?.trim();
    const toDate =
      typeof body?.toDate === "string" ? body.toDate.trim() : searchParams.get("toDate")?.trim();

    if (ids.length > 0) {
      const result = await Tiffin.deleteMany({ id: { $in: ids } });
      return apiSuccess({ deletedCount: result.deletedCount ?? 0 });
    }

    if (date) {
      if (!DATE_RE.test(date)) {
        return handleApiError("Invalid date format (expected YYYY-MM-DD)", 400);
      }
      const result = await Tiffin.deleteMany({ date });
      return apiSuccess({ deletedCount: result.deletedCount ?? 0 });
    }

    if (fromDate && toDate) {
      if (!DATE_RE.test(fromDate) || !DATE_RE.test(toDate)) {
        return handleApiError("Invalid fromDate or toDate format (expected YYYY-MM-DD)", 400);
      }
      const result = await Tiffin.deleteMany({ date: { $gte: fromDate, $lte: toDate } });
      return apiSuccess({ deletedCount: result.deletedCount ?? 0 });
    }

    return handleApiError("Provide ids, date, or fromDate & toDate to delete", 400);
  } catch (error: unknown) {
    return handleApiError(error, getErrorStatus(error));
  }
}
