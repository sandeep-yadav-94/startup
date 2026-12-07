import mongoose, {Schema, Document} from "mongoose";

export interface IOrder extends Document {
    userId:string;
    customerName?: string;
    businessId:string;
    businessName:string;
    riderId?: string | null;
    riderUserId?: string | null;
    riderPhone: string | null;
    riderName: string | null;
    distance: number;
    riderAmount: number;
    services:{
        serviceId:string;
        name:string;
        price:string;
        quantity:string;
    }[];
    subtotal:number;
    deliveryFee:number;
    platformFee:number;
    totalAmount:number;
    addressId:string;
    deliveryAddress:{
        formattedAddress:string;
        mobile:string;
        latitude:number;
        longitude:number;
    };
    status: "placed" | "accepted" | "preparing" | "ready_for_rider" | "wait for rider" | "rider_assigned" | "picked_up" | "reached" | "delivered" | "canceled";
    reachedAt?: Date | null;
    pickedUpAt?: Date | null;
    deliveredAt?: Date | null;
    paymentMethod:"razorpay" | "cod";
    paymentStatus:"pending" | "paid" | "failed";
    codOtpIssuedAt?: Date | null;
    codOtpAttempts?: number;
    codOtpVerifiedAt?: Date | null;
    codCashCollectedAt?: Date | null;
    codCashRemittedAt?: Date | null;
    codRiderEarningPaidAt?: Date | null;
    codCashRemittanceReference?: string | null;
    expiresAt?: Date | null;
    createdAt : Date;
    updatedAt: Date;
}



const OrderSchema = new Schema<IOrder>(
    {
        userId:{
            type:String,
            required:true,
        },

        customerName:{
            type:String,
            default:"Customer",
        },

        businessId:{
            type:String,
            required:true,
        },

        businessName:{
            type:String,
            required:true,
        },

        riderId:{
            type:String,
            default:null,
        },

        riderUserId:{
            type:String,
            default:null,
        },

        riderPhone:{
            type:String,
            default:null,
        },

        riderName:{
            type:String,
            default:null,
        },

        distance:{
            type:Number,
            required:true,
        },

        riderAmount:{
            type:Number,
            required:true,
        },

        services:[
            {
                serviceId:{
                    type:String,
                    required:true,
                },
                name:{
                    type:String,
                    required:true,
                },
                price:{
                    type:Number,
                    required:true,
                },
                quantity:{
                    type:Number,
                    required:true,
                },
            }
        ],

        subtotal:{
            type:Number,
            required:true,
        },

        deliveryFee:{
            type:Number,
            required:true,
        },

        platformFee:{
            type:Number,
            required:true,
        },

        totalAmount:{
            type:Number,
            required:true,
        },

        addressId:{
            type:String,
            required:true,
        },

        deliveryAddress:{
            formattedAddress:{
                type:String,
                required:true,
            },
            mobile:{
                type:String,
                required:true,
            },
            latitude:{
                type:Number,
                required:true,
            },
            longitude:{
                type:Number,
                required:true,
            },
        },

        status:{
            type:String,
            enum:[
                "placed",
                "accepted",
                "preparing",
                "ready_for_rider",
                "wait for rider",
                "rider_assigned",
                "picked_up",
                "reached",
                "delivered",
                "canceled"
            ],
            default:"placed",
        },

        reachedAt:{
            type:Date,
            default:null,
        },

        pickedUpAt:{
            type:Date,
            default:null,
        },

        deliveredAt:{
            type:Date,
            default:null,
        },

        paymentMethod:{
            type:String,
            enum:["razorpay", "cod"],
            required:true,
        },

        paymentStatus:{
            type:String,
            enum:["pending","paid","failed"],
            default:"pending",
        },

        codOtpIssuedAt:{
            type:Date,
            default:null,
        },

        codOtpAttempts:{
            type:Number,
            default:0,
        },

        codOtpVerifiedAt:{
            type:Date,
            default:null,
        },

        codCashCollectedAt:{
            type:Date,
            default:null,
        },

        codCashRemittedAt:{
            type:Date,
            default:null,
        },

        codRiderEarningPaidAt:{
            type:Date,
            default:null,
        },

        codCashRemittanceReference:{
            type:String,
            default:null,
        },

        expiresAt:{
            type:Date,
            index:{expireAfterSeconds:0},
        },
    },
    {
        timestamps:true,
    }
);

export default mongoose.model<IOrder>("Order", OrderSchema);
