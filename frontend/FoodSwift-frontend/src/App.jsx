
import { useState } from "react";

import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useLocation,
} from "react-router-dom";

// Components
import Header from "./components/header";
import ProtectedRoute from "./components/ProtectedRoute";

// Authentication
import LoginModel from "./pages/LoginModel";
import RegistrationModel from "./pages/RegistrationModel";

// Landing Page
import LandingPage from "./pages/LandingPage";

// Customer Pages
import CustomerHome from "./pages/CustomerHome";
import RestaurantMenu from "./pages/RestaurantMenu";
import CustomerProfile from "./pages/CustomerProfile";
import Cart from "./pages/Cart";
import Checkout from "./pages/Checkout";
import MyOrders from "./pages/MyOrders";
import SavedAddresses from "./pages/SavedAddresses";
import OrderRating from "./pages/OrderRating";
import HelpSupport from "./pages/HelpSupport";

// Partner Dashboards
import RestaurantOwnerDashboard from "./pages/RestaurantOwnerDashboard";
import DeliveryPartnerDashboard from "./pages/DeliveryPartnerDashboard";
import DeliveryPartnerProfile from "./pages/DeliveryPartnerProfile";

// Admin
import AdminDashboard from "./pages/AdminDashboard";

// Other Pages
import ResetPassword from "./pages/ResetPassword";
import Chatbot from "./pages/Chatbot";

