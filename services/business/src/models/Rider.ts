import mongoose, { Schema, type Document } from "mongoose";

interface ICodRider extends Document {
  userId: string;
  isAvailble: boolean;
  isBusy: boolean;
  isVerified: boolean;
  cashHeld: number;
  codEarningsDue: number;
  cashFrozen: boolean;
}

const schema = new Schema<ICodRider>(
  {
    userId: { type: String, required: true, unique: true },
    isAvailble: { type: Boolean, default: false },
    isBusy: { type: Boolean, default: false },
    isVerified: { type: Boolean, default: false },
    cashHeld: { type: Number, default: 0, min: 0 },
    codEarningsDue: { type: Number, default: 0, min: 0 },
    cashFrozen: { type: Boolean, default: false },
  },
  { strict: false },
);

export default mongoose.model<ICodRider>("CodRider", schema, "riders");
