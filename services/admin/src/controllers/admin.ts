import type { Request, Response } from "express";
import mongoose from "mongoose";
import type { AdminRequest } from "../middlewares/isAdmin.js";
import TryCatch from "../middlewares/trycatch.js";
import { Business, CodRemittance, Order, Rider, Settlement, User } from "../models/entities.js";

const roundMoney = (amount: number) =>
  Math.round((amount + Number.EPSILON) * 100) / 100;

const hasBankPayoutDetails = (profile: { accountNumber?: string; ifscCode?: string }) =>
  Boolean(profile.accountNumber && profile.ifscCode);

const hasUpiPayoutDetails = (profile: { upiId?: string; upiQrCode?: string }) =>
  Boolean(profile.upiId || profile.upiQrCode);

const maskSensitiveValue = (value: string | number | null | undefined) => {
  if (value === undefined || value === null || value === "") return value;
  const text = String(value);
  return text.length <= 4
    ? "•".repeat(text.length)
    : `${"•".repeat(text.length - 4)}${text.slice(-4)}`;
};

const getStatusFilter = (status: unknown): boolean | undefined => {
  if (status === "pending") return false;
  if (status === "verified") return true;
  return undefined;
};

export const getDashboardOverview = TryCatch(async (req: Request, res: Response) => {
  const rawDays = req.query.days;
  const days = rawDays === undefined ? 7 : Number(rawDays);
  if (![7, 30, 90].includes(days)) {
    return res.status(400).json({ message: "Days must be 7, 30 or 90" });
  }

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const periodStart = new Date(today);
  periodStart.setUTCDate(periodStart.getUTCDate() - days + 1);
  const previousStart = new Date(periodStart);
  previousStart.setUTCDate(previousStart.getUTCDate() - days);

  const [orderOverview, totalUsers, customers, newUsers, totalBusinesses, totalRiders] =
    await Promise.all([
      Order.aggregate<{
        lifetime: Array<{ orders: number; paidOrders: number; grossSales: number; platformEarnings: number }>;
        period: Array<{ orders: number; paidOrders: number; grossSales: number; platformEarnings: number; pendingPayments: number; canceledOrders: number }>;
        previous: Array<{ grossSales: number; platformEarnings: number }>;
        trends: Array<{ date: string; orders: number; sales: number; earnings: number }>;
        recentOrders: Array<{ id: string; businessName: string; customerName: string; totalAmount: number; paymentStatus: string; status: string; createdAt: Date }>;
        topBusinesses: Array<{ name: string; orders: number; revenue: number }>;
      }>([
        {
          $facet: {
            lifetime: [
              { $group: {
                _id: null,
                orders: { $sum: 1 },
                paidOrders: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] } },
                grossSales: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0] } },
                platformEarnings: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$platformFee", 0] } },
              } },
            ],
            period: [
              { $match: { createdAt: { $gte: periodStart } } },
              { $group: {
                _id: null,
                orders: { $sum: 1 },
                paidOrders: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] } },
                grossSales: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0] } },
                platformEarnings: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$platformFee", 0] } },
                pendingPayments: { $sum: { $cond: [{ $eq: ["$paymentStatus", "pending"] }, 1, 0] } },
                canceledOrders: { $sum: { $cond: [{ $eq: ["$status", "canceled"] }, 1, 0] } },
              } },
            ],
            previous: [
              { $match: { createdAt: { $gte: previousStart, $lt: periodStart } } },
              { $group: {
                _id: null,
                grossSales: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0] } },
                platformEarnings: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$platformFee", 0] } },
              } },
            ],
            trends: [
              { $match: { createdAt: { $gte: periodStart } } },
              { $group: {
                _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
                orders: { $sum: 1 },
                sales: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0] } },
                earnings: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$platformFee", 0] } },
              } },
              { $sort: { _id: 1 } },
              { $project: { _id: 0, date: "$_id", orders: 1, sales: 1, earnings: 1 } },
            ],
            recentOrders: [
              { $sort: { createdAt: -1 } },
              { $limit: 6 },
              { $project: {
                _id: 0,
                id: { $toString: "$_id" },
                businessName: 1,
                customerName: 1,
                totalAmount: 1,
                paymentStatus: 1,
                status: 1,
                createdAt: 1,
              } },
            ],
            topBusinesses: [
              { $match: { paymentStatus: "paid" } },
              { $group: {
                _id: "$businessName",
                orders: { $sum: 1 },
                revenue: { $sum: "$totalAmount" },
              } },
              { $sort: { revenue: -1 } },
              { $limit: 5 },
              { $project: { _id: 0, name: "$_id", orders: 1, revenue: 1 } },
            ],
          },
        },
      ]),
      User.countDocuments(),
      User.countDocuments({ role: "customer" }),
      User.countDocuments({ createdAt: { $gte: periodStart } }),
      Business.countDocuments(),
      Rider.countDocuments(),
    ]);

  const result = orderOverview[0];
  const lifetime = result?.lifetime[0];
  const period = result?.period[0];
  const previous = result?.previous[0];
  const trendsByDate = new Map((result?.trends ?? []).map((day) => [day.date, day]));
  const trends = Array.from({ length: days }, (_, index) => {
    const date = new Date(periodStart);
    date.setUTCDate(date.getUTCDate() + index);
    const key = date.toISOString().slice(0, 10);
    return trendsByDate.get(key) ?? { date: key, orders: 0, sales: 0, earnings: 0 };
  });

  return res.json({
    rangeDays: days,
    summary: {
      orders: lifetime?.orders ?? 0,
      paidOrders: lifetime?.paidOrders ?? 0,
      grossSales: lifetime?.grossSales ?? 0,
      platformEarnings: lifetime?.platformEarnings ?? 0,
      users: totalUsers,
      customers,
      newUsers,
      businesses: totalBusinesses,
      riders: totalRiders,
    },
    performance: {
      orders: period?.orders ?? 0,
      paidOrders: period?.paidOrders ?? 0,
      grossSales: period?.grossSales ?? 0,
      platformEarnings: period?.platformEarnings ?? 0,
      pendingPayments: period?.pendingPayments ?? 0,
      canceledOrders: period?.canceledOrders ?? 0,
      previousGrossSales: previous?.grossSales ?? 0,
      previousPlatformEarnings: previous?.platformEarnings ?? 0,
    },
    trends,
    topBusinesses: result?.topBusinesses ?? [],
    recentOrders: result?.recentOrders ?? [],
  });
});

