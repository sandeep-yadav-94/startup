import { Router } from "express";
import {
  getDashboardOverview,
  getOrderDetails,
  getQuickSettlementLookup,
  getVerificationOverview,
  recordQuickSettlement,
  updateBusinessVerification,
  updateRiderVerification,
} from "../controllers/admin.js";
import { isAdmin } from "../middlewares/isAdmin.js";

const router = Router();

router.use(isAdmin);
router.get("/dashboard", getDashboardOverview);
router.get("/settlements/lookup", getQuickSettlementLookup);
router.post("/settlements/quick", recordQuickSettlement);
router.get("/orders/:id", getOrderDetails);
router.get("/verification", getVerificationOverview);
router.patch("/businesses/:id/verification", updateBusinessVerification);
router.patch("/riders/:id/verification", updateRiderVerification);

export default router;
