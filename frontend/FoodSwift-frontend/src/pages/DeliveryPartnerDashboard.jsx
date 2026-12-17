
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import API_BASE_URL from "../config/api";
import "./DeliveryPartnerDashboard.css";

const API_URL = API_BASE_URL;

const STATUS_LABELS = {
  placed: "Order Placed",
  confirmed: "Confirmed",
  preparing: "Preparing",
  ready: "Ready for Pickup",
  out_for_delivery: "Out for Delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

const GPS_SHARING_STATUSES = [
  "confirmed",
  "preparing",
  "ready",
  "out_for_delivery",
];

const ACTIVE_ORDER_STATUSES = [
  "confirmed",
  "preparing",
  "ready",
  "out_for_delivery",
];

/* =========================================
   API HELPERS
========================================= */

async function fetchAPI(endpoint, token, options = {}) {
  const response = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  const data = await response.json().catch(() => null);

  if (response.status === 401) {
    throw new Error("Your session has expired. Please log in again.");
  }

  if (response.status === 403) {
    throw new Error("You are not authorized to perform this action.");
  }

  if (!response.ok) {
    const detail = data?.detail || data?.message;

    const validationErrors =
      data && typeof data === "object" && !detail
        ? Object.values(data).flat().join(" ")
        : "";

    throw new Error(
      detail || validationErrors || `Request failed (${response.status}).`
    );
  }

  return data;
}

function getList(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.results)) return data.results;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

/* =========================================
   FORMATTING HELPERS
========================================= */

function getStatus(order) {
  return String(order.status || "unknown").toLowerCase();
}

function formatStatus(status) {
  return (
    STATUS_LABELS[status] ||
    String(status)
      .replaceAll("_", " ")
      .replace(/\b\w/g, (char) => char.toUpperCase())
  );
}

function formatCurrency(amount) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(amount || 0));
}

function formatDate(date) {
  if (!date) return "—";

  const parsedDate = new Date(date);

  if (Number.isNaN(parsedDate.getTime())) return "—";

  return parsedDate.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function getOrderTotal(order) {
  return order.total_amount ?? order.total_price ?? order.total ?? 0;
}

function getRestaurantName(order) {
  return order.restaurant_name || order.restaurant?.name || "Restaurant";
}

function getCustomerName(order) {
  return (
    order.customer?.name ||
    order.customer_name ||
    order.user?.name ||
    "Customer"
  );
}

function getOrderItems(order) {
  if (!Array.isArray(order.items)) return [];

  return order.items.map((item) => {
    const name =
      item.food_name ||
      item.item_name ||
      item.menu_item_name ||
      item.menu_item?.name ||
      item.name ||
      "Food item";

    return `${name} × ${item.quantity || 1}`;
  });
}

function getStatusAction(order) {
  const status = getStatus(order);

  if (status === "ready") {
    return {
      nextStatus: "out_for_delivery",
      label: "Start Delivery",
    };
  }

  if (status === "out_for_delivery") {
    return {
      nextStatus: "delivered",
      label: "Mark as Delivered",
    };
  }

  return null;
}

/* =========================================
   LOCATION HELPERS
========================================= */

function readCoordinates(source) {
  if (!source || typeof source !== "object") return null;

  const latitude = source.latitude ?? source.lat;

  const longitude =
    source.longitude ??
    source.lng ??
    source.lon ??
    source.long;

  if (
    latitude === null ||
    latitude === undefined ||
    longitude === null ||
    longitude === undefined
  ) {
    return null;
  }

  const lat = Number(latitude);
  const lng = Number(longitude);

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }

  return {
    latitude: lat,
    longitude: lng,
  };
}

function coordinateText(location) {
  if (!location) return "";

  return `${location.latitude},${location.longitude}`;
}

function getRestaurantCoordinates(order) {
  const restaurant = order.restaurant || {};

  return (
    readCoordinates(restaurant) ||
    readCoordinates(order.restaurant_location) ||
    readCoordinates({
      latitude: order.restaurant_latitude ?? order.pickup_latitude,
      longitude: order.restaurant_longitude ?? order.pickup_longitude,
    })
  );
}