export const getOrderDetails = TryCatch(async (req: Request, res: Response) => {
  const rawId = req.params.id;
  const id = typeof rawId === "string"
    ? rawId.trim().replace(/^order\s*/i, "").replace(/^#/, "").toLowerCase()
    : "";
  if (!id || !/^[0-9a-f]{6,24}$/.test(id)) {
    return res.status(400).json({ message: "Enter a full order ID or at least its last 6 hexadecimal characters" });
  }

  const revealSensitive = req.query.revealSensitive === "true";
  let orderId = id;
  if (id.length < 24) {
    const matches = await Order.aggregate<{ _id: mongoose.Types.ObjectId }>([
      {
        $match: {
          $expr: {
            $regexMatch: {
              input: { $toString: "$_id" },
              regex: `${id}$`,
              options: "i",
            },
          },
        },
      },
      { $limit: 2 },
      { $project: { _id: 1 } },
    ]);

    if (matches.length === 0) {
      return res.status(404).json({ message: "No order matches that ID" });
    }
    if (matches.length > 1) {
      return res.status(409).json({
        message: "More than one order matches those characters. Enter the full 24-character order ID.",
      });
    }
    orderId = matches[0]!._id.toString();
  }

  const order = await Order.findById(orderId).lean();
  if (!order) {
    return res.status(404).json({ message: "Order not found" });
  }

  res.set("Cache-Control", "no-store, private");

  const [customer, business, rider] = await Promise.all([
    mongoose.isValidObjectId(order.userId)
      ? User.findById(order.userId).select("name email image role createdAt updatedAt").lean()
      : null,
    mongoose.isValidObjectId(order.businessId)
      ? Business.findById(order.businessId)
          .select("name description image ownerId phone isVerified isOpen autoLocation createdAt updatedAt")
          .lean()
      : null,
    order.riderId && mongoose.isValidObjectId(order.riderId)
      ? Rider.findById(order.riderId)
          .select("userId picture phoneNumber riderType addharNumber drivingLicenseNumber idProofFront idProofBack accountNumber ifscCode upiId upiQrCode isVerified isAvailble isBusy lastActiveAt createdAt updatedAt")
          .lean()
      : order.riderUserId
        ? Rider.findOne({ userId: order.riderUserId })
            .select("userId picture phoneNumber riderType addharNumber drivingLicenseNumber idProofFront idProofBack accountNumber ifscCode upiId upiQrCode isVerified isAvailble isBusy lastActiveAt createdAt updatedAt")
            .lean()
        : null,
  ]);

  const businessOwner = business?.ownerId && mongoose.isValidObjectId(business.ownerId)
    ? await User.findById(business.ownerId).select("name email image role createdAt updatedAt").lean()
    : null;
  const riderUserId = order.riderUserId || rider?.userId;
  const riderUser = riderUserId && mongoose.isValidObjectId(riderUserId)
    ? await User.findById(riderUserId).select("name email image role createdAt updatedAt").lean()
    : null;

  return res.json({
    order: {
      id: order._id.toString(),
      userId: order.userId,
      customerName: order.customerName,
      businessId: order.businessId,
      businessName: order.businessName,
      riderId: order.riderId,
      riderUserId: order.riderUserId,
      riderPhone: revealSensitive ? order.riderPhone : maskSensitiveValue(order.riderPhone),
      riderName: order.riderName,
      distance: order.distance,
      riderAmount: order.riderAmount,
      services: order.services,
      subtotal: order.subtotal,
      deliveryFee: order.deliveryFee,
      platformFee: order.platformFee,
      totalAmount: order.totalAmount,
      addressId: order.addressId,
      deliveryAddress: {
        ...order.deliveryAddress,
        mobile: revealSensitive
          ? order.deliveryAddress?.mobile
          : maskSensitiveValue(order.deliveryAddress?.mobile) ?? "",
      },
      status: order.status,
      reachedAt: order.reachedAt,
      pickedUpAt: order.pickedUpAt,
      deliveredAt: order.deliveredAt,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      expiresAt: order.expiresAt,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    },
    customer,
    merchant: business
      ? {
          id: business._id.toString(),
          name: business.name,
          ownerId: business.ownerId,
          description: business.description,
          image: business.image,
          phone: revealSensitive ? business.phone : maskSensitiveValue(business.phone) ?? "",
          address: business.autoLocation?.formattedAddress,
          location: business.autoLocation?.coordinates,
          isOpen: business.isOpen,
          isVerified: business.isVerified,
          createdAt: business.createdAt,
          updatedAt: business.updatedAt,
          owner: businessOwner,
        }
      : null,
    rider: rider
      ? {
          id: rider._id.toString(),
          user: riderUser,
          picture: rider.picture,
          phoneNumber: revealSensitive ? rider.phoneNumber : maskSensitiveValue(rider.phoneNumber) ?? "",
          riderType: rider.riderType,
          aadhaarNumber: revealSensitive ? rider.addharNumber : maskSensitiveValue(rider.addharNumber),
          drivingLicenseNumber: revealSensitive
            ? rider.drivingLicenseNumber
            : maskSensitiveValue(rider.drivingLicenseNumber),
          idProofFront: rider.idProofFront,
          idProofBack: rider.idProofBack,
          accountNumber: revealSensitive ? rider.accountNumber : maskSensitiveValue(rider.accountNumber),
          ifscCode: revealSensitive ? rider.ifscCode : maskSensitiveValue(rider.ifscCode),
          upiId: revealSensitive ? rider.upiId : maskSensitiveValue(rider.upiId),
          upiQrCode: rider.upiQrCode,
          isVerified: rider.isVerified,
          isAvailable: rider.isAvailble,
          isBusy: rider.isBusy,
          lastActiveAt: rider.lastActiveAt,
          createdAt: rider.createdAt,
          updatedAt: rider.updatedAt,
        }
      : null,
  });
});

export const getVerificationOverview = TryCatch(async (req: Request, res: Response) => {
  if (
    req.query.status !== undefined &&
    req.query.status !== "pending" &&
    req.query.status !== "verified"
  ) {
    return res.status(400).json({ message: "Status must be pending or verified" });
  }

  const statusFilter = getStatusFilter(req.query.status);
  const businessQuery = statusFilter === undefined ? {} : { isVerified: statusFilter };
  const riderQuery = statusFilter === undefined ? {} : { isVerified: statusFilter };

  const [businesses, riders, pendingBusinesses, verifiedBusinesses, pendingRiders, verifiedRiders] =
    await Promise.all([
      Business.find(businessQuery).sort({ createdAt: -1 }).lean(),
      Rider.find(riderQuery).sort({ createdAt: -1 }).lean(),
      Business.countDocuments({ isVerified: false }),
      Business.countDocuments({ isVerified: true }),
      Rider.countDocuments({ isVerified: false }),
      Rider.countDocuments({ isVerified: true }),
    ]);

  const userIds = [
    ...businesses.map((business) => business.ownerId),
    ...riders.map((rider) => rider.userId),
  ].filter(Boolean);
  const users = await User.find({ _id: { $in: userIds } }).select("name email").lean();
  const usersById = new Map(users.map((user) => [user._id.toString(), user]));

  return res.json({
    counts: {
      pendingBusinesses,
      verifiedBusinesses,
      pendingRiders,
      verifiedRiders,
    },
    businesses: businesses.map((business) => ({
      id: business._id.toString(),
      name: business.name,
      description: business.description ?? "",
      image: business.image,
      phone: business.phone,
      address: business.autoLocation?.formattedAddress ?? "Address unavailable",
      isVerified: business.isVerified,
      createdAt: business.createdAt,
      owner: usersById.get(business.ownerId),
    })),
    riders: riders.map((rider) => ({
      id: rider._id.toString(),
      picture: rider.picture,
      phoneNumber: rider.phoneNumber,
      aadhaarNumber: rider.addharNumber,
      drivingLicenseNumber: rider.drivingLicenseNumber,
      isAvailble: rider.isAvailble,
      isBusy: rider.isBusy ?? false,
      isVerified: rider.isVerified,
      createdAt: rider.createdAt,
      user: usersById.get(rider.userId),
    })),
  });
});

export const updateBusinessVerification = TryCatch(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { isVerified } = req.body as { isVerified?: unknown };
  if (!id || !mongoose.isValidObjectId(id) || typeof isVerified !== "boolean") {
    return res.status(400).json({ message: "A valid business and verification status are required" });
  }

  const business = await Business.findByIdAndUpdate(
    id,
    { $set: { isVerified } },
    { new: true, runValidators: true },
  );
  if (!business) {
    return res.status(404).json({ message: "Business not found" });
  }

  return res.json({
    message: isVerified ? "Business verified" : "Business verification revoked",
    isVerified: business.isVerified,
  });
});

