
import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import "./MyOrders.css";
import API_BASE_URL from "../config/api";

const STATUS_LABELS = {
  placed: "Order Placed",
  confirmed: "Confirmed",
  preparing: "Preparing",
  ready: "Ready for Pickup",
  picked_up: "Picked Up",
  out_for_delivery: "Out for Delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

const STATUS_STEPS = [
  "placed",
  "confirmed",
  "preparing",
  "ready",
  "out_for_delivery",
  "delivered",
];

const TRACKING_STATUSES = [
  "confirmed",
  "preparing",
  "ready",
  "out_for_delivery",
];

const TRACKING_INTERVAL = 5000;
const ORDERS_REFRESH_INTERVAL = 15000;

const DEFAULT_FILTERS = {
  period: "3months",
  start_date: "",
  end_date: "",
  status: "",
  payment_status: "",
  sort: "newest",
};

/* =========================================
   AUTHENTICATION
========================================= */

const getValidAccessToken = async () => {
  const accessToken = localStorage.getItem("accessToken");
  const refreshToken = localStorage.getItem("refreshToken");

  if (!accessToken) {
    return null;
  }

  try {
    const payload = JSON.parse(atob(accessToken.split(".")[1]));
    const expiryTime = payload.exp * 1000;

    if (Date.now() < expiryTime - 30000) {
      return accessToken;
    }
  } catch {
    // Refresh an invalid or unreadable token.
  }

  if (!refreshToken) {
    return null;
  }

  try {
    const response = await fetch(
      `${API_BASE_URL}/account/token/refresh/`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          refresh: refreshToken,
        }),
      }
    );

    if (!response.ok) {
      localStorage.removeItem("accessToken");
      localStorage.removeItem("refreshToken");
      return null;
    }

    const data = await response.json();

    if (!data.access) {
      return null;
    }

    localStorage.setItem("accessToken", data.access);

    if (data.refresh) {
      localStorage.setItem("refreshToken", data.refresh);
    }

    return data.access;
  } catch (error) {
    console.error("Token refresh failed:", error);
    return null;
  }
};

/* =========================================
   GENERAL HELPERS
========================================= */