function getCustomerCoordinates(order) {
  const customer = order.customer || {};

  const candidates = [
    order.customer_address,
    order.shipping_address,
    order.dropoff_location,
    customer.address,
    customer.default_address,
    order.saved_address,
  ];

  for (const candidate of candidates) {
    const coordinates = readCoordinates(candidate);

    if (coordinates) return coordinates;
  }

  // These fields represent the customer's destination.
  // Do not use delivery_latitude / delivery_longitude here:
  // those fields represent the delivery partner's GPS location.

  return readCoordinates({
    latitude:
      order.customer_latitude ??
      order.address_latitude ??
      order.dropoff_latitude ??
      order.delivery_address_latitude,

    longitude:
      order.customer_longitude ??
      order.address_longitude ??
      order.dropoff_longitude ??
      order.delivery_address_longitude,
  });
}

function getRestaurantAddress(order) {
  const address =
    order.restaurant_address ||
    order.restaurant?.address;

  if (typeof address === "string") {
    return address.trim();
  }

  if (address && typeof address === "object") {
    return (
      address.full_address ||
      address.address ||
      address.formatted_address ||
      ""
    );
  }

  return "";
}

function getCustomerAddress(order) {
  const address =
    order.delivery_address ||
    order.customer_address ||
    order.shipping_address;

  if (typeof address === "string") {
    return address.trim();
  }

  if (address && typeof address === "object") {
    return (
      address.full_address ||
      address.address ||
      address.formatted_address ||
      ""
    );
  }

  return "";
}

/* =========================================
   GOOGLE MAPS HELPERS
========================================= */

