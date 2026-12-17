
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import "./Checkout.css";
import API_BASE_URL from "../config/api";

const ACCOUNT_API = `${API_BASE_URL}/account`;
const ORDERS_API = `${API_BASE_URL}/orders`;
const CART_KEY = "foodswiftCart";

const emptyAddressForm = {
  label: "home",
  recipient_name: "",
  phone: "",
  address_line: "",
  landmark: "",
  city: "",
  state: "Telangana",
  postal_code: "",
  is_default: false,
};

function getSavedCart() {
  try {
    const saved = JSON.parse(localStorage.getItem(CART_KEY) || "null");
    if (saved && Array.isArray(saved.items)) return saved;
  } catch {
    // Ignore invalid cart data.
  }

  return { restaurantId: null, items: [] };
}

function getAddressText(savedAddress) {
  return [
    savedAddress.address_line,
    savedAddress.landmark,
    savedAddress.city,
    savedAddress.state,
    savedAddress.postal_code,
  ]
    .filter(Boolean)
    .join(", ");
}

function getErrorMessage(data) {
  if (!data) return "Something went wrong. Please try again.";
  if (typeof data.detail === "string") return data.detail;
  if (typeof data === "string") return data;

  return Object.entries(data)
    .map(([field, errors]) => {
      const message = Array.isArray(errors)
        ? errors.join(" ")
        : typeof errors === "string"
          ? errors
          : JSON.stringify(errors);

      return `${field.replaceAll("_", " ")}: ${message}`;
    })
    .join(" ");
}

