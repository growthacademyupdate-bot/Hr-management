import mongoose from "mongoose";

const InstallmentSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    receiptNumber: { type: String, required: true },
    receiptDate: { type: String, required: true },
    paymentMode: { type: String, required: true },
    referenceNumber: { type: String, default: "" },
    amountPaise: { type: Number, required: true, min: 1 },
    gstPaise: { type: Number, required: true, min: 0 },
    cgstPaise: { type: Number, required: true, min: 0 },
    sgstPaise: { type: Number, required: true, min: 0 },
    totalReceivedPaise: { type: Number, required: true, min: 1 },
    paymentNote: { type: String, default: "" },
  },
  { timestamps: true, _id: false },
);

const PaymentReceiptSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    createdBy: { type: String, required: true, index: true },
    customerName: { type: String, required: true },
    contactPerson: { type: String, required: true },
    customerAddress: { type: String, required: true },
    customerMobile: { type: String, required: true },
    baseAmountPaise: { type: Number, min: 1 },
    totalGstPaise: { type: Number, min: 0 },
    dealAmountPaise: { type: Number, required: true, min: 1 },
    gstPercent: { type: Number, required: true, enum: [0, 5, 12, 18, 28] },
    payments: { type: [InstallmentSchema], default: [] },
  },
  { timestamps: true, optimisticConcurrency: true },
);

PaymentReceiptSchema.index({ customerName: 1, createdAt: -1 });

delete mongoose.models.PaymentReceipt;
export const PaymentReceipt =
  mongoose.models.PaymentReceipt || mongoose.model("PaymentReceipt", PaymentReceiptSchema);
