import axios from "axios";
import { createHmac, timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import { AuthenticatedRequest } from "../middlewares/isAuth.js";
import TryCatch from "../middlewares/trycatch.js";
import Address from "../models/Address.js";
import business, { IBusiness } from "../models/business.js";
import Cart from "../models/Cart.js";
import Order, { type IOrder } from "../models/Order.js";
import Rider from "../models/Rider.js";
import { IServiceList } from "../models/ServiceList.js";
import { publishEvent } from "../config/order.publisher.js";
import Settlement from "../models/Settlement.js";
import { getCurrentEarningWindow } from "../config/earningWindow.js";

const roundMoney = (amount: number) => Math.round((amount + Number.EPSILON) * 100) / 100;
const COD_CASH_WARNING_LIMIT = 600;
const COD_CASH_FREEZE_LIMIT = 1000;
const COD_OTP_EXPIRY_MS = 15 * 60 * 1000;
const COD_OTP_MAX_ATTEMPTS = 5;

const createCodOtp = (orderId: string, issuedAt: Date) => {
    const secret = process.env.COD_OTP_SECRET || process.env.JWT_SECRET;
    if (!secret) throw new Error("COD OTP secret is not configured");
    const digest = createHmac("sha256", secret).update(`${orderId}:${issuedAt.getTime()}`).digest();
    return String(digest.readUInt32BE(0) % 10000).padStart(4, "0");
};

const isCodOtpValid = (orderId: string, issuedAt: Date, submittedOtp: string) => {
    const expected = Buffer.from(createCodOtp(orderId, issuedAt));
    const supplied = Buffer.from(submittedOtp);
    return expected.length === supplied.length && timingSafeEqual(expected, supplied);
};

export const getCodCashBalanceInternal = TryCatch(async (req, res) => {
    if (req.headers["x-internal-key"] !== process.env.INTERNAL_SERVICE_KEY) {
        return res.status(403).json({ message: "Unauthorized" });
    }
    const riderUserId = typeof req.query.riderUserId === "string" ? req.query.riderUserId : "";
    if (!riderUserId) return res.status(400).json({ message: "Rider user ID is required" });
    const rider = await Rider.findOne({ userId: riderUserId }).lean();
    if (!rider) return res.status(404).json({ message: "Rider not found" });
    return res.json({
        cashHeld: roundMoney(rider.cashHeld ?? 0),
        codEarningsDue: roundMoney(rider.codEarningsDue ?? 0),
        cashFrozen: Boolean(rider.cashFrozen),
        warningLimit: COD_CASH_WARNING_LIMIT,
        freezeLimit: COD_CASH_FREEZE_LIMIT,
    });
});

export const requestCodDeliveryOtpInternal = TryCatch(async (req, res) => {
    if (req.headers["x-internal-key"] !== process.env.INTERNAL_SERVICE_KEY) {
        return res.status(403).json({ message: "Unauthorized" });
    }
    const { orderId, riderUserId } = req.body as { orderId?: unknown; riderUserId?: unknown };
    if (typeof orderId !== "string" || !mongoose.isValidObjectId(orderId) || typeof riderUserId !== "string") {
        return res.status(400).json({ message: "A valid COD order and rider are required" });
    }
    const order = await Order.findOne({
        _id: orderId,
        riderUserId,
        paymentMethod: "cod",
        status: "picked_up",
        paymentStatus: "pending",
    });
    if (!order) return res.status(409).json({ message: "COD order is not awaiting delivery confirmation" });
    const now = new Date();
    if (order.codOtpIssuedAt && (order.codOtpAttempts ?? 0) < COD_OTP_MAX_ATTEMPTS && now.getTime() - order.codOtpIssuedAt.getTime() < COD_OTP_EXPIRY_MS) {
        return res.status(409).json({ message: "A delivery OTP is already active" });
    }
    order.codOtpIssuedAt = now;
    order.codOtpAttempts = 0;
    order.codOtpVerifiedAt = null;
    await order.save();
    await emitOrderEvent(order, "order_update", { orderId, status: order.status });
    return res.json({ message: "Delivery OTP is now available to the customer" });
});

export const verifyCodDeliveryOtpInternal = TryCatch(async (req, res) => {
    if (req.headers["x-internal-key"] !== process.env.INTERNAL_SERVICE_KEY) {
        return res.status(403).json({ message: "Unauthorized" });
    }
    const { orderId, riderUserId, otp } = req.body as { orderId?: unknown; riderUserId?: unknown; otp?: unknown };
    if (typeof orderId !== "string" || !mongoose.isValidObjectId(orderId) || typeof riderUserId !== "string" || typeof otp !== "string" || !/^\d{4}$/.test(otp)) {
        return res.status(400).json({ message: "Enter the four-digit customer OTP" });
    }
    const order = await Order.findOne({ _id: orderId, riderUserId, paymentMethod: "cod", status: "picked_up", paymentStatus: "pending" });
    if (!order || !order.codOtpIssuedAt) return res.status(409).json({ message: "Request a current delivery OTP first" });
    if ((order.codOtpAttempts ?? 0) >= COD_OTP_MAX_ATTEMPTS) return res.status(429).json({ message: "OTP attempts exceeded; request a new OTP" });
    if (Date.now() - order.codOtpIssuedAt.getTime() >= COD_OTP_EXPIRY_MS) return res.status(410).json({ message: "Delivery OTP expired; request a new one" });
    if (!isCodOtpValid(orderId, order.codOtpIssuedAt, otp)) {
        await Order.updateOne({ _id: orderId, riderUserId, paymentMethod: "cod", status: "picked_up", paymentStatus: "pending", codOtpIssuedAt: order.codOtpIssuedAt, codOtpAttempts: { $lt: COD_OTP_MAX_ATTEMPTS } }, { $inc: { codOtpAttempts: 1 } });
        return res.status(400).json({ message: "Incorrect delivery OTP" });
    }

    const session = await mongoose.startSession();
    let completedOrder: IOrder | null = null;
    let cashHeld = 0;
    try {
        await session.withTransaction(async () => {
            const orderToComplete = await Order.findById(orderId).session(session);
            if (
                !orderToComplete ||
                orderToComplete.riderUserId !== riderUserId ||
                orderToComplete.paymentMethod !== "cod" ||
                orderToComplete.paymentStatus !== "pending" ||
                orderToComplete.status !== "picked_up" ||
                orderToComplete.codOtpIssuedAt?.getTime() !== order.codOtpIssuedAt?.getTime() ||
                (orderToComplete.codOtpAttempts ?? 0) >= COD_OTP_MAX_ATTEMPTS
            ) {
                throw new Error("COD order changed during OTP verification");
            }
            orderToComplete.status = "delivered";
            orderToComplete.paymentStatus = "paid";
            orderToComplete.deliveredAt = new Date();
            orderToComplete.codCashCollectedAt = new Date();
            orderToComplete.codOtpVerifiedAt = new Date();
            orderToComplete.expiresAt = null;
            await orderToComplete.save({ session });
            completedOrder = orderToComplete;
            const rider = await Rider.findOneAndUpdate(
                { userId: riderUserId },
                { $inc: { cashHeld: completedOrder.totalAmount, codEarningsDue: completedOrder.deliveryFee } },
                { new: true, session },
            );
            if (!rider) throw new Error("Rider profile not found while recording COD cash");
            cashHeld = roundMoney(rider.cashHeld);
            if (cashHeld >= COD_CASH_FREEZE_LIMIT) {
                await Rider.updateOne({ _id: rider._id }, { $set: { cashFrozen: true, isAvailble: false } }, { session });
            }
        });
    } catch (error) {
        if (error instanceof Error && error.message === "COD order changed during OTP verification") {
            return res.status(409).json({ message: "Delivery was confirmed by another request. Refresh the order." });
        }
        throw error;
    } finally {
        await session.endSession();
    }
    if (!completedOrder) return res.status(409).json({ message: "COD order could not be completed" });
    await emitOrderEvent(completedOrder, "order_update", { orderId, status: "delivered", paymentStatus: "paid" });
    return res.json({ message: "Cash collected and order delivered", order: completedOrder, cashHeld });
});

const getCompletedOrderEarnings = async (
    match: Record<string, unknown>,
    start: Date,
    end: Date,
) => {
    const [summary] = await Order.aggregate<{
        orderCount: number;
        subtotal: number;
        deliveryFees: number;
    }>([
        {
            $match: {
                ...match,
                paymentStatus: "paid",
                status: "delivered",
                deliveredAt: { $gte: start, $lt: end },
            },
        },
        {
            $group: {
                _id: null,
                orderCount: { $sum: 1 },
                subtotal: { $sum: "$subtotal" },
                deliveryFees: { $sum: "$deliveryFee" },
            },
        },
    ]);

    return summary ?? { orderCount: 0, subtotal: 0, deliveryFees: 0 };
};

export const getMerchantEarnings = TryCatch(async (req: AuthenticatedRequest, res) => {
    const user = req.user;
    if (!user || user.role !== "merchant") {
        return res.status(403).json({ message: "Merchant access required" });
    }

    const merchantBusiness = await business.findOne({ ownerId: user._id.toString() });
    if (!merchantBusiness) {
        return res.status(404).json({ message: "Business not found" });
    }

    const { start, end } = getCurrentEarningWindow();
    const summary = await getCompletedOrderEarnings(
        { businessId: merchantBusiness._id.toString() },
        start,
        end,
    );
    const grossSales = roundMoney(summary.subtotal);
    const platformCommission = roundMoney(grossSales * 0.02);
    const settlement = await Settlement.findOne({
        entityType: "merchant",
        entityId: merchantBusiness._id.toString(),
        periodStart: start,
        periodEnd: end,
    }).lean();

    return res.json({
        window: { start: start.toISOString(), end: end.toISOString() },
        summary: {
            orderCount: summary.orderCount,
            grossSales,
            platformCommission,
            netEarnings: roundMoney(grossSales - platformCommission),
            settledAmount: settlement?.amount ?? 0,
            pendingSettlement: roundMoney(grossSales - platformCommission - (settlement?.amount ?? 0)),
        },
    });
});

export const getRiderEarnings = TryCatch(async (req: AuthenticatedRequest, res) => {
    const user = req.user;
    if (!user || user.role !== "rider") {
        return res.status(403).json({ message: "Rider access required" });
    }

    const { start, end } = getCurrentEarningWindow();
    const summary = await getCompletedOrderEarnings(
        { riderUserId: user._id.toString(), paymentMethod: { $ne: "cod" } },
        start,
        end,
    );
    const riderCash = await Rider.findOne({ userId: user._id.toString() }).lean();
    const settlement = await Settlement.findOne({
        entityType: "rider",
        entityId: user._id.toString(),
        periodStart: start,
        periodEnd: end,
    }).lean();
    const earnings = roundMoney(summary.deliveryFees);

    return res.json({
        window: { start: start.toISOString(), end: end.toISOString() },
        summary: {
            deliveryCount: summary.orderCount,
            earnings,
            settledAmount: settlement?.amount ?? 0,
            pendingSettlement: roundMoney(earnings - (settlement?.amount ?? 0)),
            cashHeld: roundMoney(riderCash?.cashHeld ?? 0),
            codEarningsDue: roundMoney(riderCash?.codEarningsDue ?? 0),
            cashFrozen: Boolean(riderCash?.cashFrozen),
            cashWarningLimit: COD_CASH_WARNING_LIMIT,
            cashFreezeLimit: COD_CASH_FREEZE_LIMIT,
        },
    });
});

const emitOrderEvent = async (
    order: IOrder,
    event: string,
    payload: Record<string, unknown>,
) => {
    let businessOwnerId: string | undefined;
    try {
        const orderBusiness = await business.findById(order.businessId).select("ownerId");
        businessOwnerId = orderBusiness?.ownerId.toString();
    } catch (error) {
        console.error(`Failed to find business owner for order ${order._id}:`, error);
    }

    const rooms = [
        order.userId,
        ...(businessOwnerId ? [businessOwnerId] : []),
        ...(order.riderUserId ? [order.riderUserId] : []),
    ];
    const results = await Promise.allSettled(
        rooms.map((room) =>
            axios.post(
                `${process.env.REALTIME_SERVICE}/api/v1/internal/emit`,
                { event, room, payload },
                {
                    headers: {
                        "x-internal-key": process.env.INTERNAL_SERVICE_KEY,
                    },
                },
            ),
        ),
    );

    results.forEach((result, index) => {
        if (result.status === "rejected") {
            console.error(`Failed to emit ${event} to room ${rooms[index]}:`, result.reason);
        }
    });
};

const calculateDistanceKm = (latitude1: number, longitude1: number, latitude2: number, longitude2: number) => {
    const radians = (degrees: number) => (degrees * Math.PI) / 180;
    const latitudeDifference = radians(latitude2 - latitude1);
    const longitudeDifference = radians(longitude2 - longitude1);
    const haversine =
        Math.sin(latitudeDifference / 2) ** 2 +
        Math.cos(radians(latitude1)) *
            Math.cos(radians(latitude2)) *
            Math.sin(longitudeDifference / 2) ** 2;

    return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
};

export const createOrder = TryCatch(async(req:AuthenticatedRequest, res)=>{

    const user = req.user;
    if(!user){
        return res.status(401).json({
            message:"Unauthorized"
        })
    }

    const {paymentMethod, addressId} = req.body;

    if(!["razorpay", "cod"].includes(paymentMethod) || !addressId){
        return res.status(400).json({
            message:"Choose a supported payment method and provide a delivery address"
        })
    }

    const address = await Address.findOne({
        _id:addressId,
        userId:user._id.toString()
    });

    if(!address){
        return res.status(404).json({
            message:"Address not found"
        })
    }

    const cartServices = await Cart.find({
        userId:user._id.toString()
    })
    .populate<{serviceId:IServiceList}>("serviceId")
    .populate<{businessId:IBusiness}>("businessId");

    if(cartServices.length===0){
        return res.status(400).json({
            message:"Cart is empty"
        })
    }

    const firstCartService = cartServices[0];

    if(!firstCartService || !firstCartService.businessId){
        return res.status(400).json({
            message:"Invalid Cart data",
        })
    }

    const businessId = firstCartService.businessId._id.toString();

    const Business = await business.findById(businessId);

    if(!Business){
        return res.status(404).json({
            message:"Business not found"
        })
    }

    if(!Business.isOpen){
        return res.status(400).json({
            message:"Business is not open"
        })
    }

    let subtotal = 0;

    if(cartServices.some((cartService)=>!cartService.serviceId)){
        return res.status(400).json({
            message:"Invalid Cart data",
        })
    }

    const orderServices = cartServices.map((cartService)=>{
        const service = cartService.serviceId as IServiceList;
        subtotal += service.price * cartService.quantity;
        return {
            serviceId: service._id.toString(),
            quantity: cartService.quantity.toString(),
            name: service.name,
            price: service.price.toString(),
        };
    });

    const deliveryFee = 5 + subtotal * 0.02;
    const platformFee = 1 + subtotal * 0.025;
    const totalAmount = subtotal + deliveryFee + platformFee;

    const expiresAt = new Date(Date.now() + 15*60*1000);
    const [longitude, latitude] = address.location.coordinates;
    const [businessLongitude, businessLatitude] = Business.autoLocation.coordinates;
    if (
        !Number.isFinite(longitude) ||
        !Number.isFinite(latitude) ||
        !Number.isFinite(businessLongitude) ||
        !Number.isFinite(businessLatitude)
    ) {
        return res.status(400).json({
            message:"Address or business location is invalid",
        })
    }

    const distance = calculateDistanceKm(latitude, longitude, businessLatitude, businessLongitude);

    const riderAmount = deliveryFee;

    const order = await Order.create({
        userId: user._id.toString(),
        customerName: user.name,
        businessId: businessId.toString(),
        businessName:business.name,
        riderId:null,
        distance,
        riderAmount,
        paymentMethod,
        paymentStatus:"pending",
        ...(paymentMethod === "razorpay" ? { expiresAt } : {}),
        services: orderServices,
        subtotal,
        deliveryFee,
        platformFee,
        totalAmount,
        addressId: address._id.toString(),
        deliveryAddress:{
            formattedAddress:address.formattedAddress,
            mobile:address.mobile.toString(),
            latitude,
            longitude,
        }

    })

    await Cart.deleteMany({
        userId:user._id.toString()
    });

    if (paymentMethod === "cod") {
        await emitOrderEvent(order, "order:new", { orderId: order._id.toString() });
    }

    res.json({
        message:"Order created successfully",
        orderId:order._id.toString(),
        totalAmount:order.totalAmount.toString(),
    });
});




export const fetchOrderForPayment = TryCatch(async(req, res)=>{

    if(req.headers["x-internal-key"] !== process.env.INTERNAL_SERVICE_KEY){
        return res.status(403).json({
            message:"Unauthorized"
        })
    }

    const order = await Order.findById(req.params.orderId);
    if(!order){
        return res.status(404).json({
            message:"Order not found"
        })
    }

    if(order.paymentStatus !== "pending" || order.paymentMethod !== "razorpay"){
        return res.status(400).json({
            message:"Order is not awaiting Razorpay payment"
        })
    }

    res.json({
        orderId:order._id.toString(),
        totalAmount:order.totalAmount.toString(),
        currency:"INR",
        paymentMethod:order.paymentMethod,
        expiresAt:order.expiresAt,
    })
})

export const confirmOrderPayment = TryCatch(async(req, res)=>{
    if(req.headers["x-internal-key"] !== process.env.INTERNAL_SERVICE_KEY){
        return res.status(403).json({
            message:"Unauthorized"
        })
    }

    const {orderId} = req.body;
    if(typeof orderId !== "string" || !orderId){
        return res.status(400).json({
            message:"Order ID is required"
        })
    }

    const updatedOrder = await Order.findOneAndUpdate(
        { _id: orderId, paymentStatus: "pending", paymentMethod: "razorpay" },
        {
            $set: { paymentStatus: "paid", status: "placed" },
            $unset: { expiresAt: 1 },
        },
        { new: true },
    );
    const order = updatedOrder ?? await Order.findById(orderId);
    if(!order){
        return res.status(404).json({
            message:"Order not found"
        })
    }
    if(order.paymentStatus !== "paid"){
        return res.status(409).json({
            message:"Order is not awaiting payment"
        })
    }

    await emitOrderEvent(order, "order:new", {
        orderId: order._id.toString(),
    });

    return res.json({
        message:"Payment confirmed successfully",
        orderId:order._id.toString(),
    })
})


export const fetchBusinessOrders = TryCatch(async(req:AuthenticatedRequest, res)=>{

    const user = req.user;
    const {businessId} = req.params;

    if(!user){
        return res.status(401).json({
            message:"Unauthorized"
        })
    }

    if(!businessId){
        return res.status(400).json({
            message:"Please provide business id"
        })
    }

    const {limit } = req.query;

    const orders = await Order.find({
        businessId:businessId.toString(),
        $or: [
            { paymentStatus: "paid" },
            { paymentMethod: "cod", paymentStatus: "pending" },
        ],
    })
    .sort({createdAt:-1})
    .limit(limit ? parseInt(limit as string) : 0);

    res.json({
        success:true,
        count:orders.length,
        message:"Orders fetched successfully",
        orders,
    })
})




const NEXT_BUSINESS_STATUS: Record<string, string> = {
    placed: "accepted",
    accepted: "preparing",
    preparing: "ready_for_rider",
    ready_for_rider: "ready_for_rider",
};


export const updateOrderStatus = TryCatch(async(req:AuthenticatedRequest, res)=>{

    const user = req.user;
    const {orderId} = req.params;
    const {status} = req.body;

    if(!user){
        return res.status(401).json({
            message:"Unauthorized"
        })
    }

    const order = await Order.findById(orderId);
    if(!order){
        return res.status(404).json({
            message:"Order not found"
        })
    }
    if(order.paymentStatus !== "paid" && order.paymentMethod !== "cod"){
        return res.status(400).json({
            message:"Order is not paid yet"
        })
    }

    const Business = await business.findById(order.businessId);
    if(!Business){
        return res.status(404).json({
            message:"Business not found"
        })
    }
    if(Business.ownerId.toString() !== user._id.toString()){
        return res.status(403).json({
            message:"You are not authorized to update this order"
        })
    }

    if (NEXT_BUSINESS_STATUS[order.status] !== status) {
        return res.status(409).json({
            message: "Order status cannot move to the requested state",
        });
    }

    order.status = status;
    await order.save();

    await emitOrderEvent(order, "order_update", {
        orderId: order._id.toString(),
        status: order.status,
    });

    //now assign riders under 500 meter radius of business location and send them notification about new order

    if(status === "ready_for_rider"){
        console.log("Publishing order ready for rider event for order", order._id);

        await publishEvent("ORDER_READY_FOR_RIDER", {
        orderId : order._id.toString(),
        businessId : Business._id.toString(),
        location : Business.autoLocation,
    })

    console.log("Event published successfully...");
    
    }

    res.json({
        message:"Order status updated successfully",
        order,
    })

})








export const getMyOrders = TryCatch(async(req:AuthenticatedRequest, res)=>{

    const user = req.user;
    if(!user){
        return res.status(401).json({
            message:"Unauthorized"
        })
    }

    const orders = await Order.find({
        userId:user._id.toString(),
        $or: [
            { paymentStatus: "paid" },
            { paymentMethod: "cod", paymentStatus: "pending" },
        ],
    })
    .sort({createdAt:-1});

    res.json({
        orders
    })
})



export const fetchSingleOrder = TryCatch(async(req:AuthenticatedRequest, res)=>{

    const user = req.user;
    if(!user){
        return res.status(401).json({
            message:"Unauthorized"
        })
    }

    const order = await Order.findById(req.params.id);

    if(!order){
        return res.status(404).json({
            message:"Order not found"
        })
    }

    if(order.userId.toString() !== user._id.toString()){
        return res.status(403).json({
            message:"You are not authorized to view this order"
        })
    }

    const orderBusiness = await business.findById(order.businessId).select("autoLocation");
    const businessCoordinates = orderBusiness?.autoLocation?.coordinates;
    res.json({
        order: {
            ...order.toObject(),
            ...(user.role === "customer" && order.paymentMethod === "cod" && order.status === "picked_up" && order.codOtpIssuedAt && Date.now() - order.codOtpIssuedAt.getTime() < COD_OTP_EXPIRY_MS && (order.codOtpAttempts ?? 0) < COD_OTP_MAX_ATTEMPTS
                ? { deliveryOtp: createCodOtp(order._id.toString(), order.codOtpIssuedAt) }
                : {}),
            businessAddress: orderBusiness?.autoLocation?.formattedAddress || "Business address unavailable",
            businessLocation: businessCoordinates?.length === 2
                ? { latitude: businessCoordinates[1], longitude: businessCoordinates[0] }
                : null,
        },
    })

})




export const assignRiderToOrder = TryCatch(async(req, res) => {

    if(req.headers["x-internal-key"] !== process.env.INTERNAL_SERVICE_KEY){
        return res.status(403).json({
            message:"Unauthorized"
        })
    }

    const {orderId, riderId, riderUserId, riderName, riderPhone} = req.body;
    if (
        typeof orderId !== "string" ||
        typeof riderId !== "string" ||
        typeof riderUserId !== "string" ||
        typeof riderName !== "string" ||
        typeof riderPhone !== "string"
    ) {
        return res.status(400).json({ message: "Invalid order or rider details" });
    }

    const order = await Order.findById(orderId);
    if (!order) {
        return res.status(404).json({ message: "Order not found" });
    }
    if ((order.paymentStatus !== "paid" && order.paymentMethod !== "cod") || order.status !== "ready_for_rider") {
        return res.status(409).json({ message: "Order is not ready to be accepted" });
    }

    const riderHasActiveOrder = await Order.exists({
        riderId,
        status: { $in: ["rider_assigned", "reached", "picked_up"] },
    });
    if (riderHasActiveOrder) {
        return res.status(409).json({ message: "Rider already has an active order" });
    }

    const orderUpdated = await Order.findOneAndUpdate(
        {
            _id: orderId,
            paymentStatus: order.paymentMethod === "cod" ? "pending" : "paid",
            status: "ready_for_rider",
            riderId: null,
        },
        {
            $set: {
                riderId,
                riderUserId,
                riderName,
                riderPhone,
                status: "rider_assigned",
            },
        },
        { new: true, runValidators: true },
    );
    if (!orderUpdated) {
        return res.status(409).json({ message: "Order has already been accepted" });
    }

    const orderPayload = {
        ...orderUpdated.toObject(),
        _id: orderUpdated._id.toString(),
        orderId: orderUpdated._id.toString(),
    };
    await emitOrderEvent(orderUpdated, "order:rider_assigned", orderPayload);
    try {
        await axios.post(
            `${process.env.REALTIME_SERVICE}/api/v1/internal/emit`,
            {
                event: "order:claimed",
                room: "riders",
                payload: { orderId: orderUpdated._id.toString() },
            },
            {
                headers: {
                    "x-internal-key": process.env.INTERNAL_SERVICE_KEY,
                },
            },
        );
    } catch (error) {
        console.error(`Failed to invalidate competing rider requests for order ${orderUpdated._id}:`, error);
    }

    res.json({
        message : "Rider assigned successfully...",
        success : true,
        order: orderUpdated,
    })

})

export const getRiderOrderOfferInternal = TryCatch(async (req, res) => {
    const internalServiceKey = process.env.INTERNAL_SERVICE_KEY;
    if (!internalServiceKey || req.headers["x-internal-key"] !== internalServiceKey) {
        return res.status(403).json({ message: "Unauthorized" });
    }

    const { orderId } = req.params;
    if (typeof orderId !== "string" || !mongoose.isValidObjectId(orderId)) {
        return res.status(400).json({ message: "A valid order ID is required" });
    }

    const order = await Order.findOne({
        _id: orderId,
        status: "ready_for_rider",
        riderId: null,
        $or: [
            { paymentStatus: "paid" },
            { paymentMethod: "cod", paymentStatus: "pending" },
        ],
    }).select("_id businessId");
    if (!order) {
        return res.status(409).json({ message: "This delivery request is no longer available" });
    }

    const orderBusiness = await business.findById(order.businessId).select("autoLocation");
    const location = orderBusiness?.autoLocation;
    if (
        !location ||
        location.type !== "Point" ||
        location.coordinates.length !== 2 ||
        !location.coordinates.every(Number.isFinite)
    ) {
        return res.status(409).json({ message: "The delivery location is unavailable" });
    }

    return res.json({
        orderId: order._id.toString(),
        businessLocation: location,
    });
});





export const getCurrentOrdersForRider = TryCatch(async(req, res) => {

    if(req.headers["x-internal-key"] !== process.env.INTERNAL_SERVICE_KEY){
        return res.status(403).json({
            message:"Unauthorized"
        })
    }

    const riderId = req.query.riderId;
    if(typeof riderId !== "string" || !riderId){
        return res.status(400).json({
            message : "Rider id is required",
        })
    }

    const order = await Order.findOne({
        riderId,
        status: { $in: ["rider_assigned", "reached", "picked_up"] },
    }).sort({ updatedAt: -1 });

    if (!order) {
        return res.json({ order: null });
    }

    const orderBusiness = await business.findById(order.businessId).select("autoLocation");
    const businessCoordinates = orderBusiness?.autoLocation?.coordinates;
    res.json({
        order: {
            ...order.toObject(),
            customerName: order.customerName || "Customer",
            businessAddress: orderBusiness?.autoLocation?.formattedAddress || "Business address unavailable",
            businessLocation: businessCoordinates?.length === 2
                ? { latitude: businessCoordinates[1], longitude: businessCoordinates[0] }
                : null,
        },
    });

})




export const updateOrderStatusRider = TryCatch(async(req,res)=> {

    if(req.headers["x-internal-key"] !== process.env.INTERNAL_SERVICE_KEY){
        return res.status(403).json({
            message:"Unauthorized"
        })
    }

    const { orderId, riderId, expectedStatus } = req.body;
    if (
        typeof orderId !== "string" ||
        typeof riderId !== "string" ||
        typeof expectedStatus !== "string"
    ) {
        return res.status(400).json({ message: "Order, rider, and current status are required" });
    }

    const order = await Order.findOne({ _id: orderId, riderId });
    if (!order) {
        return res.status(404).json({ message: "Assigned order not found" });
    }
    if (order.status !== expectedStatus) {
        return res.status(409).json({ message: "Order status has changed. Refresh the delivery before continuing." });
    }

    const nextStatus =
        expectedStatus === "rider_assigned"
            ? "reached"
            : expectedStatus === "reached"
                ? "picked_up"
                : expectedStatus === "picked_up"
                    ? "delivered"
                    : null;
    if (!nextStatus) {
        return res.status(409).json({ message: "Order cannot be advanced from its current status" });
    }
    if (expectedStatus === "picked_up" && order.paymentMethod === "cod") {
        return res.status(409).json({ message: "COD delivery must be completed using customer OTP verification" });
    }

    const transitionTime = new Date();
    const transitionTimestamp =
        nextStatus === "reached"
            ? { reachedAt: transitionTime }
            : nextStatus === "picked_up"
                ? { pickedUpAt: transitionTime }
                : { deliveredAt: transitionTime };
    const updatedOrder = await Order.findOneAndUpdate(
        { _id: orderId, riderId, status: expectedStatus },
        { $set: { status: nextStatus, ...transitionTimestamp } },
        { new: true, runValidators: true },
    );
    if (!updatedOrder) {
        return res.status(409).json({ message: "Order status was updated by another request" });
    }

    await emitOrderEvent(updatedOrder, "order_update", {
        orderId: updatedOrder._id.toString(),
        status: updatedOrder.status,
    });
    return res.json({
        message: "Order status updated successfully",
        order: updatedOrder,
    });

})
