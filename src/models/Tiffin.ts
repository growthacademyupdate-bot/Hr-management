import mongoose from "mongoose";

const TiffinSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    date: { type: String, required: true }, // YYYY-MM-DD
    mealType: { type: String, default: "Lunch" }, // Lunch | Dinner | Breakfast | Snacks
    vendor: { type: String, default: "" },
    notes: { type: String, default: "" },
    tiffinCount: { type: Number, required: true, min: 1 },
    pricePerTiffin: { type: Number, required: true, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    createdBy: { type: String, default: "u_hr" },
    createdByRole: { type: String, default: "hr" },
  },
  { timestamps: true },
);

TiffinSchema.index({ date: -1 });

export const Tiffin = mongoose.models.Tiffin || mongoose.model("Tiffin", TiffinSchema);
