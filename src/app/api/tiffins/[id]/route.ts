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
    throw new Error("Only HR or Admin can modify tiffin records");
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

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    requireHrOrAdmin(request);
    await connectDB();

    const { id } = await params;
    const existing = await Tiffin.findOne({ id });
    if (!existing) {
      return handleApiError("Tiffin entry not found", 404);
    }

    const body = await request.json();

    if (body?.date !== undefined) {
      const nextDate = typeof body.date === "string" ? body.date.trim() : "";
      if (!DATE_RE.test(nextDate)) {
        return handleApiError("Valid date (YYYY-MM-DD) is required", 400);
      }
      existing.date = nextDate;
    }

    if (body?.mealType !== undefined) {
      const rawMeal = typeof body.mealType === "string" ? body.mealType.trim() : "";
      if (!ALLOWED_MEAL_TYPES.has(rawMeal)) {
        return handleApiError("Invalid mealType", 400);
      }
      existing.mealType = rawMeal;
    }

    if (body?.vendor !== undefined) {
      existing.vendor = typeof body.vendor === "string" ? body.vendor.trim().slice(0, 120) : "";
    }

    if (body?.notes !== undefined) {
      existing.notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 300) : "";
    }

    let nextCount = Number(existing.tiffinCount);
    if (body?.tiffinCount !== undefined) {
      nextCount = Number(body.tiffinCount);
      if (!Number.isInteger(nextCount) || nextCount < 1 || nextCount > 10000) {
        return handleApiError("tiffinCount must be a whole number of at least 1", 400);
      }
      existing.tiffinCount = nextCount;
    }

    let nextPrice = Number(existing.pricePerTiffin);
    if (body?.pricePerTiffin !== undefined) {
      nextPrice = Number(body.pricePerTiffin);
      if (!Number.isFinite(nextPrice) || nextPrice < 0 || nextPrice > 100000) {
        return handleApiError("pricePerTiffin must be a non-negative number", 400);
      }
      nextPrice = roundCurrency(nextPrice);
      existing.pricePerTiffin = nextPrice;
    }

    existing.totalAmount = roundCurrency(nextCount * nextPrice);
    await existing.save();

    return apiSuccess(existing);
  } catch (error: unknown) {
    return handleApiError(error, getErrorStatus(error));
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    requireHrOrAdmin(request);
    await connectDB();

    const { id } = await params;
    const deleted = await Tiffin.findOneAndDelete({ id }).lean();
    if (!deleted) {
      return handleApiError("Tiffin entry not found", 404);
    }

    return apiSuccess({ id });
  } catch (error: unknown) {
    return handleApiError(error, getErrorStatus(error));
  }
}