export const updateRiderVerification = TryCatch(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { isVerified } = req.body as { isVerified?: unknown };
  if (!id || !mongoose.isValidObjectId(id) || typeof isVerified !== "boolean") {
    return res.status(400).json({ message: "A valid rider and verification status are required" });
  }

  const rider = await Rider.findByIdAndUpdate(
    id,
    { $set: { isVerified } },
    { new: true, runValidators: true },
  );
  if (!rider) {
    return res.status(404).json({ message: "Rider not found" });
  }

  return res.json({
    message: isVerified ? "Rider verified" : "Rider verification revoked",
    isVerified: rider.isVerified,
  });
});

const getSettledTotal = async (
  entityType: "merchant" | "rider",
  entityId: string,
  session?: mongoose.ClientSession,
) => {
  const aggregation = Settlement.aggregate<{ total: number }>([
    { $match: { entityType, entityId } },
    { $group: { _id: null, total: { $sum: "$amount" } } },
  ]);
  if (session) aggregation.session(session);
  const [summary] = await aggregation;
  return roundMoney(summary?.total ?? 0);
};

const getEligibleEarnings = async (
  entityType: "merchant" | "rider",
  entityId: string,
  session?: mongoose.ClientSession,
) => {
  const match = entityType === "merchant"
    ? { businessId: entityId }
    : { riderUserId: entityId, paymentMethod: { $ne: "cod" } };
  const aggregation = Order.aggregate<{ orderCount: number; amount: number }>([
    {
      $match: {
        ...match,
        paymentStatus: "paid",
        status: "delivered",
      },
    },
    {
      $group: {
        _id: null,
        orderCount: { $sum: 1 },
        amount: { $sum: entityType === "merchant" ? "$subtotal" : "$deliveryFee" },
      },
    },
  ]);
  if (session) aggregation.session(session);
  const [summary] = await aggregation;
  return {
    orderCount: summary?.orderCount ?? 0,
    amount: roundMoney(summary?.amount ?? 0),
  };
};

