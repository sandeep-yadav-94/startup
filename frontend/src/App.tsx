import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import Home from "./pages/Home";
import Login from "./pages/Login";
import { Toaster } from "react-hot-toast";
import PublicRoute from "./components/publicRoute";
import ProtectedRoute from "./components/protectedRoute";
import SelectRole from "./pages/SelectRole";
import Navbar from "./components/navbar";
import Account from "./pages/Account";
import { useAppData } from "./context/AppContext";
import Business from "./pages/business";
import BusinessDetails from "./pages/BusinessDetails";
import Cart from "./pages/Cart";
import Address from "./pages/Address";
import Checkout from "./pages/Checkout";
import PaymentSuccess from "./pages/PaymentSuccess";
import Orders from "./pages/Orders";
import OrderPage from "./pages/OrderPage";
import RiderDashboard from "./pages/RiderDashboard";
import AdminDashboard from "./pages/AdminDashboard";
import DownloadApp from "./pages/DownloadApp";

const App = () => {

  const {user, loading} = useAppData();
  const isDownloadPage = window.location.pathname === "/download";

  if(loading){
    return <h1 className="text-2xl font-bold text-red-500 text-center mt-56">Loading...</h1>
  }

  if(user?.role === "admin" && !isDownloadPage){
    return (
      <BrowserRouter>
        <Routes>
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
        <Toaster />
      </BrowserRouter>
    );
  }

  if(user && user.role === "merchant" && !isDownloadPage){
    return (
      <>
        <Business />
        <Toaster />
      </>
    );
  }


  if(user && user.role === "rider" && !isDownloadPage){
    return (
      <>
        <RiderDashboard />
        <Toaster />
      </>
    );
  }



  return (
    <>
      {/* use protected routes and public routes */}
      <BrowserRouter>
      <Navbar/>
        <Routes>
          <Route element={<PublicRoute />}>
            <Route path="/login" element={<Login />} />
          </Route>
          <Route path="/download" element={<DownloadApp />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/" element={<Home />} />
            <Route path="/orders" element={<Orders />} />
             <Route path="/orders/:id" element={<OrderPage />} />
             <Route path="/address" element={<Address />} />
            <Route path="/checkout" element={<Checkout />} />
            <Route path="/payment-success/:paymentId" element={<PaymentSuccess />} />
            <Route path="/select-role" element={<SelectRole/>} />
            <Route path="/account" element={<Account/>} />
            <Route path="/business/:id" element={<BusinessDetails />} />
            <Route path="/cart" element={<Cart />} />
          </Route>
        </Routes>
        <Toaster />
      </BrowserRouter>
    </>
  );
};

export default App;