const formatDate = (dateValue) => {
  if (!dateValue) return "Date unavailable";

  const date = new Date(dateValue);

  if (Number.isNaN(date.getTime())) {
    return "Date unavailable";
  }

  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatMoney = (amount) => {
  const value = Number(amount || 0);
  return `₹${value.toFixed(2)}`;
};

const normalizeStatus = (status) => {
  return String(status || "").toLowerCase();
};

const getRestaurantName = (restaurant) => {
  if (!restaurant) return "Restaurant";

  if (typeof restaurant === "string") {
    return restaurant;
  }

  return (
    restaurant.name ||
    restaurant.restaurant_name ||
    "Restaurant"
  );
};

const getAddressText = (address) => {
  if (!address) return "Address not available";

  if (typeof address === "string") {
    return address;
  }

  if (typeof address === "object") {
    return [
      address.full_address,
      address.address,
      address.area,
      address.city,
      address.state,
    ]
      .filter(Boolean)
      .join(", ") || "Address not available";
  }

  return String(address);
};

/* =========================================
   TRACKING MAP HELPERS
========================================= */

const isValidCoordinate = (latitude, longitude) => {
  const lat = Number(latitude);
  const lng = Number(longitude);

  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
};

const createEmbeddedRouteUrl = (origin, destination) => {
  const params = new URLSearchParams({
    f: "d",
    source: "s_d",
    saddr: origin,
    daddr: destination,
    output: "embed",
  });

  return `https://maps.google.com/maps?${params.toString()}`;
};

const createEmbeddedLocationUrl = (latitude, longitude) => {
  const params = new URLSearchParams({
    q: `${latitude},${longitude}`,
    z: "15",
    output: "embed",
  });

  return `https://maps.google.com/maps?${params.toString()}`;
};

const createEmbeddedDestinationUrl = (destination) => {
  const params = new URLSearchParams({
    q: destination,
    z: "15",
    output: "embed",
  });

  return `https://maps.google.com/maps?${params.toString()}`;
};

const createGoogleDirectionsUrl = (origin, destination) => {
  const params = new URLSearchParams({
    api: "1",
    origin,
    destination,
    travelmode: "driving",
  });

  return `https://www.google.com/maps/dir/?${params.toString()}`;
};

const createGoogleLocationUrl = (latitude, longitude) => {
  const params = new URLSearchParams({
    api: "1",
    query: `${latitude},${longitude}`,
  });

  return `https://www.google.com/maps/search/?${params.toString()}`;
};

const createGoogleDestinationUrl = (destination) => {
  const params = new URLSearchParams({
    api: "1",
    query: destination,
  });

  return `https://www.google.com/maps/search/?${params.toString()}`;
};

/* =========================================
   MAIN COMPONENT
========================================= */

export default function MyOrders() {
  const location = useLocation();
  const navigate = useNavigate();

  /* =========================================
     MAIN STATES
  ========================================= */

  const [orders, setOrders] = useState([]);
  const [trackingByOrder, setTrackingByOrder] = useState({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [cancellingOrderId, setCancellingOrderId] = useState(null);

  const [successMessage, setSuccessMessage] = useState(
    location.state?.orderPlaced
      ? "Your order has been placed successfully!"
      : ""
  );

  /* =========================================
     ORDER HISTORY FILTERS

     filters = values currently selected
     appliedFilters = values sent to backend
  ========================================= */

  const [filters, setFilters] = useState({
    ...DEFAULT_FILTERS,
  });

  const [appliedFilters, setAppliedFilters] = useState({
    ...DEFAULT_FILTERS,
  });

  const [showFilters, setShowFilters] = useState(false);

  const updateFilter = (name, value) => {
    setFilters((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  const applyFilters = () => {
    if (
      filters.start_date &&
      filters.end_date &&
      filters.start_date > filters.end_date
    ) {
      setError("Start date cannot be later than end date.");
      return;
    }

    setError("");
    setAppliedFilters({ ...filters });
    setShowFilters(false);
  };

  const resetFilters = () => {
    const defaultValues = { ...DEFAULT_FILTERS };

    setFilters(defaultValues);
    setAppliedFilters(defaultValues);
    setError("");
  };

  const activeFilterCount = Object.keys(DEFAULT_FILTERS).filter(
    (key) => filters[key] !== DEFAULT_FILTERS[key]
  ).length;

  /* =========================================
     LOAD CUSTOMER ORDERS
  ========================================= */

  const loadOrders = useCallback(async (showLoader = false) =>    {
    if (showLoader) {
      setRefreshing(true);
    }

    try {
      const token = await getValidAccessToken();

      if (!token) {
        setError("Your session has expired. Please log in again.");
        setOrders([]);
        return;
      }

      const queryParams = new URLSearchParams();

      Object.entries(appliedFilters).forEach(([key, value]) => {
        if (value) {
          queryParams.append(key, value);
        }
      });

      const queryString = queryParams.toString();

      const response = await fetch(
        `${API_BASE_URL}/orders/${queryString ? `?${queryString}` : ""}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        }
      );

      if (response.status === 401) {
        setError("Your session has expired. Please log in again.");
        setOrders([]);
        return;
      }

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));

        const message =
          data.detail ||
          Object.values(data).flat().join(" ") ||
          "Unable to load your orders.";

        throw new Error(message);
      }

      const data = await response.json();

      const orderList = Array.isArray(data)
        ? data
        : Array.isArray(data.results)
          ? data.results
          : [];

      setOrders(orderList);
      setError("");
    } catch (err) {
      console.error("Load orders error:", err);

      setError(
        err.message || "Something went wrong while loading orders."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [appliedFilters]);

  /* =========================================
     AUTOMATIC ORDER REFRESH
  ========================================= */

  useEffect(() => {
    loadOrders();

    const interval = setInterval(() => {
      loadOrders();
    }, ORDERS_REFRESH_INTERVAL);

    return () => clearInterval(interval);
  }, [loadOrders]);

  /* =========================================
     CUSTOMER LIVE TRACKING
  ========================================= */

  useEffect(() => {
    const activeOrders = orders.filter((order) =>
      TRACKING_STATUSES.includes(normalizeStatus(order.status))
    );

    if (activeOrders.length === 0) {
      return undefined;
    }

    let isMounted = true;
    let isFetching = false;

    const fetchTrackingLocations = async () => {
      if (isFetching) return;

      isFetching = true;

      try {
        const token = await getValidAccessToken();

        if (!token) return;

        const results = await Promise.all(
          activeOrders.map(async (order) => {
            try {
              const response = await fetch(
                `${API_BASE_URL}/orders/${order.id}/tracking/`,
                {
                  method: "GET",
                  headers: {
                    Authorization: `Bearer ${token}`,
                    "Content-Type": "application/json",
                  },
                }
              );

              if (!response.ok) {
                return {
                  orderId: order.id,
                  error: "Unable to retrieve tracking information.",
                };
              }

              const data = await response.json();

              return {
                orderId: order.id,
                data,
              };
            } catch (err) {
              console.error(
                `Tracking error for order ${order.id}:`,
                err
              );

              return {
                orderId: order.id,
                error: "Unable to retrieve the latest location.",
              };
            }
          })
        );

        if (!isMounted) return;

        setTrackingByOrder((previous) => {
          const updated = { ...previous };

          results.forEach((result) => {
            if (result.data) {
              updated[result.orderId] = result.data;
            } else if (result.error) {
              updated[result.orderId] = {
                ...(updated[result.orderId] || {}),
                error: result.error,
              };
            }
          });

          return updated;
        });
      } finally {
        isFetching = false;
      }
    };

    fetchTrackingLocations();

    const interval = setInterval(
      fetchTrackingLocations,
      TRACKING_INTERVAL
    );

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [orders]);

  /* =========================================
     CUSTOMER ORDER CANCELLATION
  ========================================= */

  const cancelOrder = async (orderId) => {
    const confirmed = window.confirm(
      `Are you sure you want to cancel order #${orderId}?`
    );

    if (!confirmed) return;

    setCancellingOrderId(orderId);
    setError("");
    setSuccessMessage("");

    try {
      const token = await getValidAccessToken();

      if (!token) {
        throw new Error("Your session has expired. Please log in again.");
      }

      const response = await fetch(
        `${API_BASE_URL}/orders/${orderId}/cancel/`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        }
      );

      let data = {};

      try {
        data = await response.json();
      } catch {
        data = {};
      }

      if (!response.ok) {
        const apiError =
          data.detail ||
          data.message ||
          (typeof data === "object"
            ? Object.values(data).flat().join(" ")
            : "");

        throw new Error(
          apiError ||
            "Unable to cancel this order. Please refresh and try again."
        );
      }

      setOrders((previousOrders) =>
        previousOrders.map((order) =>
          order.id === orderId
            ? data.order || { ...order, status: "cancelled" }
            : order
        )
      );

      setSuccessMessage(
        data.message || `Order #${orderId} has been cancelled successfully.`
      );

      setTrackingByOrder((previous) => {
        const updated = { ...previous };
        delete updated[orderId];
        return updated;
      });
    } catch (err) {
      console.error(`Cancel order ${orderId} error:`, err);

      setError(
        err.message || "Something went wrong while cancelling the order."
      );
    } finally {
      setCancellingOrderId(null);
    }
  };

  /* =========================================
     ORDER STATUS
  ========================================= */

  const getStatusClass = (status) => {
    const normalized = normalizeStatus(status);

    if (normalized === "delivered") return "delivered";
    if (normalized === "cancelled") return "cancelled";

    if (
      normalized === "out_for_delivery" ||
      normalized === "picked_up"
    ) {
      return "delivery";
    }

    return "active";
  };

  const renderProgress = (status) => {
    const normalized = normalizeStatus(status);

    if (normalized === "cancelled") {
      return (
        <div className="order-cancelled-message">
          This order has been cancelled.
        </div>
      );
    }

    const currentIndex = STATUS_STEPS.indexOf(normalized);

    return (
      <div className="order-progress">
        {STATUS_STEPS.map((step, index) => {
          const completed =
            currentIndex >= 0 && index <= currentIndex;

          const current = index === currentIndex;

          return (
            <div
              className={`order-progress-step ${
                completed ? "completed" : ""
              } ${current ? "current" : ""}`}
              key={step}
            >
              <div className="order-progress-dot">
                {completed ? "✓" : index + 1}
              </div>

              <span className="order-progress-label">
                {STATUS_LABELS[step]}
              </span>
            </div>
          );
        })}
      </div>
    );
  };

  /* =========================================
     CUSTOMER LIVE TRACKING DISPLAY
  ========================================= */

  const renderLiveTracking = (order) => {
    const tracking = trackingByOrder[order.id];

    const locationData = tracking?.location;
    const destination = tracking?.destination;

    const hasLocation =
      tracking?.location_available === true &&
      locationData?.latitude !== null &&
      locationData?.latitude !== undefined &&
      locationData?.longitude !== null &&
      locationData?.longitude !== undefined;

    const latitude = hasLocation
      ? Number(locationData.latitude)
      : null;

    const longitude = hasLocation
      ? Number(locationData.longitude)
      : null;

    const validCoordinates =
      hasLocation &&
      isValidCoordinate(latitude, longitude);

    const destinationAddress =
      typeof destination?.address === "string"
        ? destination.address.trim()
        : "";

    const trackingStage = tracking?.tracking_stage;

    const isTravellingToRestaurant =
      trackingStage === "to_restaurant";

    const isTravellingToCustomer =
      trackingStage === "to_customer";

    const destinationLabel = isTravellingToRestaurant
      ? "Restaurant"
      : isTravellingToCustomer
        ? "Customer"
        : "Destination";

    const origin = validCoordinates
      ? `${latitude},${longitude}`
      : "";

    const trackingActive = Boolean(tracking?.tracking_active);

    const routeAvailable = Boolean(
      trackingActive &&
      validCoordinates &&
      destinationAddress
    );

    const mapUrl = routeAvailable
      ? createEmbeddedRouteUrl(origin, destinationAddress)
      : validCoordinates
        ? createEmbeddedLocationUrl(latitude, longitude)
        : destinationAddress
          ? createEmbeddedDestinationUrl(destinationAddress)
          : "";

    const googleMapsUrl = routeAvailable
      ? createGoogleDirectionsUrl(origin, destinationAddress)
      : validCoordinates
        ? createGoogleLocationUrl(latitude, longitude)
        : destinationAddress
          ? createGoogleDestinationUrl(destinationAddress)
          : "";

    let trackingDescription =
      "Your delivery partner's latest shared location will appear here.";

    if (isTravellingToRestaurant) {
      trackingDescription =
        "Your delivery partner is travelling to the restaurant to collect your order.";
    } else if (isTravellingToCustomer) {
      trackingDescription =
        "Your delivery partner has collected your order and is travelling to your delivery address.";
    }

    const locationStatus = validCoordinates
      ? "Location received"
      : "Waiting for GPS";

    return (
      <section className="customer-live-tracking">
        <div className="live-tracking-heading">
          <div>
            <span className="live-tracking-eyebrow">
              DELIVERY TRACKING
            </span>

            <h4>Track your delivery partner</h4>

            <p>{trackingDescription}</p>
          </div>

          <span
            className={`live-tracking-indicator ${
              validCoordinates ? "" : "waiting"
            }`}
          >
            <span className="live-tracking-pulse"></span>
            {validCoordinates ? "LIVE" : "WAITING"}
          </span>
        </div>

        {tracking?.delivery_partner?.name && (
          <div className="tracking-partner-info">
            <div className="tracking-partner-avatar">
              {tracking.delivery_partner.name
                .charAt(0)
                .toUpperCase()}
            </div>

            <div>
              <span>Delivery partner</span>
              <strong>{tracking.delivery_partner.name}</strong>
            </div>
          </div>
        )}

        {trackingActive && destinationAddress && (
          <div className="tracking-destination-info">
            <span>
              Current destination: {destinationLabel}
            </span>

            <strong>{destinationAddress}</strong>
          </div>
        )}

        {/* CASE 1: Partner GPS + destination are available. */}
        {routeAvailable && (
          <>
            <div className="tracking-route-summary">
              <span className="tracking-route-origin">
                Partner's live location
              </span>

              <span className="tracking-route-arrow">→</span>

              <span className="tracking-route-destination">
                {destinationLabel}
              </span>
            </div>

            <div className="customer-tracking-map">
              <iframe
                title={`Live delivery route for order ${order.id}`}
                src={mapUrl}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                allowFullScreen
              />
            </div>

            <div className="tracking-location-details">
              <div>
                <span>Latest location update</span>
                <strong>
                  {formatDate(locationData.updated_at)}
                </strong>
              </div>

              <a
                href={googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="tracking-map-link"
              >
                Open Route in Google Maps
              </a>
            </div>
          </>
        )}

        {/* CASE 2: GPS available, but destination is unavailable. */}
        {!routeAvailable && validCoordinates && (
          <>
            <div className="customer-tracking-map">
              <iframe
                title={`Delivery partner location for order ${order.id}`}
                src={mapUrl}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                allowFullScreen
              />
            </div>

            <div className="tracking-location-details">
              <div>
                <span>Latest location update</span>
                <strong>
                  {formatDate(locationData.updated_at)}
                </strong>
              </div>

              <a
                href={googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="tracking-map-link"
              >
                View Partner Location
              </a>
            </div>

            <div className="tracking-waiting-state">
              <strong>Route destination is not available yet</strong>
              <p>
                Your partner's live location is available. The route
                will appear when the tracking API provides the
                destination address.
              </p>
            </div>
          </>
        )}

        {/* CASE 3: Destination available, but partner GPS is not. */}
        {!validCoordinates && destinationAddress && (
          <>
            <div className="tracking-destination-map-label">
              <span>Destination on map</span>
              <strong>{destinationLabel}</strong>
            </div>

            <div className="customer-tracking-map">
              <iframe
                title={`${destinationLabel} destination for order ${order.id}`}
                src={mapUrl}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                allowFullScreen
              />
            </div>

            <div className="tracking-location-details">
              <div>
                <span>Partner location</span>
                <strong>{locationStatus}</strong>
              </div>

              <a
                href={googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="tracking-map-link"
              >
                View Destination in Google Maps
              </a>
            </div>

            <div className="tracking-waiting-state">
              <div className="tracking-waiting-icon">⌖</div>

              <strong>
                Waiting for delivery partner's live GPS
              </strong>

              <p>
                The destination is available. The actual route from
                your delivery partner to this destination will appear
                after their first GPS update.
              </p>
            </div>
          </>
        )}

        {/* CASE 4: Neither GPS nor destination is available. */}
        {!validCoordinates && !destinationAddress && (
          <div className="tracking-waiting-state">
            <div className="tracking-waiting-icon">⌖</div>

            <strong>
              {trackingActive
                ? "Waiting for delivery partner's location"
                : tracking?.delivery_partner
                  ? "Live location is not available yet"
                  : "Waiting for delivery partner assignment"}
            </strong>

            <p>
              {trackingActive
                ? "Your delivery partner's location will appear here as soon as the first GPS update is received."
                : tracking?.delivery_partner
                  ? "Your delivery partner is assigned. Their live location will appear when GPS sharing starts."
                  : "Your restaurant is preparing your order. Tracking will become available after a delivery partner is assigned."}
            </p>
          </div>
        )}

        {tracking?.error && (
          <p className="tracking-refresh-note">
            {tracking.error}
          </p>
        )}

        <p className="tracking-refresh-note">
          Location refreshes automatically every 5 seconds.
        </p>
      </section>
    );
  };

  /* =========================================
     LOADING AND ERROR STATES
  ========================================= */

  if (loading) {
    return (
      <div className="my-orders-page">
        <div className="orders-state-card">
          <span className="orders-spinner"></span>
          <h2>Loading your orders</h2>
          <p>Please wait while we fetch your order history.</p>
        </div>
      </div>
    );
  }

  if (error && orders.length === 0) {
    return (
      <div className="my-orders-page">
        <div className="orders-state-card">
          <div className="orders-state-icon">!</div>
          <h2>Unable to load orders</h2>
          <p>{error}</p>

          <div className="orders-state-actions">
            <button
              className="orders-primary-button"
              onClick={() => loadOrders(true)}
            >
              Try Again
            </button>

            <button
              className="orders-secondary-button"
              onClick={() => navigate("/login")}
            >
              Login
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* =========================================
     MAIN CUSTOMER ORDERS PAGE
  ========================================= */

  return (
    <div className="my-orders-page">
      <div className="my-orders-heading">
        <div>
          <p className="my-orders-eyebrow">FOODSWIFT</p>
          <h1>My Orders</h1>
          <p>
            Keep track of your orders, payment details and delivery
            progress.
          </p>
        </div>

        <button
          className="orders-refresh-button"
          onClick={() => loadOrders(true)}
          disabled={refreshing}
        >
          {refreshing ? "Refreshing..." : "↻ Refresh Orders"}
        </button>
      </div>

      {successMessage && (
        <div className="order-success-banner">
          <div className="order-success-icon">✓</div>

          <div>
            <strong>{successMessage}</strong>
            <p>
              You can follow your order status from this page.
            </p>
          </div>
        </div>
      )}

      {error && orders.length > 0 && (
        <div className="orders-inline-error">
          {error}
        </div>
      )}

     

      
      {/* =========================================
          ORDER HISTORY FILTER BUTTON
      ========================================= */}

      <div className="order-filter-toolbar">
        <div>
          <h2>Your Order History</h2>
          <p>Find and manage your previous orders.</p>
        </div>

        <button
          type="button"
          className={`order-filter-toggle ${showFilters ? "is-open" : ""}`}
          onClick={() => setShowFilters(true)}
          aria-expanded={showFilters}
          aria-haspopup="dialog"
        >
          <span className="order-filter-toggle-icon">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4 7h16M7 12h10M10 17h4" />
            </svg>
          </span>

          <span>Filter & Sort</span>

          {activeFilterCount > 0 && (
            <span className="order-filter-count">
              {activeFilterCount}
            </span>
          )}
        </button>
      </div>

      {/* =========================================
          FILTER MODAL / PANEL
      ========================================= */}

      {showFilters && (
        <div
          className="order-filter-overlay"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setShowFilters(false);
            }
          }}
        >
          <section
            className="order-history-filters"
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-filter-title"
          >
            <div className="order-filter-heading">
              <div>
                <span className="order-filter-eyebrow">
                  FOODSWIFT PREFERENCES
                </span>

                <h2 id="order-filter-title">Filter Orders</h2>

                <p>
                  Customize your search to find a specific order.
                </p>
              </div>

              <button
                type="button"
                className="order-filter-close"
                onClick={() => setShowFilters(false)}
                aria-label="Close filters"
              >
                &times;
              </button>
            </div>

            <div className="order-filter-grid">
              <div className="order-filter-field">
                <label htmlFor="order-period">Order Period</label>

                <select
                  id="order-period"
                  value={filters.period}
                  onChange={(e) =>
                    updateFilter("period", e.target.value)
                  }
                >
                  <option value="7days">Last 7 Days</option>
                  <option value="30days">Last 30 Days</option>
                  <option value="3months">Last 3 Months</option>
                </select>
              </div>

              <div className="order-filter-field">
                <label htmlFor="order-status">Order Status</label>

                <select
                  id="order-status"
                  value={filters.status}
                  onChange={(e) =>
                    updateFilter("status", e.target.value)
                  }
                >
                  <option value="">All Statuses</option>
                  <option value="placed">Order Placed</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="preparing">Preparing</option>
                  <option value="ready">Ready for Pickup</option>
                  <option value="out_for_delivery">Out for Delivery</option>
                  <option value="delivered">Delivered</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>

              <div className="order-filter-field">
                <label htmlFor="payment-status">Payment Status</label>

                <select
                  id="payment-status"
                  value={filters.payment_status}
                  onChange={(e) =>
                    updateFilter("payment_status", e.target.value)
                  }
                >
                  <option value="">All Payment Statuses</option>
                  <option value="pending">Pending</option>
                  <option value="paid">Paid</option>
                  <option value="failed">Failed</option>
                  <option value="refunded">Refunded</option>
                </select>
              </div>

              <div className="order-filter-field">
                <label htmlFor="order-start-date">From Date</label>

                <input
                  id="order-start-date"
                  type="date"
                  value={filters.start_date}
                  onChange={(e) =>
                    updateFilter("start_date", e.target.value)
                  }
                />
              </div>

              <div className="order-filter-field">
                <label htmlFor="order-end-date">To Date</label>

                <input
                  id="order-end-date"
                  type="date"
                  value={filters.end_date}
                  onChange={(e) =>
                    updateFilter("end_date", e.target.value)
                  }
                />
              </div>

              <div className="order-filter-field">
                <label htmlFor="order-sort">Sort Orders</label>

                <select
                  id="order-sort"
                  value={filters.sort}
                  onChange={(e) =>
                    updateFilter("sort", e.target.value)
                  }
                >
                  <option value="newest">Newest First</option>
                  <option value="oldest">Oldest First</option>
                  <option value="highest_amount">Highest Amount</option>
                  <option value="lowest_amount">Lowest Amount</option>
                </select>
              </div>
            </div>

            <div className="order-filter-footer">
              <button
                type="button"
                className="order-filter-reset"
                onClick={resetFilters}
              >
                Reset All
              </button>

              <button
                type="button"
                className="orders-primary-button"
                onClick={applyFilters}
                disabled={refreshing}
              >
                Apply Filters
              </button>
            </div>
          </section>
        </div>
      )}


      {/* =========================================
          ORDER LIST
      ========================================= */}

      <div className="orders-list">
        <div className="orders-list-heading">
          <h2>Orders</h2>
          <span>{orders.length} Orders Found</span>
        </div>

        {orders.length === 0 ? (
          <div className="orders-state-card">
            <div className="orders-state-icon">⌑</div>

            <h2>No orders found</h2>

            <p>
              No orders match your selected filters. Try changing
              your filters or explore restaurants to place an order.
            </p>

            <div className="orders-state-actions">
              <button
                className="orders-secondary-button"
                onClick={resetFilters}
              >
                Reset Filters
              </button>

              <button
                className="orders-primary-button"
                onClick={() => navigate("/")}
              >
                Explore Restaurants
              </button>
            </div>
          </div>
        ) : (
          orders.map((order) => {
            const status = normalizeStatus(order.status);

            const items = Array.isArray(order.items)
              ? order.items
              : [];

            const restaurantName = getRestaurantName(
              order.restaurant
            );

            const showLiveTracking =
              TRACKING_STATUSES.includes(status);

            const tracking = trackingByOrder[order.id];

            return (
              <article className="order-card" key={order.id}>
                <div className="order-card-header">
                  <div>
                    <p className="order-number">
                      ORDER #{order.id}
                    </p>

                    <p className="order-date">
                      Placed on {formatDate(order.created_at)}
                    </p>
                  </div>

                  <span
                    className={`order-status-badge ${getStatusClass(
                      status
                    )}`}
                  >
                    {STATUS_LABELS[status] || status}
                  </span>
                </div>

                <div className="order-card-body">
                  <div className="order-restaurant-info">
                    <div className="order-restaurant-icon">
                      🍽
                    </div>

                    <div>
                      <h3>{restaurantName}</h3>
                      <p>Restaurant order</p>
                    </div>
                  </div>

                  <div className="order-items-list">
                    {items.map((item, index) => (
                      <div
                        className="order-line-item"
                        key={item.id || index}
                      >
                        <span>
                          {item.quantity || 1} ×{" "}
                          {item.item_name || item.name || "Food item"}
                        </span>

                        <strong>
                          {formatMoney(item.line_total)}
                        </strong>
                      </div>
                    ))}
                  </div>

                  <div className="order-price-details">
                    <div>
                      <span>Subtotal</span>
                      <span>{formatMoney(order.subtotal)}</span>
                    </div>

                    <div>
                      <span>Delivery Fee</span>
                      <span>
                        {formatMoney(order.delivery_fee)}
                      </span>
                    </div>

                    {Number(order.discount_amount || 0) > 0 && (
                      <div>
                        <span>Discount</span>
                        <span>
                          -{formatMoney(order.discount_amount)}
                        </span>
                      </div>
                    )}

                    <div className="order-total">
                      <strong>Total Amount</strong>
                      <strong>
                        {formatMoney(order.total_amount)}
                      </strong>
                    </div>
                  </div>

                  <div className="order-meta">
                    <div>
                      <span>Payment Method</span>
                      <strong>
                        {order.payment_method || "Not available"}
                      </strong>
                    </div>

                    <div>
                      <span>Payment Status</span>
                      <strong className="order-payment-status">
                        {order.payment_status || "Pending"}
                      </strong>
                    </div>
                  </div>

                  <div className="order-delivery-address">
                    <span>Delivery Address</span>
                    <p>
                      {getAddressText(order.delivery_address)}
                    </p>
                  </div>

                  <section className="order-tracking-section">
                    <h4>Order Progress</h4>
                    {renderProgress(status)}
                  </section>

                  {(status === "placed" || status === "confirmed") && (
                    <div className="order-cancel-actions">
                      <button
                        type="button"
                        className="orders-secondary-button order-cancel-button"
                        onClick={() => cancelOrder(order.id)}
                        disabled={cancellingOrderId === order.id}
                      >
                        {cancellingOrderId === order.id
                          ? "Cancelling..."
                          : "Cancel Order"}
                      </button>

                      <p>
                        You can cancel this order until the restaurant
                        starts preparing it.
                      </p>
                    </div>
                  )}

                  {showLiveTracking && renderLiveTracking(order)}

                  {status === "ready" && !tracking?.tracking_active && (
                    <div className="tracking-upcoming-message">
                      Your food is ready for pickup. Live route tracking
                      will become available when a delivery partner is
                      assigned and starts sharing their location.
                    </div>
                  )}

                  {status === "delivered" && (
                    <div className="tracking-delivered-message">
                      Your order has been delivered. Thank you for
                      ordering with FoodSwift!
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
