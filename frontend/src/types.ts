export interface User {
  _id: string;
  name: string;
  email: string;
  image: string;
  role: string | null;
}

export interface Location {
  latitude: number;
  longitude: number;
  formattedAddress: string;
  accuracy?: number;
  precision?: "precise" | "approximate" | "unknown";
}

export interface AppContextType {
  user: User | null;
  pendingRiderOrderId: string | null;
  clearPendingRiderOrder: () => void;
  isAuth: boolean;
  loading: boolean;
  location: Location | null;
  setLocation: (location: Location | null) => void;
  loadingLocation: boolean;
  setLoadingLocation: (loading: boolean) => void;
  locationError: string | null;
  city: string;
  setCity: (city: string) => void;
  refreshLocation: (showErrorToast?: boolean) => Promise<Location | null>;
  setUser: React.Dispatch<React.SetStateAction<User | null>>;
  setIsAuth: React.Dispatch<React.SetStateAction<boolean>>;
  setLoading: React.Dispatch<React.SetStateAction<boolean>>;
  logout: () => Promise<void>;
  cart : ICart[] | null;
  fetchCart: ()=>Promise<void>;
  subTotal: number;
  quantity: number;
}

export interface IBusiness{
   _id:string;
    name : string;
    description?:string;
    image:string;
    ownerId:string;
    phone:number;
    isVerified:boolean;
    categoryId?: string | null;
    categoryName?: string | null;

    autoLocation:{
        type: "Point",
        coordinates: [number, number];
        formattedAddress:string;
    }
    isOpen:boolean;
    createdAt:Date;
}


export interface IServiceList {
    _id: string;
    businessId : string;
    name : string;
    description : string;
    image : string;
    price : number;
    isAvailable : boolean;
    createdAt : Date;
    updatedAt : Date;
}

export interface ICart {
    userId: string;
    businessId:string | IBusiness;
    serviceId:string | IServiceList;
    quantity:number;
    createdAt:Date;
    updatedAt:Date;
}


export interface IOrder {
    _id:string;
    userId:string;
    customerName?: string;
    businessId:string;
    businessName:string;
    businessAddress?: string;
    businessLocation?: {
        latitude: number;
        longitude: number;
    } | null;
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
    reachedAt?: string | null;
    pickedUpAt?: string | null;
    deliveredAt?: string | null;
    paymentMethod:"razorpay" | "cod";
    paymentStatus:"pending" | "paid" | "failed";
    deliveryOtp?: string;
    codCashCollectedAt?: string | null;
    expiresAt?: Date | null;
    createdAt : Date;
    updatedAt: Date;
}