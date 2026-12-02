import { NextRequest, NextResponse } from "next/server";
import connectDB from "@/lib/mongoose";
import { getPayrollActor } from "@/lib/payroll-auth";
import {
  assertPaymentsWithinDeal,
  buildPaymentInstallment,
  calculateInstallments,
  PaymentReceiptError,
  resolveDealAmounts,
  type PaymentInstallment,
} from "@/lib/payment-receipt";
import { PaymentReceipt } from "@/models/PaymentReceipt";

function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "Payment update failed";
  const status = /Authentication required/.test(message)
    ? 403
    : error instanceof Error && error.name === "VersionError"
      ? 409
      : error instanceof PaymentReceiptError ||
        error instanceof SyntaxError ||
        (error instanceof Error && error.name === "ValidationError")
        ? 400
        : 500;
  return NextResponse.json({ success: false, error: message }, { status });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; paymentId: string }> },
) {
  try {
    await connectDB();
    const actor = getPayrollActor(request);
    if (actor.role !== "admin" && actor.role !== "employee") {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }
    const { id, paymentId } = await params;
    const receipt = await PaymentReceipt.findOne({ id });
    if (!receipt)
      return NextResponse.json({ success: false, error: "Deal not found" }, { status: 404 });
    if (actor.role === "employee" && receipt.createdBy !== actor.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const body = (await request.json()) as Record<string, unknown>;
    const currentPayments = (
      receipt.get("payments") as Array<{ toObject(): PaymentInstallment }>
    ).map((entry) => entry.toObject());
    const index = currentPayments.findIndex((payment) => payment.id === paymentId);
    if (index < 0)
      return NextResponse.json({ success: false, error: "Installment not found" }, { status: 404 });

    currentPayments[index] = {
      ...buildPaymentInstallment(body, paymentId),
      createdAt: currentPayments[index].createdAt,
      updatedAt: new Date().toISOString(),
    };
    const deal = resolveDealAmounts(
      receipt.dealAmountPaise,
      receipt.gstPercent,
      receipt.baseAmountPaise,
      receipt.totalGstPaise,
    );
    const updatedPayments = calculateInstallments(
      deal.dealAmountPaise,
      receipt.gstPercent,
      currentPayments,
      deal.totalGstPaise,
    );
    assertPaymentsWithinDeal(deal.dealAmountPaise, updatedPayments);
    receipt.baseAmountPaise = deal.baseAmountPaise;
    receipt.totalGstPaise = deal.totalGstPaise;
    receipt.payments = updatedPayments as typeof receipt.payments;
    await receipt.save();
    return NextResponse.json({ success: true, data: receipt });
  } catch (error) {
    return errorResponse(error);
  }
}
