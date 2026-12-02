import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import connectDB from "@/lib/mongoose";
import { getPayrollActor } from "@/lib/payroll-auth";
import {
  assertPaymentsWithinDeal,
  buildPaymentInstallment,
  calculateGstPaise,
  calculateInstallments,
  parseRupeesToPaise,
  PaymentReceiptError,
  requiredReceiptText,
  resolveDealAmounts,
  summarizePayments,
  validateGstRate,
  type PaymentInstallment,
} from "@/lib/payment-receipt";
import { PaymentReceipt } from "@/models/PaymentReceipt";

function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "Payment receipt request failed";
  const status = /Authentication required/.test(message)
    ? 403
    : /E11000/.test(message) || (error instanceof Error && error.name === "VersionError")
      ? 409
      : error instanceof PaymentReceiptError ||
        error instanceof SyntaxError ||
        (error instanceof Error && error.name === "ValidationError")
        ? 400
        : 500;
  return NextResponse.json({ success: false, error: message }, { status });
}

export async function GET(request: NextRequest) {
  try {
    await connectDB();
    const actor = getPayrollActor(request);
    if (actor.role !== "admin" && actor.role !== "employee") {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }
    const query = actor.role === "employee" ? { createdBy: actor.id } : {};
    const receipts = await PaymentReceipt.find(query).sort({ updatedAt: -1 }).lean();
    const normalizedReceipts = receipts.map((receipt) => {
      const deal = resolveDealAmounts(
        receipt.dealAmountPaise,
        receipt.gstPercent,
        receipt.baseAmountPaise,
        receipt.totalGstPaise,
      );
      const payments = calculateInstallments(
        deal.dealAmountPaise,
        receipt.gstPercent,
        receipt.payments as PaymentInstallment[],
        deal.totalGstPaise,
      );
      return {
        ...receipt,
        baseAmountPaise: deal.baseAmountPaise,
        totalGstPaise: deal.totalGstPaise,
        dealAmountPaise: deal.dealAmountPaise,
        payments,
      };
    });
    const summary = normalizedReceipts.reduce(
      (totals, receipt) => {
        const dealSummary = summarizePayments(
          receipt.dealAmountPaise,
          receipt.payments,
          receipt.baseAmountPaise,
          receipt.totalGstPaise,
        );
        totals.baseAmountPaise += dealSummary.baseAmountPaise;
        totals.totalGstPaise += dealSummary.totalGstPaise;
        totals.dealAmountPaise += dealSummary.dealAmountPaise;
        totals.amountReceivedPaise += dealSummary.amountReceivedPaise;
        totals.gstChargedPaise += dealSummary.gstChargedPaise;
        totals.totalReceivedPaise += dealSummary.totalReceivedPaise;
        totals.balancePaise += dealSummary.balancePaise;
        return totals;
      },
      {
        baseAmountPaise: 0,
        totalGstPaise: 0,
        dealAmountPaise: 0,
        amountReceivedPaise: 0,
        gstChargedPaise: 0,
        totalReceivedPaise: 0,
        balancePaise: 0,
      },
    );
    return NextResponse.json({ success: true, data: { receipts: normalizedReceipts, summary } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    await connectDB();
    const actor = getPayrollActor(request);
    if (actor.role !== "admin" && actor.role !== "employee") {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const body = (await request.json()) as Record<string, unknown>;
    const gstPercent = validateGstRate(body.gstPercent);
    let baseAmountPaise: number;
    let totalGstPaise: number;
    let dealAmountPaise: number;

    if (body.baseAmount !== undefined && String(body.baseAmount).trim() !== "") {
      baseAmountPaise = parseRupeesToPaise(body.baseAmount, "Base amount");
      if (baseAmountPaise <= 0)
        throw new PaymentReceiptError("Base amount must be greater than zero");
      totalGstPaise = calculateGstPaise(baseAmountPaise, gstPercent);
      dealAmountPaise = baseAmountPaise + totalGstPaise;
    } else {
      const rawDealAmount = parseRupeesToPaise(body.dealAmount, "Total deal amount");
      if (rawDealAmount <= 0)
        throw new PaymentReceiptError("Total deal amount must be greater than zero");
      const resolved = resolveDealAmounts(rawDealAmount, gstPercent);
      baseAmountPaise = resolved.baseAmountPaise;
      totalGstPaise = resolved.totalGstPaise;
      dealAmountPaise = resolved.dealAmountPaise;
    }

    const payment = buildPaymentInstallment(body, randomUUID());
    const payments = calculateInstallments(dealAmountPaise, gstPercent, [payment], totalGstPaise);
    assertPaymentsWithinDeal(dealAmountPaise, payments);

    const receipt = new PaymentReceipt({
      id: randomUUID(),
      createdBy: actor.id,
      customerName: requiredReceiptText(body.customerName, "Customer name"),
      contactPerson: requiredReceiptText(body.contactPerson, "Contact person"),
      customerAddress: requiredReceiptText(body.customerAddress, "Customer address"),
      customerMobile: requiredReceiptText(body.customerMobile, "Mobile number"),
      baseAmountPaise,
      totalGstPaise,
      dealAmountPaise,
      gstPercent,
      payments,
    });
    await receipt.save();
    return NextResponse.json({ success: true, data: receipt }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
