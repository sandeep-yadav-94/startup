import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import http from "http";
import mongoose from "mongoose";
import { initSocket } from "./socket.js";
import internalRoute from "./routes/internal.js";
import pushRoute from "./routes/push.js";

dotenv.config();


const app = express();

app.use(cors());
app.use(express.json());

app.use("/api/v1/internal", internalRoute);
app.use("/api/v1/push", pushRoute);


const server = http.createServer(app);

initSocket(server);

server.listen(process.env.PORT, () => {
  console.log(`Real-time server is running on port ${process.env.PORT}`);
});

const connectPushStore = async () => {
  const mongoUri = process.env.MONGO_URI;
  if (mongoUri) {
    try {
      await mongoose.connect(mongoUri, { dbName: "startup" });
      console.log("Push subscription database connected");
    } catch (error) {
      console.error("Could not connect push subscription database; realtime sockets will continue without Web Push:", error);
    }
  } else {
    console.warn("MONGO_URI is not configured; realtime sockets will continue without persistent Web Push subscriptions.");
  }
};

void connectPushStore();