export const getQuickSettlementLookup = TryCatch(async (req: Request, res: Response) => {
  const entityType = req.query.entityType;
  const identifier = req.query.id;
  if (
    (entityType !== "merchant" && entityType !== "rider") ||
    typeof identifier !== "string" ||
    !identifier.trim()
  ) {
    return res.status(400).json({ message: "Choose a payee type and enter its ID" });
  }

  if (entityType === "merchant") {
    if (!mongoose.isValidObjectId(identifier)) {
      return res.status(400).json({ message: "Enter the Business ID" });
    }
    const business = await Business.findById(identifier).lean();
    if (!business) return res.status(404).json({ message: "Merchant business not found" });
    const [earnings, totalSettled, owner] = await Promise.all([
      getEligibleEarnings("merchant", identifier),
      getSettledTotal("merchant", identifier),
      User.findById(business.ownerId).select("name").lean(),
    ]);
    return res.json({
      payee: {
        entityType,
        entityId: identifier,
        name: business.name,
        owner: owner?.name ?? "Business owner",
        orderCount: earnings.orderCount,
        grossSales: earnings.amount,
        totalSettled,
        pendingPayout: roundMoney(Math.max(0, earnings.amount - totalSettled)),
        accountNumber: business.accountNumber ?? null,
        ifscCode: business.ifscCode ?? null,
        upiId: business.upiId ?? null,
        upiQrCode: business.upiQrCode ?? null,
      },
    });
  }

  const riderMatches: Array<Record<string, unknown>> = [{ userId: identifier.trim() }];
  if (mongoose.isValidObjectId(identifier)) riderMatches.push({ _id: identifier });
  const rider = await Rider.findOne({ $or: riderMatches }).lean();
  if (!rider) return res.status(404).json({ message: "Rider not found" });
  const [earnings, totalSettled, user] = await Promise.all([
    getEligibleEarnings("rider", rider.userId),
    getSettledTotal("rider", rider.userId),
    User.findById(rider.userId).select("name").lean(),
  ]);
  return res.json({
    payee: {
      entityType,
      entityId: rider.userId,
      profileId: rider._id.toString(),
      userId: rider.userId,
      name: user?.name ?? "Rider",
      phoneNumber: rider.phoneNumber,
      deliveryCount: earnings.orderCount,
      earnings: earnings.amount,
      totalSettled,
      pendingPayout: roundMoney(Math.max(0, earnings.amount - totalSettled)),
      cashHeld: roundMoney(rider.cashHeld ?? 0),
      codEarningsDue: roundMoney(rider.codEarningsDue ?? 0),
      cashFrozen: Boolean(rider.cashFrozen),
      accountNumber: rider.accountNumber ?? null,
      ifscCode: rider.ifscCode ?? null,
      upiId: rider.upiId ?? null,
      upiQrCode: rider.upiQrCode ?? null,
    },
  });
});