function Checkout() {
  const navigate = useNavigate();

  const [cart] = useState(getSavedCart);
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cod");
  const [paymentOutcome, setPaymentOutcome] = useState("success");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponMessage, setCouponMessage] = useState("");
  const [couponError, setCouponError] = useState("");

  const [availableCoupons, setAvailableCoupons] = useState([]);
  const [loadingCoupons, setLoadingCoupons] = useState(false);

  const [savedAddresses, setSavedAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [loadingAddresses, setLoadingAddresses] = useState(true);
  const [addressMessage, setAddressMessage] = useState("");

  const [showAddressForm, setShowAddressForm] = useState(false);
  const [savingAddress, setSavingAddress] = useState(false);
  const [addressForm, setAddressForm] = useState(emptyAddressForm);

  const itemCount = useMemo(
    () =>
      cart.items.reduce(
        (sum, item) => sum + Number(item.quantity || 0),
        0
      ),
    [cart.items]
  );

  const subtotal = useMemo(
    () =>
      cart.items.reduce(
        (sum, item) =>
          sum + Number(item.price || 0) * Number(item.quantity || 0),
        0
      ),
    [cart.items]
  );

  const deliveryFee = cart.items.length ? 40 : 0;

  const displayedSubtotal = appliedCoupon
    ? Number(appliedCoupon.subtotal)
    : subtotal;

  const displayedDeliveryFee = appliedCoupon
    ? Number(appliedCoupon.delivery_fee)
    : deliveryFee;

  const discountAmount = appliedCoupon
    ? Number(appliedCoupon.discount_amount)
    : 0;

  const total = appliedCoupon
    ? Number(appliedCoupon.total_amount)
    : subtotal + deliveryFee;

  const loadSavedAddresses = useCallback(async () => {
    const token = localStorage.getItem("accessToken");

    if (!token) {
      setSavedAddresses([]);
      setLoadingAddresses(false);
      return;
    }

    setLoadingAddresses(true);

    try {
      const response = await fetch(`${ACCOUNT_API}/addresses/`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(getErrorMessage(data));
      }

      const results = Array.isArray(data) ? data : data?.results || [];
      setSavedAddresses(results);

      if (results.length > 0) {
        setSelectedAddressId((currentId) => {
          if (
            currentId &&
            results.some((item) => String(item.id) === currentId)
          ) {
            return currentId;
          }

          const selected =
            results.find((item) => item.is_default) || results[0];

          setAddress(getAddressText(selected));
          setPhone(selected.phone || "");

          return String(selected.id);
        });
      }
    } catch (err) {
      setAddressMessage(
        err.message ||
          "Unable to load saved addresses. You can enter your address manually."
      );
    } finally {
      setLoadingAddresses(false);
    }
  }, []);

  const loadAvailableCoupons = useCallback(async () => {
    const token = localStorage.getItem("accessToken");

    if (!token) {
      setAvailableCoupons([]);
      return;
    }

    setLoadingCoupons(true);

    try {
      const response = await fetch(`${ORDERS_API}/coupons/`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(getErrorMessage(data));
      }

      setAvailableCoupons(
        Array.isArray(data?.coupons) ? data.coupons : []
      );
    } catch (err) {
      console.error("Unable to load available coupons:", err);
      setAvailableCoupons([]);
    } finally {
      setLoadingCoupons(false);
    }
  }, []);

  useEffect(() => {
    loadSavedAddresses();
  }, [loadSavedAddresses]);

  useEffect(() => {
    loadAvailableCoupons();
  }, [loadAvailableCoupons]);

  async function applyCoupon(codeToApply = couponCode) {
    setCouponMessage("");
    setCouponError("");

    const normalizedCode = String(codeToApply || "").trim().toUpperCase();

    if (!normalizedCode) {
      setCouponError("Please enter a coupon code.");
      return;
    }

    if (!cart.restaurantId || !cart.items.length) {
      setCouponError(
        "Your cart is empty or restaurant information is missing."
      );
      return;
    }

    const token = localStorage.getItem("accessToken");

    if (!token) {
      setCouponError("Please log in before applying a coupon.");
      return;
    }

    setCouponLoading(true);
    setAppliedCoupon(null);

    try {
      const response = await fetch(`${ORDERS_API}/coupons/validate/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          restaurant: Number(cart.restaurantId),
          items: cart.items.map((item) => ({
            menu_item: Number(item.id),
            quantity: Number(item.quantity),
          })),
          coupon_code: normalizedCode,
        }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(getErrorMessage(data));
      }

      setAppliedCoupon(data);
      setCouponCode(data.coupon_code || normalizedCode);
      setCouponMessage(
        `Coupon ${data.coupon_code || normalizedCode} applied successfully!`
      );
    } catch (err) {
      setAppliedCoupon(null);
      setCouponError(err.message || "Unable to apply this coupon.");
    } finally {
      setCouponLoading(false);
    }
  }

  function removeCoupon() {
    setAppliedCoupon(null);
    setCouponCode("");
    setCouponMessage("");
    setCouponError("");
  }

  function handleSelectAddress(event) {
    const id = event.target.value;

    setSelectedAddressId(id);
    setAddressMessage("");
    setError("");

    if (!id) {
      setAddress("");
      setPhone("");
      return;
    }

    const selected = savedAddresses.find(
      (item) => String(item.id) === id
    );

    if (selected) {
      setAddress(getAddressText(selected));
      setPhone(selected.phone || "");
    }
  }

  function handleAddressFormChange(event) {
    const { name, value, checked, type } = event.target;

    setAddressForm((current) => ({
      ...current,
      [name]: type === "checkbox" ? checked : value,
    }));
  }

  function openNewAddressForm() {
    let savedName = "";

    try {
      savedName = JSON.parse(localStorage.getItem("user") || "{}").name || "";
    } catch {
      savedName = "";
    }

    setAddressForm({
      ...emptyAddressForm,
      recipient_name: savedName,
      phone,
      address_line: address,
    });

    setShowAddressForm(true);
    setAddressMessage("");
    setError("");
  }

  async function saveNewAddress() {
    setAddressMessage("");
    setError("");

    const token = localStorage.getItem("accessToken");

    if (!token) {
      setError("Please log in before saving an address.");
      return;
    }

    if (!/^[6-9]\d{9}$/.test(addressForm.phone.trim())) {
      setError("Enter a valid 10-digit Indian mobile number.");
      return;
    }

    if (!/^\d{6}$/.test(addressForm.postal_code.trim())) {
      setError("Enter a valid 6-digit postal code.");
      return;
    }

    setSavingAddress(true);

    try {
      const payload = {
        ...addressForm,
        recipient_name: addressForm.recipient_name.trim(),
        phone: addressForm.phone.trim(),
        address_line: addressForm.address_line.trim(),
        landmark: addressForm.landmark.trim(),
        city: addressForm.city.trim(),
        state: addressForm.state.trim(),
        postal_code: addressForm.postal_code.trim(),
        is_default: savedAddresses.length === 0 || addressForm.is_default,
      };

      const response = await fetch(`${ACCOUNT_API}/addresses/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(getErrorMessage(data));
      }

      const formattedAddress = getAddressText(data);

      setAddress(formattedAddress);
      setPhone(data.phone || payload.phone);
      setShowAddressForm(false);
      setAddressMessage("Address saved successfully.");

      await loadSavedAddresses();
      setSelectedAddressId(String(data.id));
    } catch (err) {
      setError(err.message || "Unable to save this address.");
    } finally {
      setSavingAddress(false);
    }
  }

  async function placeOrder(event) {
    event.preventDefault();
    setError("");

    if (!cart.items.length) {
      setError("Your cart is empty. Please add some dishes first.");
      return;
    }

    if (!cart.restaurantId) {
      setError(
        "Restaurant information is missing. Please add your dishes again."
      );
      return;
    }

    if (address.trim().length < 10) {
      setError("Please enter a complete delivery address.");
      return;
    }

    if (!/^[6-9]\d{9}$/.test(phone.trim())) {
      setError("Enter a valid 10-digit Indian mobile number.");
      return;
    }

    const token = localStorage.getItem("accessToken");

    if (!token) {
      setError("Please log in before placing your order.");
      return;
    }

    setSubmitting(true);

    try {
      const orderPayload = {
        restaurant: Number(cart.restaurantId),
        items: cart.items.map((item) => ({
          menu_item: Number(item.id),
          quantity: Number(item.quantity),
        })),
        delivery_address: address.trim(),
        customer_phone: phone.trim(),
        payment_method: paymentMethod,
        notes: notes.trim(),
      };

      if (appliedCoupon) {
        orderPayload.coupon_code = appliedCoupon.coupon_code;
      }

      const response = await fetch(`${ORDERS_API}/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(orderPayload),
      });

      const order = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(getErrorMessage(order));
      }

      if (!order.id) {
        throw new Error(
          "The server did not return an order ID. Please check your orders before retrying."
        );
      }

      localStorage.removeItem(CART_KEY);

      if (paymentMethod === "mock") {
        try {
          const paymentResponse = await fetch(
            `${ORDERS_API}/${order.id}/mock-payment/`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ outcome: paymentOutcome }),
            }
          );

          const paymentData = await paymentResponse.json().catch(() => ({}));

          if (!paymentResponse.ok) {
            navigate("/my-orders", {
              state: {
                orderPlaced: true,
                orderId: order.id,
                paymentError:
                  paymentData.detail ||
                  "The order was created, but payment needs attention.",
              },
            });
            return;
          }

          navigate("/my-orders", {
            state: {
              orderPlaced: true,
              orderId: order.id,
              paymentStatus: paymentData.payment_status,
              paymentMethod: "mock",
              paymentMessage: paymentData.message,
              demoMode: true,
            },
          });
          return;
        } catch {
          navigate("/my-orders", {
            state: {
              orderPlaced: true,
              orderId: order.id,
              paymentError:
                "Your order was created, but the payment result could not be confirmed. Check your order status before retrying.",
            },
          });
          return;
        }
      }

      navigate("/my-orders", {
        state: {
          orderPlaced: true,
          orderId: order.id,
          paymentStatus: order.payment_status || "pending",
          paymentMethod: "cod",
        },
      });
    } catch (err) {
      setError(err.message || "Unable to connect to the server.");
    } finally {
      setSubmitting(false);
    }
  }

  if (!cart.items.length) {
    return (
      <main className="checkout-page">
        <section className="checkout-empty">
          <div className="checkout-empty-icon">🛒</div>
          <h1>Your cart is empty</h1>
          <p>Add dishes before proceeding to checkout.</p>
          <button
            type="button"
            className="checkout-primary-button"
            onClick={() => navigate("/")}
          >
            Explore restaurants
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="checkout-page">
      <div className="checkout-container">
        <header className="checkout-top-header">
          <button
            type="button"
            className="checkout-back-link"
            onClick={() => navigate("/cart")}
          >
            <span>←</span> Back to cart
          </button>

          

          <div className="checkout-secure-label">
            <span>✓</span> Secure checkout
          </div>
        </header>

        <section className="checkout-intro">
          <div>
            <p className="checkout-eyebrow">JUST ONE MORE STEP</p>
            <h1>Checkout</h1>
            <p>Good food is on its way. Confirm your order details.</p>
          </div>
          <div className="checkout-order-count">
            <span>{itemCount}</span>
            <div>
              <strong>Items in your order</strong>
              <small>Ready for checkout</small>
            </div>
          </div>
        </section>

        <div className="checkout-progress">
          <div className="checkout-progress-step active">
            <span>1</span>
            <strong>Delivery</strong>
          </div>
          <div className="checkout-progress-line" />
          <div className="checkout-progress-step active">
            <span>2</span>
            <strong>Payment</strong>
          </div>
          <div className="checkout-progress-line" />
          <div className="checkout-progress-step">
            <span>3</span>
            <strong>Confirmation</strong>
          </div>
        </div>

        <form className="checkout-layout" onSubmit={placeOrder}>
          <div className="checkout-main-column">
            <section className="checkout-card delivery-card">
              <div className="checkout-card-heading">
                <div className="checkout-heading-icon delivery-icon">
                  <span>⌖</span>
                </div>
                <div>
                  <h2>Delivery address</h2>
                  <p>Where would you like your food delivered?</p>
                </div>
                <span className="checkout-section-tag">REQUIRED</span>
              </div>

              <div className="checkout-saved-addresses">
                <div className="checkout-saved-address-heading">
                  <label htmlFor="saved-address-select">
                    Your saved locations
                  </label>
                  <button
                    type="button"
                    onClick={() => navigate("/addresses")}
                  >
                    Manage addresses
                  </button>
                </div>

                {loadingAddresses ? (
                  <p className="checkout-address-hint">
                    Loading your saved addresses...
                  </p>
                ) : savedAddresses.length > 0 ? (
                  <select
                    id="saved-address-select"
                    value={selectedAddressId}
                    onChange={handleSelectAddress}
                  >
                    <option value="">Enter a different address manually</option>
                    {savedAddresses.map((item) => (
                      <option key={item.id} value={String(item.id)}>
                        {item.label.charAt(0).toUpperCase() +
                          item.label.slice(1)}
                        {item.is_default ? " (Default)" : ""} —{" "}
                        {item.address_line}, {item.city}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="checkout-address-hint">
                    No saved addresses yet. Enter your delivery address below.
                  </p>
                )}

                {addressMessage && (
                  <p className="checkout-address-success" role="status">
                    {addressMessage}
                  </p>
                )}

                <button
                  type="button"
                  className="checkout-save-address-toggle"
                  onClick={() => {
                    if (showAddressForm) {
                      setShowAddressForm(false);
                    } else {
                      openNewAddressForm();
                    }
                  }}
                >
                  {showAddressForm
                    ? "− Cancel adding address"
                    : "+ Add a new address"}
                </button>
              </div>

              {showAddressForm && (
                <div className="checkout-new-address-form">
                  <h3>New delivery location</h3>
                  <p className="checkout-address-hint">
                    Save this location to your FoodSwift account.
                  </p>

                  <div className="checkout-address-grid">
                    <div className="checkout-field">
                      <label htmlFor="new-address-label">Address type *</label>
                      <select
                        id="new-address-label"
                        name="label"
                        value={addressForm.label}
                        onChange={handleAddressFormChange}
                        required
                      >
                        <option value="home">Home</option>
                        <option value="work">Work</option>
                        <option value="other">Other</option>
                      </select>
                    </div>

                    <div className="checkout-field">
                      <label htmlFor="new-address-name">Recipient name *</label>
                      <input
                        id="new-address-name"
                        name="recipient_name"
                        value={addressForm.recipient_name}
                        onChange={handleAddressFormChange}
                        maxLength={100}
                        required
                      />
                    </div>

                    <div className="checkout-field">
                      <label htmlFor="new-address-phone">Mobile number *</label>
                      <input
                        id="new-address-phone"
                        name="phone"
                        type="tel"
                        inputMode="numeric"
                        value={addressForm.phone}
                        onChange={(event) =>
                          setAddressForm((current) => ({
                            ...current,
                            phone: event.target.value.replace(/\D/g, "").slice(0, 10),
                          }))
                        }
                        maxLength={10}
                        placeholder="10-digit mobile number"
                        required
                      />
                    </div>

                    <div className="checkout-field">
                      <label htmlFor="new-address-line">House / street *</label>
                      <textarea
                        id="new-address-line"
                        name="address_line"
                        value={addressForm.address_line}
                        onChange={handleAddressFormChange}
                        maxLength={255}
                        rows={2}
                        required
                      />
                    </div>

                    <div className="checkout-field">
                      <label htmlFor="new-address-landmark">Landmark</label>
                      <input
                        id="new-address-landmark"
                        name="landmark"
                        value={addressForm.landmark}
                        onChange={handleAddressFormChange}
                        maxLength={255}
                      />
                    </div>

                    <div className="checkout-field">
                      <label htmlFor="new-address-city">City *</label>
                      <input
                        id="new-address-city"
                        name="city"
                        value={addressForm.city}
                        onChange={handleAddressFormChange}
                        maxLength={100}
                        required
                      />
                    </div>

                    <div className="checkout-field">
                      <label htmlFor="new-address-state">State *</label>
                      <input
                        id="new-address-state"
                        name="state"
                        value={addressForm.state}
                        onChange={handleAddressFormChange}
                        maxLength={100}
                        required
                      />
                    </div>

                    <div className="checkout-field">
                      <label htmlFor="new-address-postal">Postal code *</label>
                      <input
                        id="new-address-postal"
                        name="postal_code"
                        type="text"
                        inputMode="numeric"
                        value={addressForm.postal_code}
                        onChange={(event) =>
                          setAddressForm((current) => ({
                            ...current,
                            postal_code: event.target.value.replace(/\D/g, "").slice(0, 6),
                          }))
                        }
                        maxLength={6}
                        placeholder="6-digit PIN code"
                        required
                      />
                    </div>
                  </div>

                  <label className="checkout-default-address">
                    <input
                      type="checkbox"
                      name="is_default"
                      checked={addressForm.is_default}
                      onChange={handleAddressFormChange}
                    />
                    Set as my default address
                  </label>

                  <button
                    type="button"
                    className="checkout-primary-button checkout-save-new-address-button"
                    disabled={savingAddress}
                    onClick={saveNewAddress}
                  >
                    {savingAddress ? "Saving address..." : "Save address"}
                  </button>
                </div>
              )}

              <div className="checkout-fields">
                <div className="checkout-field">
                  <label htmlFor="delivery-address">
                    Complete delivery address *
                  </label>
                  <textarea
                    id="delivery-address"
                    value={address}
                    onChange={(event) => {
                      setAddress(event.target.value);
                      setSelectedAddressId("");
                    }}
                    placeholder="House number, street, area, landmark, city and PIN code"
                    rows={3}
                    required
                    minLength={10}
                  />
                </div>

                <div className="checkout-field">
                  <label htmlFor="delivery-phone">Contact mobile number *</label>
                  <input
                    id="delivery-phone"
                    type="tel"
                    inputMode="numeric"
                    value={phone}
                    onChange={(event) =>
                      setPhone(event.target.value.replace(/\D/g, "").slice(0, 10))
                    }
                    placeholder="10-digit mobile number"
                    pattern="[6-9][0-9]{9}"
                    maxLength={10}
                    required
                  />
                </div>

                <div className="checkout-field">
                  <label htmlFor="order-notes">
                    Delivery instructions <span>(Optional)</span>
                  </label>
                  <textarea
                    id="order-notes"
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    placeholder="For example: Call when you reach the gate."
                    rows={2}
                  />
                </div>
              </div>
            </section>

            <section className="checkout-card payment-card">
              <div className="checkout-card-heading">
                <div className="checkout-heading-icon payment-icon">
                  <span>₹</span>
                </div>
                <div>
                  <h2>Payment method</h2>
                  <p>Select your preferred payment option.</p>
                </div>
                <span className="checkout-section-tag">REQUIRED</span>
              </div>

              <div className="checkout-payment-list">
                <label
                  className={`checkout-payment-option ${
                    paymentMethod === "cod" ? "selected" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="payment"
                    value="cod"
                    checked={paymentMethod === "cod"}
                    onChange={() => setPaymentMethod("cod")}
                  />
                  <span className="checkout-payment-symbol">₹</span>
                  <span className="checkout-payment-text">
                    <strong>Cash on Delivery</strong>
                    <small>Pay in cash when your order arrives.</small>
                  </span>
                  <span className="checkout-payment-check">
                    {paymentMethod === "cod" ? "✓" : ""}
                  </span>
                </label>

                <label
                  className={`checkout-payment-option ${
                    paymentMethod === "mock" ? "selected" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="payment"
                    value="mock"
                    checked={paymentMethod === "mock"}
                    onChange={() => setPaymentMethod("mock")}
                  />
                  <span className="checkout-payment-symbol online-symbol">↗</span>
                  <span className="checkout-payment-text">
                    <strong>Online Payment (Demo)</strong>
                    <small>Simulated payment. No real money is charged.</small>
                  </span>
                  <span className="checkout-payment-check">
                    {paymentMethod === "mock" ? "✓" : ""}
                  </span>
                </label>
              </div>

              {paymentMethod === "mock" && (
                <div className="checkout-demo-payment">
                  <div className="checkout-field">
                    <label htmlFor="mock-outcome">Demo payment result</label>
                    <select
                      id="mock-outcome"
                      value={paymentOutcome}
                      onChange={(event) => setPaymentOutcome(event.target.value)}
                    >
                      <option value="success">Simulate successful payment</option>
                      <option value="failure">Simulate failed payment</option>
                    </select>
                    <small>
                      Demo only. This does not contact a real payment provider.
                    </small>
                  </div>
                </div>
              )}

              {error && (
                <div className="checkout-error" role="alert">
                  {error}
                  {error.includes("log in") && (
                    <button type="button" onClick={() => navigate("/")}>
                      Go to home and log in
                    </button>
                  )}
                </div>
              )}

              <div className="checkout-submit-area">
                <button
                  type="submit"
                  className="checkout-primary-button checkout-place-button"
                  disabled={submitting || couponLoading}
                >
                  {submitting
                    ? "Processing your order..."
                    : paymentMethod === "mock"
                      ? `Place order & simulate payment · ₹${total.toFixed(2)}`
                      : `Place order · ₹${total.toFixed(2)}`}
                </button>
                <p className="checkout-secure-note">
                  {paymentMethod === "mock"
                    ? "Demo payment only. No real money will be charged."
                    : "Review your details before confirming your order."}
                </p>
              </div>
            </section>
          </div>

          <aside className="checkout-summary">
            <div className="checkout-summary-heading">
              <div>
                <p className="checkout-summary-eyebrow">YOUR ORDER</p>
                <h2>Order summary</h2>
              </div>
              <span className="checkout-summary-count">{itemCount} items</span>
            </div>

            <div className="checkout-summary-items">
              {cart.items.map((item) => (
                <div className="checkout-summary-item" key={item.id}>
                  <div className="checkout-item-thumbnail">🍽</div>
                  <div className="checkout-summary-item-info">
                    <strong>{item.name}</strong>
                    <span>Quantity: {item.quantity}</span>
                  </div>
                  <strong className="checkout-item-price">
                    ₹
                    {(
                      Number(item.price || 0) * Number(item.quantity || 0)
                    ).toFixed(2)}
                  </strong>
                </div>
              ))}
            </div>

            <div className="checkout-coupon-section">
              <div className="checkout-coupon-heading">
                <span className="checkout-coupon-icon">%</span>
                <div>
                  <h3>Offers & coupons</h3>
                  <p>Save more on your order</p>
                </div>
              </div>

              <div className="checkout-available-coupons">
                {loadingCoupons ? (
                  <p className="checkout-address-hint">
                    Loading available coupons...
                  </p>
                ) : availableCoupons.length > 0 ? (
                  availableCoupons.map((coupon) => (
                    <div
                      className="checkout-available-coupon"
                      key={coupon.id}
                    >
                      <div className="checkout-coupon-ticket">
                        <strong>{coupon.code}</strong>
                        <span>
                          {coupon.discount_type === "percentage"
                            ? `${Number(coupon.discount_value)}% OFF`
                            : `₹${Number(coupon.discount_value).toFixed(2)} OFF`}
                        </span>
                        <small>
                          Minimum order ₹
                          {Number(coupon.minimum_order_amount).toFixed(2)}
                        </small>
                        {coupon.maximum_discount &&
                          coupon.discount_type === "percentage" && (
                            <small>
                              Maximum discount ₹
                              {Number(coupon.maximum_discount).toFixed(2)}
                            </small>
                          )}
                      </div>

                      <button
                        type="button"
                        disabled={
                          couponLoading ||
                          appliedCoupon?.coupon_code === coupon.code
                        }
                        onClick={() => {
                          setCouponCode(coupon.code);
                          applyCoupon(coupon.code);
                        }}
                      >
                        {appliedCoupon?.coupon_code === coupon.code
                          ? "Applied"
                          : "Apply"}
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="checkout-address-hint">
                    No available coupons right now.
                  </p>
                )}
              </div>

              <div className="checkout-coupon-form">
                <input
                  type="text"
                  value={couponCode}
                  onChange={(event) => {
                    const newCode = event.target.value.toUpperCase();
                    setCouponCode(newCode);

                    if (
                      appliedCoupon &&
                      newCode.trim() !==
                        appliedCoupon.coupon_code.toUpperCase()
                    ) {
                      setAppliedCoupon(null);
                      setCouponMessage("");
                    }

                    setCouponError("");
                  }}
                  placeholder="Enter coupon code"
                  maxLength={30}
                  disabled={couponLoading}
                  aria-label="Coupon code"
                />
                <button
                  type="button"
                  onClick={() => applyCoupon()}
                  disabled={couponLoading || !couponCode.trim()}
                >
                  {couponLoading ? "..." : "Apply"}
                </button>
              </div>

              {couponMessage && (
                <div className="checkout-coupon-success" role="status">
                  {couponMessage}
                </div>
              )}

              {couponError && (
                <div className="checkout-coupon-error" role="alert">
                  {couponError}
                </div>
              )}

              {appliedCoupon && (
                <button
                  type="button"
                  className="checkout-remove-coupon-button"
                  onClick={removeCoupon}
                >
                  Remove applied coupon
                </button>
              )}
            </div>

            <div className="checkout-bill">
              <h3>Bill details</h3>

              <div className="checkout-price-row">
                <span>Item subtotal</span>
                <span>₹{displayedSubtotal.toFixed(2)}</span>
              </div>

              {appliedCoupon && (
                <div className="checkout-price-row checkout-discount-row">
                  <span>Coupon discount</span>
                  <strong>-₹{discountAmount.toFixed(2)}</strong>
                </div>
              )}

              <div className="checkout-price-row">
                <span>Delivery fee</span>
                <span>₹{displayedDeliveryFee.toFixed(2)}</span>
              </div>

              <div className="checkout-total-row">
                <div>
                  <strong>To pay</strong>
                  <small>Inclusive of displayed charges</small>
                </div>
                <strong>₹{total.toFixed(2)}</strong>
              </div>
            </div>

            <div className="checkout-summary-footer">
              <span>✓</span>
              <p>Your order details are ready. Place your order when you're happy.</p>
            </div>

            <button
              type="button"
              className="checkout-back-button"
              onClick={() => navigate("/cart")}
            >
              ← Edit cart
            </button>
          </aside>
        </form>
      </div>
    </main>
  );
}

export default Checkout;
