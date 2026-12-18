import axios from "axios";
import { useEffect, useRef, useState } from "react";
import { riderService } from "../main";
import toast from "react-hot-toast";
import { motion, useReducedMotion } from "framer-motion";
import { FiCheckCircle, FiMapPin, FiTruck } from "react-icons/fi";

interface Props{
  orderId : string;
  onResolved: () => void;
}

const RiderOrderRequest = ({orderId, onResolved}: Props) => {

  const [accepting, setAccepting] = useState(false);
  const shouldReduceMotion = useReducedMotion();
  const callbacks = useRef({ onResolved });

  useEffect(() => {
    callbacks.current = { onResolved };
  }, [onResolved]);

  const acceptOrder = async() => {
    if (accepting) return;
    setAccepting(true);
    try {
      await axios.post(`${riderService}/api/rider/accept/${orderId}`, {}, {
        headers : {
          Authorization : `Bearer ${localStorage.getItem("token")}`,
        }
      })
      toast.success("Order accepted");
      callbacks.current.onResolved();
    } catch (error: unknown) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message
        : undefined;
      toast.error(typeof message === "string" ? message : "Could not accept this order");
      callbacks.current.onResolved();
    }finally{
      setAccepting(false);
    }
  }

  return (
    <motion.article
      initial={shouldReduceMotion ? false : { opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.3 }}
      className="overflow-hidden rounded-[1.4rem] border border-[#DCE9DE] bg-white shadow-[0_16px_44px_-32px_rgba(47,86,59,0.65)]"
    >
      <div className="flex items-center justify-between gap-3 bg-[#F0F6F0] px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-lg text-[#557A69] shadow-sm"><FiTruck /></span>
          <div>
            <p className="text-sm font-bold text-[#344C3B]">New delivery request</p>
            <p className="mt-0.5 text-xs text-[#819087]">Nearby partner order</p>
          </div>
        </div>
        <span className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[#557A69]">Ready to accept</span>
      </div>
      <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-[#66736B]">
            <FiMapPin className="text-[#8D9A91]" />
            <span>Order <span className="font-semibold text-[#35463A]">#{orderId.slice(-6)}</span></span>
          </div>
        </div>
        <button
          disabled={accepting}
          onClick={acceptOrder}
          className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#557A69] px-4 text-sm font-bold text-white shadow-[0_10px_22px_-14px_rgba(63,105,78,0.8)] transition hover:-translate-y-0.5 hover:bg-[#456653] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
        >
          {accepting ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <FiCheckCircle />}
          {accepting ? "Accepting delivery..." : "Accept delivery"}
        </button>
      </div>
    </motion.article>
  )
}

export default RiderOrderRequest