class QuickSettlementError extends Error {
  constructor(readonly statusCode: number, message: string) {
    super(message);
  }
}

const emitSettlementUpdate = async (room: string, payload: Record<string, unknown>) => {
  const realtimeService = process.env.REALTIME_SERVICE;
  const internalKey = process.env.INTERNAL_SERVICE_KEY;
  if (!realtimeService || !internalKey) {
    console.warn("Settlement saved, but live dashboard updates are unavailable: realtime service configuration is missing.");
    return false;
  }

  try {
    const response = await fetch(
      `${realtimeService.replace(/\/+$/, "")}/api/v1/internal/emit`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-internal-key": internalKey,
        },
        body: JSON.stringify({
          event: "settlement:updated",
          room,
          payload,
        }),
      },
    );
    if (!response.ok) {
      console.error(`Settlement saved, but realtime service returned HTTP ${response.status}.`);
      return false;
    }
    return true;
  } catch (error: unknown) {
    console.error("Settlement saved, but the dashboard update could not be broadcast:", error);
    return false;
  }
};

export const recordQuickSettlement = TryCatch(async (req: AdminRequest, res: Response) => {
  const {
    entityType,
    entityId,
    settlementMethod,
    reference,
    settleDeliveryEarnings,
    settleCodCash,
    settleCodEarnings,
  } = req.body as {
    entityType?: unknown;
    entityId?: unknown;
    settlementMethod?: unknown;
    reference?: unknown;
    settleDeliveryEarnings?: unknown;
    settleCodCash?: unknown;
    settleCodEarnings?: unknown;
  };
  const method = settlementMethod ?? "cash_via_captain";
  const shouldSettleDeliveryEarnings = settleDeliveryEarnings === true;
  const shouldSettleCodCash = settleCodCash === true;
  const shouldSettleCodEarnings = settleCodEarnings === true;
  if (
    (entityType !== "merchant" && entityType !== "rider") ||
    typeof entityId !== "string" ||
    !mongoose.isValidObjectId(entityId) ||
    (method !== "cash_via_captain" && method !== "bank_transfer" && method !== "upi") ||
    typeof reference !== "string" ||
    reference.trim().length < 4 ||
    reference.trim().length > 100 ||
    (entityType === "rider" &&
      (typeof settleDeliveryEarnings !== "boolean" ||
        typeof settleCodCash !== "boolean" ||
        typeof settleCodEarnings !== "boolean"))
  ) {
    return res.status(400).json({
      message: "Choose a valid payee, settlement method, actions, and receipt/reference",
    });
  }
  if (
    entityType === "rider" &&
    !shouldSettleDeliveryEarnings &&
    !shouldSettleCodCash &&
    !shouldSettleCodEarnings
  ) {
    return res.status(400).json({ message: "Select at least one rider settlement action" });
  }
  if (!req.user) return res.status(401).json({ message: "Admin authentication required" });
  const adminEmail = req.user.email;

  const session = await mongoose.startSession();
  let settlementResult: Record<string, unknown> | null = null;
  let eventRoom = "";
  let eventPayload: Record<string, unknown> = {};
  try {
    await session.withTransaction(async () => {
      const now = new Date();
      const trimmedReference = reference.trim();
      if (entityType === "merchant") {
        const business = await Business.findById(entityId).session(session).lean();
        if (!business) throw new QuickSettlementError(404, "Merchant business not found");
        if (
          (method === "bank_transfer" && !hasBankPayoutDetails(business)) ||
          (method === "upi" && !hasUpiPayoutDetails(business))
        ) {
          throw new QuickSettlementError(409, "Selected payout details are missing from the merchant profile");
        }
        const lock = await Business.updateOne(
          { _id: business._id },
          { $inc: { quickSettlementVersion: 1 } },
          { session },
        );
        if (lock.matchedCount !== 1) {
          throw new QuickSettlementError(409, "Merchant balance changed; fetch it again");
        }

        const earnings = await getEligibleEarnings("merchant", entityId, session);
        const totalSettled = await getSettledTotal("merchant", entityId, session);
        const pendingPayout = roundMoney(Math.max(0, earnings.amount - totalSettled));
        if (pendingPayout <= 0) {
          throw new QuickSettlementError(409, "There is no pending merchant payout to settle");
        }
        const settlements = await Settlement.create([{
          entityType,
          entityId,
          amount: pendingPayout,
          reference: trimmedReference,
          settlementMethod: method,
          settledBy: adminEmail,
          settledAt: now,
        }], { session });
        const settlement = settlements[0];
        if (!settlement) throw new Error("Merchant settlement record was not created");
        eventRoom = business.ownerId;
        settlementResult = {
          entityType,
          entityId,
          amount: pendingPayout,
          totalSettled: roundMoney(totalSettled + pendingPayout),
          pendingPayout: 0,
          reference: trimmedReference,
          settlementMethod: method,
          settledAt: settlement.settledAt,
        };
        eventPayload = { entityType, entityId, settledAt: now.toISOString() };
        return;
      }

      const rider = await Rider.findOne({ userId: entityId }).session(session).lean();
      if (!rider) throw new QuickSettlementError(404, "Rider not found");
      if (
        shouldSettleDeliveryEarnings &&
        ((method === "bank_transfer" && !hasBankPayoutDetails(rider)) ||
          (method === "upi" && !hasUpiPayoutDetails(rider)))
      ) {
        throw new QuickSettlementError(409, "Selected payout details are missing from the rider profile");
      }
      const lock = await Rider.updateOne(
        { _id: rider._id },
        { $inc: { quickSettlementVersion: 1 } },
        { session },
      );
      if (lock.matchedCount !== 1) {
        throw new QuickSettlementError(409, "Rider balance changed; fetch it again");
      }

      let deliveryEarningsAmount = 0;
      let riderSettledTotal = await getSettledTotal("rider", rider.userId, session);
      if (shouldSettleDeliveryEarnings) {
        const earnings = await getEligibleEarnings("rider", rider.userId, session);
        deliveryEarningsAmount = roundMoney(Math.max(0, earnings.amount - riderSettledTotal));
        if (deliveryEarningsAmount <= 0) {
          throw new QuickSettlementError(409, "There is no pending rider delivery payout to settle");
        }
        await Settlement.create([{
          entityType,
          entityId: rider.userId,
          amount: deliveryEarningsAmount,
          reference: trimmedReference,
          settlementMethod: method,
          settledBy: adminEmail,
          settledAt: now,
        }], { session });
        riderSettledTotal = roundMoney(riderSettledTotal + deliveryEarningsAmount);
      }

      const cashHeld = roundMoney(rider.cashHeld ?? 0);
      const codEarningsDue = roundMoney(rider.codEarningsDue ?? 0);
      if (shouldSettleCodCash && cashHeld <= 0) {
        throw new QuickSettlementError(409, "There is no COD cash balance to settle");
      }
      if (shouldSettleCodEarnings && codEarningsDue <= 0) {
        throw new QuickSettlementError(409, "There are no COD rider earnings to settle");
      }

      const riderUpdate: Record<string, unknown> = {};
      if (shouldSettleCodCash) {
        riderUpdate.cashHeld = 0;
        riderUpdate.cashFrozen = false;
        riderUpdate.isAvailble = false;
      }
      if (shouldSettleCodEarnings) riderUpdate.codEarningsDue = 0;
      if (Object.keys(riderUpdate).length > 0) {
        await Rider.updateOne({ _id: rider._id }, { $set: riderUpdate }, { session });
      }

      if (shouldSettleCodCash || shouldSettleCodEarnings) {
        await CodRemittance.create([{
          riderUserId: rider.userId,
          cashReceivedAmount: shouldSettleCodCash ? cashHeld : 0,
          riderEarningsPaidAmount: shouldSettleCodEarnings ? codEarningsDue : 0,
          reference: trimmedReference,
          recordedBy: adminEmail,
          recordedAt: now,
        }], { session });
        if (shouldSettleCodCash) {
          await Order.updateMany(
            {
              riderUserId: rider.userId,
              paymentMethod: "cod",
              paymentStatus: "paid",
              status: "delivered",
              codCashRemittedAt: null,
            },
            { $set: { codCashRemittedAt: now, codCashRemittanceReference: trimmedReference } },
            { session },
          );
        }
        if (shouldSettleCodEarnings) {
          await Order.updateMany(
            {
              riderUserId: rider.userId,
              paymentMethod: "cod",
              paymentStatus: "paid",
              status: "delivered",
              codRiderEarningPaidAt: null,
            },
            { $set: { codRiderEarningPaidAt: now } },
            { session },
          );
        }
      }

      eventRoom = rider.userId;
      settlementResult = {
        entityType,
        entityId: rider.userId,
        deliveryEarningsAmount,
        totalSettled: riderSettledTotal,
        pendingPayout: shouldSettleDeliveryEarnings ? 0 : undefined,
        cashReceivedAmount: shouldSettleCodCash ? cashHeld : 0,
        riderCodEarningsPaidAmount: shouldSettleCodEarnings ? codEarningsDue : 0,
        cashHeld: shouldSettleCodCash ? 0 : cashHeld,
        codEarningsDue: shouldSettleCodEarnings ? 0 : codEarningsDue,
        cashFrozen: shouldSettleCodCash ? false : Boolean(rider.cashFrozen),
        reference: trimmedReference,
        settlementMethod: method,
        settledAt: now,
      };
      eventPayload = { entityType, entityId: rider.userId, settledAt: now.toISOString() };
    });
  } catch (error: unknown) {
    if (error instanceof QuickSettlementError) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      return res.status(409).json({ message: "This COD receipt reference has already been recorded" });
    }
    throw error;
  } finally {
    await session.endSession();
  }

  if (!settlementResult) {
    throw new Error("Quick settlement transaction completed without a result");
  }
  const realtimeUpdated = await emitSettlementUpdate(eventRoom, eventPayload);
  return res.status(201).json({
    message: "Quick settlement recorded",
    settlement: settlementResult,
    realtimeUpdated,
  });
});
