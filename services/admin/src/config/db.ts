import mongoose from "mongoose";
import { Settlement } from "../models/entities.js";

const LEGACY_SETTLEMENT_INDEX = "entityType_1_entityId_1_periodStart_1_periodEnd_1";

const connectDB = async () => {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error("MONGO_URI is missing. Configure services/admin/.env.");
  }

  await mongoose.connect(mongoUri, { dbName: "startup" });
  const database = mongoose.connection.db;
  if (database) {
    const collections = await database
      .listCollections({ name: Settlement.collection.collectionName }, { nameOnly: true })
      .toArray();
    if (collections.length > 0) {
      const indexes = await Settlement.collection.indexes();
      if (indexes.some((index) => index.name === LEGACY_SETTLEMENT_INDEX)) {
        await Settlement.collection.dropIndex(LEGACY_SETTLEMENT_INDEX);
        console.log("Removed the legacy one-settlement-per-window index");
      }
    }
  }
  console.log("Admin service connected to MongoDB");
};

export default connectDB;