function createGoogleDirectionsUrl(origin, destination) {
  const params = new URLSearchParams({
    api: "1",
    origin: origin || "My Location",
    destination,
    travelmode: "driving",
  });

  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

function createEmbeddedRouteUrl(origin, destination) {
  const params = new URLSearchParams({
    f: "d",
    source: "s_d",
    saddr: origin,
    daddr: destination,
    output: "embed",
  });

  return `https://maps.google.com/maps?${params.toString()}`;
}

function createEmbeddedDestinationUrl(destination) {
  const params = new URLSearchParams({
    q: destination,
    output: "embed",
  });

  return `https://maps.google.com/maps?${params.toString()}`;
}

/* =========================================
   LIVE DELIVERY MAP
========================================= */

function LiveDeliveryMap({ order, currentLocation }) {
  const status = getStatus(order);

  const isOutForDelivery = status === "out_for_delivery";

  const restaurantName = getRestaurantName(order);
  const restaurantAddress = getRestaurantAddress(order);
  const customerAddress = getCustomerAddress(order);

  const restaurantCoordinates = getRestaurantCoordinates(order);
  const customerCoordinates = getCustomerCoordinates(order);

  const restaurantDestination =
    coordinateText(restaurantCoordinates) ||
    restaurantAddress;

  const customerDestination =
    coordinateText(customerCoordinates) ||
    customerAddress;

  // Before pickup: restaurant is the destination.
  // After pickup: customer is the destination.

  const destination = isOutForDelivery
    ? customerDestination
    : restaurantDestination;

  const destinationName = isOutForDelivery
    ? "Customer"
    : restaurantName;

  const origin = coordinateText(currentLocation);

  const destinationAvailable = Boolean(destination);
  const routeAvailable = Boolean(origin && destination);

  const mapUrl = !destinationAvailable
    ? ""
    : routeAvailable
      ? createEmbeddedRouteUrl(origin, destination)
      : createEmbeddedDestinationUrl(destination);

  const restaurantDirectionsUrl = restaurantDestination
    ? createGoogleDirectionsUrl(
        origin || "My Location",
        restaurantDestination
      )
    : "";

  const customerDirectionsUrl = customerDestination
    ? createGoogleDirectionsUrl(
        origin || "My Location",
        customerDestination
      )
    : "";

  return (
    <section className="delivery-live-map">
      <div className="delivery-live-map-header">
        <div>
          <h3>Delivery Route</h3>
          <p>Order #{order.id}</p>
        </div>

        <span
          className={`delivery-status ${
            isOutForDelivery ? "status-delivered" : ""
          }`}
        >
          {isOutForDelivery ? "Customer Drop-off" : "Restaurant Pickup"}
        </span>
      </div>

      <div className="delivery-map-locations">
        <div className="delivery-map-location">
          <strong className="delivery-map-pickup">
            Pickup: {restaurantName}
          </strong>

          <p>
            {restaurantAddress ||
              (restaurantCoordinates
                ? coordinateText(restaurantCoordinates)
                : "Restaurant address not available")}
          </p>
        </div>

        <div className="delivery-map-location">
          <strong className="delivery-map-dropoff">
            Drop-off: Customer
          </strong>

          <p>
            {customerAddress ||
              (customerCoordinates
                ? coordinateText(customerCoordinates)
                : "Customer address not available")}
          </p>
        </div>
      </div>

      {currentLocation ? (
        <p className="delivery-map-current-location">
          Your current location:{" "}
          {currentLocation.latitude.toFixed(5)},{" "}
          {currentLocation.longitude.toFixed(5)}
        </p>
      ) : (
        <p className="delivery-map-current-location">
          Waiting for GPS permission. Allow location access to show your
          current position and calculate the route.
        </p>
      )}

      {destinationAvailable ? (
        <>
          <div className="delivery-map-route-label">
            {routeAvailable
              ? `Route: Your location → ${destinationName}`
              : `Map destination: ${destinationName}`}
          </div>

          <div className="delivery-map-stage">
            <iframe
              title={`Delivery route for order ${order.id}`}
              src={mapUrl}
              width="100%"
              height="100%"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
            />
          </div>

          {!routeAvailable && (
            <div className="delivery-map-unavailable">
              <div>
                <strong>Waiting for your current GPS location</strong>
                <p>
                  The destination map is available. Once your device location
                  is received, the route preview can use your current position.
                </p>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="delivery-map-unavailable">
          <div>
            <strong>Destination address unavailable</strong>
            <p>
              Please check that the restaurant address or customer delivery
              address is included in the order API response.
            </p>
          </div>
        </div>
      )}

      <div className="delivery-map-actions">
        {restaurantDirectionsUrl && (
          <a
            href={restaurantDirectionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="delivery-map-button delivery-map-button-pickup"
          >
            Navigate to Restaurant ↗
          </a>
        )}

        {customerDirectionsUrl && (
          <a
            href={customerDirectionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="delivery-map-button delivery-map-button-dropoff"
          >
            Navigate to Customer ↗
          </a>
        )}
      </div>

      {!currentLocation && destinationAvailable && (
        <p className="delivery-map-gps-note">
          Google Maps navigation will use your device location when available.
        </p>
      )}
    </section>
  );
}

/* =========================================
   MOBILE BOTTOM NAVIGATION
========================================= */

function MobileBottomNavigation({
  activeSection,
  onNavigate,
}) {
  const navigationItems = [
    {
      id: "home",
      label: "Home",
      icon: "⌂",
      target: "delivery-home",
    },
    {
      id: "orders",
      label: "Orders",
      icon: "▤",
      target: "delivery-orders",
    },
    {
      id: "earnings",
      label: "Earnings",
      icon: "₹",
      target: "delivery-earnings",
    },
    {
      id: "profile",
      label: "Profile",
      icon: "●",
      target: null,
    },
  ];

  return (
    <nav
      className="delivery-mobile-nav"
      aria-label="Delivery partner navigation"
    >
      {navigationItems.map((item) => (
        <button
          key={item.id}
          type="button"
          className={
            activeSection === item.id
              ? "delivery-mobile-nav-item active"
              : "delivery-mobile-nav-item"
          }
          onClick={() => onNavigate(item)}
          aria-current={
            activeSection === item.id ? "page" : undefined
          }
        >
          <span className="delivery-mobile-nav-icon" aria-hidden="true">
            {item.icon}
          </span>

          <span className="delivery-mobile-nav-label">
            {item.label}
          </span>
        </button>
      ))}
    </nav>
  );
}

/* =========================================
   DELIVERY PARTNER DASHBOARD
========================================= */

function DeliveryPartnerDashboard() {
  const navigate = useNavigate();

  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
      return null;
    }
  });

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [earnings, setEarnings] = useState({
    total_earnings: "0.00",
    today_earnings: "0.00",
    monthly_earnings: "0.00",
    pending_earnings: "0.00",
    paid_earnings: "0.00",
    completed_deliveries: 0,
  });

  const [earningsHistory, setEarningsHistory] = useState([]);
  const [earningsLoading, setEarningsLoading] = useState(true);
  const [earningsError, setEarningsError] = useState("");

  const [activeTab, setActiveTab] = useState("all");
  const [activeMobileSection, setActiveMobileSection] = useState("home");

  const [updatingOrderId, setUpdatingOrderId] = useState(null);
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");

  const [currentLocation, setCurrentLocation] = useState(null);

  const [gpsStatus, setGpsStatus] = useState({
    type: "idle",
    message: "Location sharing starts when you have an active order.",
  });

  /* =========================================
     MOBILE NAVIGATION
  ========================================= */

  const handleMobileNavigation = useCallback(
    (item) => {
      if (item.id === "profile") {
        navigate("/delivery-partner/profile");
        return;
      }

      setActiveMobileSection(item.id);

      const target = document.getElementById(item.target);

      if (target) {
        target.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }
    },
    [navigate]
  );

  /* =========================================
     ACTIVE ORDER IDENTIFIERS
  ========================================= */

  const activeOrderIds = orders
    .filter((order) =>
      ACTIVE_ORDER_STATUSES.includes(getStatus(order))
    )
    .map((order) => order.id)
    .filter(Boolean)
    .join(",");

  const locationSharingOrderIds = orders
    .filter((order) =>
      GPS_SHARING_STATUSES.includes(getStatus(order))
    )
    .map((order) => order.id)
    .filter(Boolean)
    .join(",");

  /* =========================================
     LOAD ORDERS
  ========================================= */

  const loadOrders = useCallback(async (showLoader = true) => {
    const token = localStorage.getItem("accessToken");

    if (!token) {
      setError("Please log in to view your deliveries.");
      setLoading(false);
      return;
    }

    if (showLoader) setLoading(true);

    setError("");

    try {
      const data = await fetchAPI("/orders/delivery/", token);

      setOrders(getList(data));

      setUser(() => {
        try {
          return JSON.parse(localStorage.getItem("user") || "null");
        } catch {
          return null;
        }
      });
    } catch (err) {
      setError(err.message || "Unable to load deliveries.");
    } finally {
      setLoading(false);
    }
  }, []);

  /* =========================================
     LOAD EARNINGS
  ========================================= */

  const loadEarnings = useCallback(async (showLoader = true) => {
    const token = localStorage.getItem("accessToken");

    if (!token) {
      setEarningsError("Please log in to view your earnings.");
      setEarningsLoading(false);
      return;
    }

    if (showLoader) setEarningsLoading(true);

    setEarningsError("");

    try {
      const data = await fetchAPI(
        "/orders/delivery/earnings/",
        token
      );

      setEarnings((previous) => ({
        ...previous,
        ...(data?.summary || {}),
      }));

      setEarningsHistory(
        Array.isArray(data?.history) ? data.history : []
      );
    } catch (err) {
      setEarningsError(
        err.message || "Unable to load earnings."
      );
    } finally {
      setEarningsLoading(false);
    }
  }, []);

  /* =========================================
     REFRESH DASHBOARD
  ========================================= */

  const refreshDashboard = useCallback(async () => {
    await Promise.all([
      loadOrders(),
      loadEarnings(),
    ]);
  }, [loadOrders, loadEarnings]);

  /* =========================================
     INITIAL AUTHENTICATION AND DATA LOAD
  ========================================= */

  useEffect(() => {
    const token = localStorage.getItem("accessToken");

    if (!token) {
      setError(
        "No login token found. Please log in as a delivery partner."
      );

      setLoading(false);
      setEarningsLoading(false);
      return;
    }

    if (!user) {
      setError(
        "Your saved user information is missing. Please log in again."
      );

      setLoading(false);
      setEarningsLoading(false);
      return;
    }

    const role = String(user.role || "")
      .trim()
      .toLowerCase();

    if (role !== "delivery_partner") {
      setError(
        `Wrong account role: "${role || "missing"}". Please log in using a delivery partner account.`
      );

      setLoading(false);
      setEarningsLoading(false);
      return;
    }

    loadOrders();
    loadEarnings();
  }, [user?.role, loadOrders, loadEarnings]);

  /* =========================================
     GPS LOCATION AND SHARING
  ========================================= */

  useEffect(() => {
    if (!activeOrderIds) {
      setGpsStatus({
        type: "idle",
        message: "No active orders. GPS tracking is currently off.",
      });

      setCurrentLocation(null);

      return undefined;
    }

    if (!navigator.geolocation) {
      setGpsStatus({
        type: "error",
        message: "This browser does not support GPS location tracking.",
      });

      return undefined;
    }

    const orderIdsToUpdate = locationSharingOrderIds
      .split(",")
      .map(Number)
      .filter(Number.isFinite);

    const token = localStorage.getItem("accessToken");

    let watchId = null;
    let lastSentAt = 0;
    let sendingLocation = false;
    let stopped = false;

    setGpsStatus({
      type: "waiting",
      message: "Waiting for GPS permission and your device location...",
    });

    const handlePosition = async (position) => {
      if (stopped) return;

      const latitude = Number(
        position.coords.latitude.toFixed(7)
      );

      const longitude = Number(
        position.coords.longitude.toFixed(7)
      );

      const location = {
        latitude,
        longitude,
      };

      setCurrentLocation(location);

      if (orderIdsToUpdate.length === 0) {
        setGpsStatus({
          type: "success",
          message:
            "GPS available. Your current location is ready for the restaurant pickup route. Customer sharing will start when the order enters an active tracking status.",
        });

        return;
      }

      if (!token || sendingLocation) return;

      const now = Date.now();

      // Avoid sending GPS updates too frequently.
      if (lastSentAt && now - lastSentAt < 10000) return;

      sendingLocation = true;
      lastSentAt = now;

      try {
        await Promise.all(
          orderIdsToUpdate.map((orderId) =>
            fetchAPI("/orders/delivery/location/", token, {
              method: "POST",
              body: JSON.stringify({
                order_id: orderId,
                latitude,
                longitude,
              }),
            })
          )
        );

        if (!stopped) {
          setGpsStatus({
            type: "success",
            message: `Your live location is being shared with customers. Last update: ${new Date().toLocaleTimeString("en-IN")}.`,
          });
        }
      } catch (err) {
        if (!stopped) {
          setGpsStatus({
            type: "error",
            message:
              err.message || "Unable to send your GPS location.",
          });
        }
      } finally {
        sendingLocation = false;
      }
    };

    const handleLocationError = (error) => {
      if (stopped) return;

      let message = "Unable to access your device location.";

      if (error.code === error.PERMISSION_DENIED) {
        message =
          "Location permission was denied. Allow location access in your browser settings.";
      } else if (error.code === error.POSITION_UNAVAILABLE) {
        message =
          "Your device location is currently unavailable. Check GPS/location services.";
      } else if (error.code === error.TIMEOUT) {
        message =
          "GPS request timed out. Waiting for another location update.";
      }

      setGpsStatus({
        type: "error",
        message,
      });
    };

    watchId = navigator.geolocation.watchPosition(
      handlePosition,
      handleLocationError,
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 20000,
      }
    );

    return () => {
      stopped = true;

      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
      }
    };
  }, [activeOrderIds, locationSharingOrderIds]);

  /* =========================================
     ORDER STATUS UPDATE
  ========================================= */

  async function updateOrderStatus(order, nextStatus) {
    if (updatingOrderId !== null) return;

    const token = localStorage.getItem("accessToken");

    if (!token) {
      setActionError("Please log in again.");
      return;
    }

    const confirmMessage =
      nextStatus === "out_for_delivery"
        ? `Confirm that you have collected order #${order.id} from the restaurant and are starting delivery?`
        : `Confirm that order #${order.id} has been delivered to the customer?`;

    if (!window.confirm(confirmMessage)) return;

    setUpdatingOrderId(order.id);
    setActionError("");
    setActionMessage("");

    try {
      const updatedOrder = await fetchAPI(
        `/orders/${order.id}/status/`,
        token,
        {
          method: "PATCH",
          body: JSON.stringify({
            status: nextStatus,
          }),
        }
      );

      setActionMessage(
        `Order #${order.id} updated to "${formatStatus(
          updatedOrder?.status || nextStatus
        )}".`
      );

      await Promise.all([
        loadOrders(false),
        loadEarnings(false),
      ]);
    } catch (err) {
      setActionError(
        err.message || "Unable to update this delivery."
      );
    } finally {
      setUpdatingOrderId(null);
    }
  }

  /* =========================================
     LOGOUT
  ========================================= */

  function logout() {
    localStorage.removeItem("accessToken");
    localStorage.removeItem("refreshToken");
    localStorage.removeItem("user");

    navigate("/");
  }

  /* =========================================
     DERIVED ORDER DATA
  ========================================= */

  const activeOrders = orders.filter((order) =>
    ACTIVE_ORDER_STATUSES.includes(getStatus(order))
  );

  const completedOrders = orders.filter(
    (order) => getStatus(order) === "delivered"
  );

  const visibleOrders =
    activeTab === "active"
      ? activeOrders
      : activeTab === "completed"
        ? completedOrders
        : orders;

  /* =========================================
     DASHBOARD UI
  ========================================= */

  return (
    <main className="delivery-dashboard">

      {/* =====================================
          HEADER
      ===================================== */}

      <header className="delivery-header" id="delivery-home">

        <div className="delivery-brand">
          <div className="delivery-brand-icon">F</div>

          <div>
            <h1>FoodSwift</h1>
            <p>Delivery Partner Portal</p>
          </div>
        </div>

        <div className="delivery-account">

          <div className="delivery-avatar">
            {(user?.name || "D")
              .charAt(0)
              .toUpperCase()}
          </div>

          <div className="delivery-account-info">
            <strong>
              {user?.name || "Delivery Partner"}
            </strong>

            <span>Delivery Partner</span>
          </div>

          <button
            type="button"
            className="delivery-profile-button"
            onClick={() => navigate("/delivery-partner/profile")}
          >
            My Profile
          </button>

          <button
            type="button"
            className="delivery-logout"
            onClick={logout}
          >
            Log out
          </button>

        </div>
      </header>

      {/* =====================================
          WELCOME SECTION
      ===================================== */}

      <section className="delivery-welcome">

        <div>
          <span className="delivery-eyebrow">
            PARTNER DASHBOARD
          </span>

          <h2>
            Ready for your next delivery?
          </h2>

          <p>
            Manage assigned orders, collect food, and complete deliveries.
          </p>
        </div>

        <button
          type="button"
          className="delivery-refresh"
          onClick={refreshDashboard}
          disabled={loading || updatingOrderId !== null}
        >
          {loading || earningsLoading
            ? "Refreshing..."
            : "↻ Refresh dashboard"}
        </button>

      </section>

      {/* =====================================
          GPS STATUS
      ===================================== */}

      <section
        className={`delivery-gps-status gps-${gpsStatus.type}`}
        role="status"
        aria-live="polite"
      >
        <strong>
          {gpsStatus.type === "success"
            ? "GPS Location Available"
            : gpsStatus.type === "error"
              ? "GPS Location Issue"
              : gpsStatus.type === "waiting"
                ? "Connecting to GPS"
                : "GPS Location"}
        </strong>

        <p>{gpsStatus.message}</p>
      </section>

      {/* =====================================
          DASHBOARD STATISTICS
      ===================================== */}

      <section className="delivery-stats">

        <article className="delivery-stat-card">
          <span className="delivery-stat-icon">▤</span>

          <p>Total assigned orders</p>

          <strong>{orders.length}</strong>

          <small>Orders visible to you</small>
        </article>

        <article className="delivery-stat-card">
          <span className="delivery-stat-icon">↗</span>

          <p>Active deliveries</p>

          <strong>{activeOrders.length}</strong>

          <small>Orders in progress</small>
        </article>

        <article className="delivery-stat-card">
          <span className="delivery-stat-icon">✓</span>

          <p>Completed deliveries</p>

          <strong>{completedOrders.length}</strong>

          <small>Successfully delivered</small>
        </article>

      </section>

      {/* =====================================
          EARNINGS SECTION
      ===================================== */}

      <section
        className="partner-earnings-section"
        id="delivery-earnings"
      >

        <div className="partner-earnings-heading">

          <div>
            <span className="delivery-eyebrow">
              YOUR INCOME
            </span>

            <h2>My Earnings</h2>

            <p>
              Track your delivery charges and payouts.
            </p>
          </div>

          <button
            type="button"
            className="delivery-refresh"
            onClick={() => loadEarnings()}
            disabled={earningsLoading}
          >
            {earningsLoading
              ? "Loading..."
              : "↻ Refresh earnings"}
          </button>

        </div>

        {earningsError && (
          <div className="delivery-message delivery-error">
            <p>{earningsError}</p>

            <button
              type="button"
              onClick={() => loadEarnings()}
            >
              Try again
            </button>
          </div>
        )}

        <div className="partner-earnings-grid">

          <article className="partner-earning-card partner-earning-primary">
            <span>Total earnings</span>

            <strong>
              {earningsLoading
                ? "Loading..."
                : formatCurrency(earnings.total_earnings)}
            </strong>

            <small>Your total delivery partner share</small>
          </article>

          <article className="partner-earning-card">
            <span>Today's earnings</span>

            <strong>
              {earningsLoading
                ? "Loading..."
                : formatCurrency(earnings.today_earnings)}
            </strong>

            <small>Earnings recorded today</small>
          </article>

          <article className="partner-earning-card">
            <span>This month's earnings</span>

            <strong>
              {earningsLoading
                ? "Loading..."
                : formatCurrency(earnings.monthly_earnings)}
            </strong>

            <small>Current month's earnings</small>
          </article>

          <article className="partner-earning-card">
            <span>Pending payout</span>

            <strong>
              {earningsLoading
                ? "Loading..."
                : formatCurrency(earnings.pending_earnings)}
            </strong>

            <small>Awaiting payout</small>
          </article>

          <article className="partner-earning-card">
            <span>Paid amount</span>

            <strong>
              {earningsLoading
                ? "Loading..."
                : formatCurrency(earnings.paid_earnings)}
            </strong>

            <small>Already marked as paid</small>
          </article>

          <article className="partner-earning-card">
            <span>Completed deliveries</span>

            <strong>
              {earningsLoading
                ? "Loading..."
                : earnings.completed_deliveries || 0}
            </strong>

            <small>Deliveries with earnings recorded</small>
          </article>

        </div>

        {/* EARNINGS BREAKDOWN */}

        <div className="partner-earning-info">
          <strong>How your delivery earnings work</strong>

          <p>
            You receive 80% of the delivery fee, while FoodSwift receives
            20%. For example, on a ₹40 delivery fee, your earning is ₹32
            and FoodSwift's share is ₹8.
          </p>

          <small>
            Earnings are recorded after successful delivery. Pending earnings
            are not yet confirmed as paid.
          </small>
        </div>

        {/* EARNINGS HISTORY */}

        <div className="partner-earning-history">

          <div className="partner-earning-history-heading">

            <div>
              <h3>Earnings History</h3>
              <p>Your completed delivery earnings</p>
            </div>

            <span>
              {earningsHistory.length} records
            </span>

          </div>

          {earningsLoading ? (
            <div className="delivery-message">
              <p>Loading earnings history...</p>
            </div>
          ) : earningsHistory.length === 0 ? (
            <div className="partner-earning-empty">
              <h3>No earnings recorded yet</h3>

              <p>
                Once you successfully deliver an assigned order, your
                delivery earnings will appear here.
              </p>
            </div>
          ) : (
            <div className="partner-earning-table-wrapper">

              <table className="partner-earning-table">

                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Restaurant</th>
                    <th>Delivery fee</th>
                    <th>Your share</th>
                    <th>FoodSwift share</th>
                    <th>Date</th>
                    <th>Payout status</th>
                  </tr>
                </thead>

                <tbody>
                  {earningsHistory.map((earning) => (
                    <tr key={earning.id}>

                      <td>#{earning.order_id}</td>

                      <td>
                        {earning.restaurant_name || "Restaurant"}
                      </td>

                      <td>
                        {formatCurrency(earning.delivery_fee)}
                      </td>

                      <td className="partner-earning-amount">
                        {formatCurrency(earning.partner_earning)}
                      </td>

                      <td>
                        {formatCurrency(earning.foodswift_share)}
                      </td>

                      <td>
                        {formatDate(earning.created_at)}
                      </td>

                      <td>
                        <span
                          className={`partner-payout-status ${
                            earning.payout_status === "paid"
                              ? "payout-paid"
                              : "payout-pending"
                          }`}
                        >
                          {earning.payout_status === "paid"
                            ? "Paid"
                            : "Pending"}
                        </span>
                      </td>

                    </tr>
                  ))}
                </tbody>

              </table>
            </div>
          )}

        </div>
      </section>

      {/* =====================================
          DELIVERIES SECTION
      ===================================== */}

      <section
        className="delivery-orders-section"
        id="delivery-orders"
      >

        <div className="delivery-section-heading">

          <div>
            <h2>My Deliveries</h2>

            <p>
              Orders assigned to your account
            </p>
          </div>

        </div>

        {/* ORDER TABS */}

        <nav
          className="delivery-tabs"
          aria-label="Filter deliveries"
        >
          {[
            { id: "all", label: "All Orders" },
            { id: "active", label: "Active" },
            { id: "completed", label: "Completed" },
          ].map((tab) => (
            <button
              type="button"
              key={tab.id}
              className={
                activeTab === tab.id ? "selected" : ""
              }
              onClick={() => setActiveTab(tab.id)}
              aria-pressed={activeTab === tab.id}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {/* ACTION ERROR */}

        {actionError && (
          <div
            className="delivery-message delivery-error"
            role="alert"
          >
            <h3>Action failed</h3>

            <p>{actionError}</p>

            <button
              type="button"
              onClick={() => setActionError("")}
            >
              Dismiss
            </button>
          </div>
        )}

        {/* ACTION SUCCESS */}

        {actionMessage && (
          <div
            className="delivery-action-success"
            role="status"
          >
            {actionMessage}
          </div>
        )}

        {/* ORDER LOADING */}

        {loading ? (
          <div className="delivery-message">
            <div className="delivery-spinner" />
            <p>Loading your deliveries...</p>
          </div>
        ) : error ? (
          <div className="delivery-message delivery-error">

            <h3>Unable to load deliveries</h3>

            <p>{error}</p>

            <button
              type="button"
              onClick={() => refreshDashboard()}
            >
              Try again
            </button>

          </div>
        ) : visibleOrders.length === 0 ? (
          <div className="delivery-message">

            <div className="delivery-empty-icon">▤</div>

            <h3>
              {activeTab === "completed"
                ? "No completed deliveries yet"
                : activeTab === "active"
                  ? "No active deliveries"
                  : "No orders assigned yet"}
            </h3>

            <p>
              Orders assigned by a restaurant will appear here. Refresh to
              check for new assignments.
            </p>

            <button
              type="button"
              onClick={() => loadOrders()}
            >
              Refresh orders
            </button>

          </div>
        ) : (

          /* ORDER LIST */

          <div className="delivery-order-list">

            {visibleOrders.map((order) => {
              const status = getStatus(order);
              const action = getStatusAction(order);
              const isUpdating = updatingOrderId === order.id;
              const items = getOrderItems(order);

              return (
                <article
                  className="delivery-order-card"
                  key={order.id}
                >

                  {/* ORDER HEADER */}

                  <div className="delivery-order-top">

                    <div>
                      <span className="delivery-order-label">
                        ORDER ID
                      </span>

                      <h3>#{order.id}</h3>
                    </div>

                    <span
                      className={`delivery-status status-${status.replace(
                        /[^a-z0-9_-]/g,
                        ""
                      )}`}
                    >
                      {formatStatus(status)}
                    </span>

                  </div>

                  {/* ORDER DETAILS */}

                  <div className="delivery-order-details">

                    <div>
                      <span>Restaurant</span>
                      <strong>{getRestaurantName(order)}</strong>
                    </div>

                    <div>
                      <span>Customer</span>
                      <strong>{getCustomerName(order)}</strong>
                    </div>

                    <div>
                      <span>Order total</span>
                      <strong>
                        {formatCurrency(getOrderTotal(order))}
                      </strong>
                    </div>

                  </div>

                  {/* DELIVERY ADDRESS */}

                  {order.delivery_address && (
                    <div className="delivery-address">
                      <span>Delivery address</span>
                      <p>{getCustomerAddress(order)}</p>
                    </div>
                  )}

                  {/* CUSTOMER PHONE */}

                  {order.customer_phone && (
                    <div className="delivery-address">
                      <span>Customer phone</span>
                      <p>{order.customer_phone}</p>
                    </div>
                  )}

                  {/* ORDER ITEMS */}

                  {items.length > 0 && (
                    <div className="delivery-items">
                      <span>Order items</span>
                      <p>{items.join(", ")}</p>
                    </div>
                  )}

                  {/* LIVE DELIVERY MAP */}

                  {ACTIVE_ORDER_STATUSES.includes(status) && (
                    <LiveDeliveryMap
                      order={order}
                      currentLocation={currentLocation}
                    />
                  )}

                  {/* ORDER ACTION */}

                  {action && (
                    <div className="delivery-order-actions">

                      <button
                        type="button"
                        className="delivery-action-button"
                        disabled={updatingOrderId !== null}
                        onClick={() =>
                          updateOrderStatus(
                            order,
                            action.nextStatus
                          )
                        }
                      >
                        {isUpdating
                          ? "Updating..."
                          : action.label}
                      </button>

                    </div>
                  )}

                  {/* COMPLETED STATUS */}

                  {status === "delivered" && (
                    <div className="delivery-completed-note">
                      ✓ Delivery completed successfully
                    </div>
                  )}

                  {/* CANCELLED STATUS */}

                  {status === "cancelled" && (
                    <div className="delivery-cancelled-note">
                      This order has been cancelled.
                    </div>
                  )}

                </article>
              );
            })}

          </div>
        )}

      </section>

      {/* =====================================
          FOOTER
      ===================================== */}

      <footer className="delivery-footer">
        FoodSwift Delivery Partner Portal
      </footer>

      {/* =====================================
          MOBILE BOTTOM NAVIGATION
      ===================================== */}

      <MobileBottomNavigation
        activeSection={activeMobileSection}
        onNavigate={handleMobileNavigation}
      />

    </main>
  );
}

export default DeliveryPartnerDashboard;