function AppContent() {
  // Authentication popup states
  const [showLogin, setShowLogin] = useState(false);
  const [showRegistration, setShowRegistration] = useState(false);

  const location = useLocation();

  // Page detection
  const isLandingPage = location.pathname === "/";
  const isMenuPage = location.pathname === "/menu";

  const isRatingPage =
    location.pathname.startsWith("/rate-order/");

  const isAuthenticationPage =
    location.pathname === "/login" ||
    location.pathname.startsWith("/register/");

  // =========================================
  // OPEN LOGIN POPUP
  // =========================================

  const openLogin = () => {
    setShowRegistration(false);
    setShowLogin(true);
  };

  // =========================================
  // OPEN REGISTRATION POPUP
  // =========================================

  const openRegister = () => {
    setShowLogin(false);
    setShowRegistration(true);
  };

  // =========================================
  // CLOSE LOGIN POPUP
  // =========================================

  const closeLogin = () => {
    setShowLogin(false);
  };

  // =========================================
  // CLOSE REGISTRATION POPUP
  // =========================================

  const closeRegister = () => {
    setShowRegistration(false);
  };

  // =========================================
  // CUSTOMER-FACING CHATBOT
  // =========================================

  const showChatbot = [
    "/home",
    "/menu",
    "/profile",
    "/cart",
    "/checkout",
    "/my-orders",
    "/addresses",
    "/help-support",
  ].includes(location.pathname);

  return (
    <div>
      {/* =====================================
          MAIN APPLICATION HEADER
          Hidden on public landing page
      ===================================== */}

      {!isLandingPage &&
        !isMenuPage &&
        !isRatingPage &&
        !isAuthenticationPage && (
          <Header
            openLogin={openLogin}
            openRegister={openRegister}
          />
        )}

      {/* =====================================
          COMMON LOGIN POPUP
      ===================================== */}

      {showLogin && (
        <LoginModel
          closeLogin={closeLogin}
          openRegister={openRegister}
        />
      )}

      {/* =====================================
          COMMON REGISTRATION POPUP
      ===================================== */}

      {showRegistration && (
        <RegistrationModel
          closeRegister={closeRegister}
          openLogin={openLogin}
        />
      )}

      {/* =====================================
          APPLICATION ROUTES
      ===================================== */}

      <Routes>
        {/* Public FoodSwift Landing Page */}

        <Route
          path="/"
          element={
            <LandingPage
              openLogin={openLogin}
              openRegister={openRegister}
            />
          }
        />

        {/* =================================
            CUSTOMER HOMEPAGE
            PUBLIC ACCESS
            Customers remain here after logout
        ================================= */}

        <Route
            path="/home"
            element={<CustomerHome openLogin={openLogin} />}
        />

        {/* Restaurant Menu */}

        <Route
          path="/menu"
          element={<RestaurantMenu openLogin={openLogin} />}
        />

        {/* =================================
            LEGACY AUTHENTICATION ROUTES
        ================================= */}

        <Route
          path="/register/customer"
          element={<Navigate to="/" replace />}
        />

        <Route
          path="/register/restaurant"
          element={<Navigate to="/" replace />}
        />

        <Route
          path="/register/delivery"
          element={<Navigate to="/" replace />}
        />

        <Route
          path="/login"
          element={<Navigate to="/" replace />}
        />

        {/* =================================
            CUSTOMER ORDER RATING
        ================================= */}

        <Route
          path="/rate-order/:orderId"
          element={<OrderRating />}
        />

        {/* =================================
            PROTECTED CUSTOMER PAGES
        ================================= */}

        <Route
          path="/profile"
          element={
            <ProtectedRoute allowedRole="customer">
              <CustomerProfile />
            </ProtectedRoute>
          }
        />

        <Route
          path="/cart"
          element={
            <ProtectedRoute allowedRole="customer">
              <Cart />
            </ProtectedRoute>
          }
        />

        <Route
          path="/checkout"
          element={
            <ProtectedRoute allowedRole="customer">
              <Checkout />
            </ProtectedRoute>
          }
        />

        <Route
          path="/my-orders"
          element={
            <ProtectedRoute allowedRole="customer">
              <MyOrders />
            </ProtectedRoute>
          }
        />

        <Route
          path="/addresses"
          element={
            <ProtectedRoute allowedRole="customer">
              <SavedAddresses />
            </ProtectedRoute>
          }
        />

        <Route
          path="/help-support"
          element={
            <ProtectedRoute allowedRole="customer">
              <HelpSupport />
            </ProtectedRoute>
          }
        />

        {/* =================================
            RESTAURANT OWNER DASHBOARD
        ================================= */}

        <Route
          path="/restaurant-dashboard"
          element={
            <ProtectedRoute allowedRole="restaurant_owner">
              <RestaurantOwnerDashboard />
            </ProtectedRoute>
          }
        />

        {/* =================================
            DELIVERY PARTNER DASHBOARD
        ================================= */}

        <Route
          path="/delivery-dashboard"
          element={
            <ProtectedRoute allowedRole="delivery_partner">
              <DeliveryPartnerDashboard />
            </ProtectedRoute>
          }
        />

        <Route
          path="/delivery-partner/profile"
          element={
            <ProtectedRoute allowedRole="delivery_partner">
              <DeliveryPartnerProfile />
            </ProtectedRoute>
          }
        />
        {/* =================================
            ADMIN DASHBOARD
        ================================= */}

        <Route
          path="/admin-dashboard"
          element={
            <ProtectedRoute
              allowedRoles={["admin", "staff"]}
            >
              <AdminDashboard />
            </ProtectedRoute>
          }
        />

        {/* =================================
            SUPPORT STAFF DASHBOARD
        ================================= */}

        <Route
          path="/support-dashboard"
          element={
            <ProtectedRoute
              allowedRoles={[
                "admin",
                "support_manager",
                "support_agent",
              ]}
            >
              <HelpSupport />
            </ProtectedRoute>
          }
        />

        {/* =================================
            PASSWORD RESET
        ================================= */}

        <Route
          path="/reset-password/:uid/:token"
          element={<ResetPassword />}
        />

        {/* =================================
            UNKNOWN ROUTES
        ================================= */}

        <Route
          path="*"
          element={<Navigate to="/" replace />}
        />
      </Routes>

      {/* =====================================
          FOODSWIFT AI CHATBOT
      ===================================== */}

      {!isAuthenticationPage && showChatbot && (
        <Chatbot />
      )}
    </div>
  );
}

// =========================================
// MAIN APP
// =========================================

function App() {
  return (
    <BrowserRouter>
      <AppContent />
    </BrowserRouter>
  );
}

export default App;
