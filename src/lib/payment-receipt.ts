export const GST_RATES = [0, 5, 12, 18, 28] as const;

export type PaymentInstallment = {
  id: string;
  receiptNumber: string;
  receiptDate: string;
  paymentMode: string;
  referenceNumber: string;
  amountPaise: number;
  gstPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  totalReceivedPaise: number;
  paymentNote: string;
  createdAt?: string;
  updatedAt?: string;
};

export type PaymentReceiptRecord = {
  id: string;
  createdBy: string;
  customerName: string;
  contactPerson: string;
  customerAddress: string;
  customerMobile: string;
  baseAmountPaise?: number;
  totalGstPaise?: number;
  dealAmountPaise: number;
  gstPercent: number;
  payments: PaymentInstallment[];
  createdAt?: string;
  updatedAt?: string;
};

export type ReceiptSummary = {
  baseAmountPaise: number;
  totalGstPaise: number;
  dealAmountPaise: number;
  amountReceivedPaise: number;
  gstChargedPaise: number;
  totalReceivedPaise: number;
  balancePaise: number;
};

export class PaymentReceiptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentReceiptError";
  }
}

export function requiredReceiptText(value: unknown, label: string): string {
  const text = String(value ?? "").trim();
  if (!text) throw new PaymentReceiptError(`${label} is required`);
  return text;
}

export function validateReceiptDate(value: unknown): string {
  const date = requiredReceiptText(value, "Receipt date");
  const parsedDate = new Date(`${date}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== date
  ) {
    throw new PaymentReceiptError("Receipt date must be a valid date in YYYY-MM-DD format");
  }
  return date;
}

export function parseRupeesToPaise(value: unknown, label: string): number {
  const text = String(value ?? "").trim();
  const match = text.match(/^(\d+)(?:\.(\d{0,2}))?$/);
  if (!match)
    throw new PaymentReceiptError(`${label} must be a valid amount with up to 2 decimal places`);

  const rupees = Number(match[1]);
  const paise = rupees * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  if (!Number.isSafeInteger(paise)) throw new PaymentReceiptError(`${label} is too large`);
  return paise;
}

export function validateGstRate(value: unknown): number {
  const rate = Number(value);
  if (!GST_RATES.includes(rate as (typeof GST_RATES)[number])) {
    throw new PaymentReceiptError("GST rate must be 0%, 5%, 12%, 18%, or 28%");
  }
  return rate;
}

export function buildPaymentInstallment(
  body: Record<string, unknown>,
  id: string,
): PaymentInstallment {
  return {
    id,
    receiptNumber: requiredReceiptText(body.receiptNumber, "Receipt number"),
    receiptDate: validateReceiptDate(body.receiptDate),
    paymentMode: requiredReceiptText(body.paymentMode, "Payment mode"),
    referenceNumber: String(body.referenceNumber ?? "").trim(),
    amountPaise: parseRupeesToPaise(body.amount, "Payment amount"),
    gstPaise: 0,
    cgstPaise: 0,
    sgstPaise: 0,
    totalReceivedPaise: 0,
    paymentNote: String(body.paymentNote ?? "").trim(),
  };
}

export function calculateGstPaise(baseAmountPaise: number, gstPercent: number): number {
  validateGstRate(gstPercent);
  const gstPaise =
    Math.floor(baseAmountPaise / 100) * gstPercent +
    Math.round(((baseAmountPaise % 100) * gstPercent) / 100);
  if (!Number.isSafeInteger(gstPaise)) {
    throw new PaymentReceiptError("GST amount is too large");
  }
  return gstPaise;
}

export function resolveDealAmounts(
  dealAmountPaise: number,
  gstPercent: number,
  baseAmountPaise?: number,
  totalGstPaise?: number,
): { baseAmountPaise: number; totalGstPaise: number; dealAmountPaise: number } {
  validateGstRate(gstPercent);
  if (
    typeof baseAmountPaise === "number" &&
    Number.isSafeInteger(baseAmountPaise) &&
    baseAmountPaise > 0
  ) {
    const resolvedGst =
      typeof totalGstPaise === "number" && Number.isSafeInteger(totalGstPaise) && totalGstPaise >= 0
        ? totalGstPaise
        : calculateGstPaise(baseAmountPaise, gstPercent);
    const totalDeal = baseAmountPaise + resolvedGst;
    if (!Number.isSafeInteger(totalDeal)) {
      throw new PaymentReceiptError("Total deal amount is too large");
    }
    return {
      baseAmountPaise,
      totalGstPaise: resolvedGst,
      dealAmountPaise: totalDeal,
    };
  }
  const derivedBase = Math.round((dealAmountPaise * 100) / (100 + gstPercent));
  const derivedGst = Math.max(0, dealAmountPaise - derivedBase);
  return {
    baseAmountPaise: derivedBase,
    totalGstPaise: derivedGst,
    dealAmountPaise,
  };
}

export function calculateInstallments(
  dealAmountPaise: number,
  gstPercent: number,
  payments: PaymentInstallment[],
  totalGstPaise?: number,
): PaymentInstallment[] {
  if (!Number.isSafeInteger(dealAmountPaise) || dealAmountPaise <= 0) {
    throw new PaymentReceiptError("Total deal amount must be greater than zero");
  }
  validateGstRate(gstPercent);
  const dealGstPaise =
    typeof totalGstPaise === "number" && Number.isSafeInteger(totalGstPaise) && totalGstPaise >= 0
      ? totalGstPaise
      : resolveDealAmounts(dealAmountPaise, gstPercent).totalGstPaise;

  const calculated = payments.map((payment, index) => {
    const amountPaise = payment.amountPaise;
    if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
      throw new PaymentReceiptError("Every installment amount must be greater than zero");
    }

    // GST is calculated once on the complete deal amount and accounted for on the 1st installment only.
    const gstPaise = index === 0 ? dealGstPaise : 0;
    const cgstPaise = Math.floor(gstPaise / 2);
    const sgstPaise = gstPaise - cgstPaise;
    const total = amountPaise;
    if (!Number.isSafeInteger(gstPaise) || !Number.isSafeInteger(total)) {
      throw new PaymentReceiptError("Payment amount is too large");
    }

    return {
      ...payment,
      gstPaise,
      cgstPaise,
      sgstPaise,
      totalReceivedPaise: total,
    };
  });
  return calculated;
}

export function assertPaymentsWithinDeal(
  dealAmountPaise: number,
  payments: PaymentInstallment[],
): void {
  if (summarizePayments(dealAmountPaise, payments).balancePaise < 0) {
    throw new PaymentReceiptError("Total payments cannot exceed the total deal amount");
  }
}

export function summarizePayments(
  dealAmountPaise: number,
  payments: PaymentInstallment[],
  baseAmountPaise = 0,
  totalGstPaise = 0,
): ReceiptSummary {
  const totalReceivedPaise = payments.reduce((sum, payment) => sum + payment.totalReceivedPaise, 0);
  const gstChargedPaise = payments.reduce((sum, payment) => sum + payment.gstPaise, 0);
  return {
    baseAmountPaise,
    totalGstPaise,
    dealAmountPaise,
    amountReceivedPaise: payments.reduce((sum, payment) => sum + payment.amountPaise, 0),
    gstChargedPaise,
    totalReceivedPaise,
    balancePaise: dealAmountPaise - totalReceivedPaise,
  };
}

export function formatReceiptAmount(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}
