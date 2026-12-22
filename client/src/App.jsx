import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import ScrollToTop from "./components/ScrollToTop";
import LoadingBar from "./components/LoadingBar";
import RouteLoader from "./components/brand/RouteLoader";
import ErrorBoundary from "./components/ErrorBoundary";
import { Provider, useSelector } from "react-redux";
import { GoogleOAuthProvider } from "@react-oauth/google";
import store from "./redux/store";
import { ADMIN_PATH } from "./config/adminPath";
import useCartSync from "./hooks/useCartSync";
import useWishlistSync from "./hooks/useWishlistSync";
import Layout from "./components/Layout";
const AdminLayout = lazy(() => import("./components/AdminLayout"));

// Lazy-loaded pages for code splitting
const Home = lazy(() => import("./pages/Home"));
const Shirts = lazy(() => import("./pages/Shirts"));
const Trousers = lazy(() => import("./pages/Trousers"));
const ProductDetail = lazy(() => import("./pages/ProductDetail"));
const Cart = lazy(() => import("./pages/Cart"));
const About = lazy(() => import("./pages/About"));
const Contact = lazy(() => import("./pages/Contact"));
const PaymentSuccess = lazy(() => import("./pages/PaymentSuccess"));
const Login = lazy(() => import("./pages/Login"));
const Register = lazy(() => import("./pages/Register"));
const Profile = lazy(() => import("./pages/Profile"));
const Wishlist = lazy(() => import("./pages/Wishlist"));
const SizeGuide = lazy(() => import("./pages/SizeGuide"));
const Orders = lazy(() => import("./pages/Orders"));
const ShippingInfo = lazy(() => import("./pages/ShippingInfo"));
const ReturnsExchange = lazy(() => import("./pages/ReturnsExchange"));
const Terms = lazy(() => import("./pages/Terms"));
const Privacy = lazy(() => import("./pages/Privacy"));
const FAQ = lazy(() => import("./pages/FAQ"));
const NotFound = lazy(() => import("./pages/NotFound"));

const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const AdminProducts = lazy(() => import("./pages/AdminProducts"));
const AdminOrders = lazy(() => import("./pages/AdminOrders"));
const AdminUsers = lazy(() => import("./pages/AdminUsers"));
const AdminSettings = lazy(() => import("./pages/AdminSettings"));
const AdminCoupons = lazy(() => import("./pages/AdminCoupons"));
const AdminPopups = lazy(() => import("./pages/AdminPopups"));
import { MotionConfig } from "framer-motion";
import { ThemeProvider } from "./context/ThemeContext";
import { ConfirmProvider } from "./context/ConfirmContext";
import ModalAlert from "./components/ModalAlert";

// Keep cart/wishlist Redux subscriptions isolated so bag/heart clicks never re-render the route tree.
function AccountSync() {
  useCartSync();
  useWishlistSync();
  return null;
}

function AppRoutes() {
  // Admin pages exist only for a signed-in admin; for anyone else the path is an ordinary 404
  const isAdmin = useSelector((s) => !!s.auth.token && s.auth.user?.role === "admin");
  const { pathname } = useLocation();
  return (
    <>
    <AccountSync />
    <ScrollToTop />
    <LoadingBar />
    <ErrorBoundary resetKey={pathname}>
    <Suspense fallback={<RouteLoader />}>
      <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="shirts" element={<Shirts />} />
        <Route path="trousers" element={<Trousers />} />
        <Route path="product/:id" element={<ProductDetail />} />
        <Route path="cart" element={<Cart />} />
        <Route path="about" element={<About />} />
        <Route path="contact" element={<Contact />} />
        <Route path="payment-success" element={<PaymentSuccess />} />
        <Route path="login" element={<Login />} />
        <Route path="register" element={<Register />} />
        <Route path="wishlist" element={<Wishlist />} />
        <Route path="size-guide" element={<SizeGuide />} />
        <Route path="orders" element={<Orders />} />
        <Route path="profile" element={<Profile />} />
        <Route path="shipping" element={<ShippingInfo />} />
        <Route path="returns" element={<ReturnsExchange />} />
        <Route path="terms" element={<Terms />} />
        <Route path="privacy" element={<Privacy />} />
        <Route path="terms-of-use" element={<Navigate to="/terms" replace />} />
        <Route path="terms-and-conditions" element={<Navigate to="/terms" replace />} />
        <Route path="privacy-policy" element={<Navigate to="/privacy" replace />} />
        <Route path="refund-policy" element={<Navigate to="/returns" replace />} />
        <Route path="shipping-policy" element={<Navigate to="/shipping" replace />} />
        <Route path="faq" element={<FAQ />} />
        <Route path="*" element={<NotFound />} />
      </Route>

      {isAdmin && (
        <Route path={ADMIN_PATH} element={<AdminLayout />}>
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<AdminDashboard />} />
          <Route path="products" element={<AdminProducts />} />
          <Route path="orders" element={<AdminOrders />} />
          <Route path="users" element={<AdminUsers />} />
          <Route path="coupons" element={<AdminCoupons />} />
          <Route path="popups" element={<AdminPopups />} />
          <Route path="settings" element={<AdminSettings />} />
        </Route>
      )}

      {/* Top-level catch-all for non-Layout routes */}
      <Route path="*" element={<Layout />}>
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
    </Suspense>
    </ErrorBoundary>
    </>
  );
}

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";

export default function App() {
  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <Provider store={store}>
        <ThemeProvider>
          <ConfirmProvider>
            <MotionConfig reducedMotion="user">
              <BrowserRouter>
                <ErrorBoundary>
                  <AppRoutes />
                </ErrorBoundary>
                <ModalAlert />
              </BrowserRouter>
            </MotionConfig>
          </ConfirmProvider>
        </ThemeProvider>
      </Provider>
    </GoogleOAuthProvider>
  );
}
