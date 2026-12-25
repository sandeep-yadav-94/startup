import mongoose, { Schema, type Document } from "mongoose";

export interface ISettlement extends Document {
    entityType: "merchant" | "rider";
    entityId: string;
    amount: number;
    reference: string;
    settlementMethod?: "cash_via_captain" | "bank_transfer" | "upi";
    settledBy: string;
    settledAt: Date;
}

const schema = new Schema<ISettlement>({
    entityType: {
        type: String,
        enum: ["merchant", "rider"],
        required: true,
    },
    entityId: { type: String, required: true },
    amount: { type: Number, required: true, min: 0 },
    reference: { type: String, required: true, trim: true },
    settlementMethod: {
        type: String,
        enum: ["cash_via_captain", "bank_transfer", "upi"],
        default: "cash_via_captain",
    },
    settledBy: { type: String, required: true },
    settledAt: { type: Date, required: true, default: Date.now },
});

schema.index(
    { entityType: 1, entityId: 1, settledAt: -1 },
);

export default mongoose.model<ISettlement>("Settlement", schema);
