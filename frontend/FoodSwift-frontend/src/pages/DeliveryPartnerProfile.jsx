
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import API_BASE_URL from "../config/api";
import "./DeliveryPartnerProfile.css";

const PROFILE_API_URL =
  `${API_BASE_URL.replace(/\/+$/, "")}/account/delivery-partner/profile/`;

const getInitialFormData = (data = {}) => ({
  name: data.account?.name || "",
  phone: data.account?.phone || "",
  date_of_birth: data.profile?.date_of_birth || "",
  gender: data.profile?.gender || "",
  emergency_contact: data.profile?.emergency_contact || "",
  address_line: data.profile?.address_line || "",
  landmark: data.profile?.landmark || "",
  city: data.profile?.city || "",
  state: data.profile?.state || "",
  postal_code: data.profile?.postal_code || "",
});

const getErrorMessage = (data) => {
  if (!data) return "Something went wrong. Please try again.";

  if (typeof data.error === "string") return data.error;
  if (typeof data.detail === "string") return data.detail;
  if (typeof data.message === "string") return data.message;

  if (typeof data === "string") return data;

  if (typeof data === "object") {
    return Object.entries(data)
      .map(([field, messages]) => {
        const message = Array.isArray(messages)
          ? messages.join(", ")
          : typeof messages === "string"
            ? messages
            : JSON.stringify(messages);

        return `${field}: ${message}`;
      })
      .join("\n");
  }

  return "Something went wrong. Please try again.";
};

async function parseResponse(response) {
  const contentType = response.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    return response.json();
  }

  const text = await response.text();
  return text ? { detail: text } : {};
}

function DeliveryPartnerProfile() {
  const navigate = useNavigate();

  const [profile, setProfile] = useState(null);
  const [formData, setFormData] = useState(() =>
    getInitialFormData()
  );

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // =========================================
  // AUTHENTICATION HEADERS
  // =========================================

  const getAuthHeaders = useCallback(() => {
    const token = localStorage.getItem("accessToken");

    if (!token) {
      navigate("/");
      return null;
    }

    return {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
  }, [navigate]);

  // =========================================
  // FETCH DELIVERY PARTNER PROFILE
  // =========================================

  const fetchProfile = useCallback(async () => {
    setLoading(true);
    setError("");
    setSuccess("");

    try {
      const headers = getAuthHeaders();

      if (!headers) return;

      const response = await fetch(PROFILE_API_URL, {
        method: "GET",
        headers,
      });

      const data = await parseResponse(response);

      if (!response.ok) {
        if (response.status === 401) {
          localStorage.removeItem("accessToken");
          localStorage.removeItem("refreshToken");
          navigate("/");
        }

        throw new Error(getErrorMessage(data));
      }

      setProfile(data);
      setFormData(getInitialFormData(data));
    } catch (err) {
      setError(
        err.message || "Unable to load your profile."
      );
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders, navigate]);

  useEffect(() => {
    fetchProfile();
  }, [fetchProfile]);

  // =========================================
  // HANDLE INPUT CHANGES
  // =========================================

  const handleChange = (event) => {
    const { name, value } = event.target;

    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));

    setError("");
    setSuccess("");
  };

  // =========================================
  // UPDATE DELIVERY PARTNER PROFILE
  // =========================================

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (saving) return;

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const headers = getAuthHeaders();

      if (!headers) return;

      const response = await fetch(PROFILE_API_URL, {
        method: "PATCH",
        headers,
        body: JSON.stringify(formData),
      });

      const data = await parseResponse(response);

      if (!response.ok) {
        if (response.status === 401) {
          localStorage.removeItem("accessToken");
          localStorage.removeItem("refreshToken");
          navigate("/");
        }

        throw new Error(getErrorMessage(data));
      }

      setProfile(data);
      setFormData(getInitialFormData(data));

      setSuccess(
        data.message || "Profile updated successfully."
      );
    } catch (err) {
      setError(
        err.message || "Unable to update your profile."
      );
    } finally {
      setSaving(false);
    }
  };

  // =========================================
  // LOADING STATE
  // =========================================

  if (loading) {
    return (
      <div className="dp-profile-loading">
        Loading your profile...
      </div>
    );
  }

  // =========================================
  // ERROR STATE
  // =========================================

  if (!profile) {
    return (
      <div className="dp-profile-container">
        <div className="dp-profile-header">
          <div>
            <h1>My Profile</h1>
            <p>Unable to load your delivery partner information.</p>
          </div>
        </div>

        {error && (
          <div className="dp-profile-alert error">
            {error}
          </div>
        )}

        <div className="dp-profile-actions">
          <button
            type="button"
            className="dp-cancel-button"
            onClick={() => navigate("/delivery-dashboard")}
          >
            Back to Dashboard
          </button>

          <button
            type="button"
            className="dp-save-button"
            onClick={fetchProfile}
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  // =========================================
  // PROFILE DATA
  // =========================================

  const account = profile.account || {};
  const details = profile.profile || {};
  const application = profile.application || {};

  return (
    <div className="dp-profile-container">

      {/* =====================================
          PAGE HEADER
      ===================================== */}

      <div className="dp-profile-header">
        <div>
          <h1>My Profile</h1>
          <p>
            Manage your delivery partner information.
          </p>
        </div>

        <button
          type="button"
          className="dp-back-button"
          onClick={() => navigate("/delivery-dashboard")}
        >
          Back to Dashboard
        </button>
      </div>

      {/* =====================================
          ALERT MESSAGES
      ===================================== */}

      {error && (
        <div
          className="dp-profile-alert error"
          role="alert"
        >
          {error}
        </div>
      )}

      {success && (
        <div
          className="dp-profile-alert success"
          role="status"
        >
          {success}
        </div>
      )}

      {/* =====================================
          PROFILE CARD
      ===================================== */}

      <div className="dp-profile-card">

        {/* ===================================
            PROFILE SUMMARY
        =================================== */}

        <div className="dp-profile-summary">
          <div className="dp-profile-avatar">
            {(account.name || "D")
              .charAt(0)
              .toUpperCase()}
          </div>

          <div>
            <h2>
              {account.name || "Delivery Partner"}
            </h2>

            <p>{account.email || "Email unavailable"}</p>

            <span className="dp-status-approved">
              {account.delivery_partner_status || "Approved"}
            </span>
          </div>
        </div>

        {/* ===================================
            APPLICATION INFORMATION
        =================================== */}

        {application.status && (
          <div className="dp-profile-application">
            <p>
              <strong>Application status:</strong>{" "}
              {application.status.replaceAll("_", " ")}
            </p>

            {application.submitted_at && (
              <p>
                <strong>Submitted:</strong>{" "}
                {new Date(
                  application.submitted_at
                ).toLocaleDateString("en-IN")}
              </p>
            )}
          </div>
        )}

        {/* ===================================
            PROFILE FORM
        =================================== */}

        <form onSubmit={handleSubmit}>

          {/* =================================
              PERSONAL INFORMATION
          ================================= */}

          <section className="dp-profile-section">
            <h3>Personal Information</h3>

            <div className="dp-profile-grid">

              <label>
                Full Name

                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleChange}
                  maxLength={100}
                  required
                  autoComplete="name"
                />
              </label>

              <label>
                Email Address

                <input
                  type="email"
                  value={account.email || ""}
                  disabled
                />

                <small>
                  Contact support if you need to change your email.
                </small>
              </label>

              <label>
                Phone Number

                <input
                  type="tel"
                  name="phone"
                  value={formData.phone}
                  onChange={handleChange}
                  maxLength={15}
                  autoComplete="tel"
                />
              </label>

              <label>
                Date of Birth

                <input
                  type="date"
                  name="date_of_birth"
                  value={formData.date_of_birth}
                  onChange={handleChange}
                  max={new Date().toISOString().split("T")[0]}
                />
              </label>

              <label>
                Gender

                <select
                  name="gender"
                  value={formData.gender}
                  onChange={handleChange}
                >
                  <option value="">Select gender</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                  <option value="Prefer not to say">
                    Prefer not to say
                  </option>
                </select>
              </label>

              <label>
                Emergency Contact

                <input
                  type="tel"
                  name="emergency_contact"
                  value={formData.emergency_contact}
                  onChange={handleChange}
                  maxLength={15}
                />
              </label>

            </div>
          </section>

          {/* =================================
              ADDRESS INFORMATION
          ================================= */}

          <section className="dp-profile-section">
            <h3>Address Information</h3>

            <div className="dp-profile-grid">

              <label className="dp-full-width">
                Address

                <input
                  type="text"
                  name="address_line"
                  value={formData.address_line}
                  onChange={handleChange}
                  maxLength={255}
                  autoComplete="street-address"
                />
              </label>

              <label>
                Landmark

                <input
                  type="text"
                  name="landmark"
                  value={formData.landmark}
                  onChange={handleChange}
                  maxLength={255}
                />
              </label>

              <label>
                City

                <input
                  type="text"
                  name="city"
                  value={formData.city}
                  onChange={handleChange}
                  maxLength={100}
                  autoComplete="address-level2"
                />
              </label>

              <label>
                State

                <input
                  type="text"
                  name="state"
                  value={formData.state}
                  onChange={handleChange}
                  maxLength={100}
                  autoComplete="address-level1"
                />
              </label>

              <label>
                Postal Code

                <input
                  type="text"
                  name="postal_code"
                  value={formData.postal_code}
                  onChange={handleChange}
                  maxLength={10}
                  autoComplete="postal-code"
                />
              </label>

            </div>
          </section>

          {/* =================================
              BANK AND VERIFICATION INFORMATION
          ================================= */}

          <section className="dp-profile-section">
            <h3>Bank & Verification Information</h3>

            <div className="dp-profile-grid">

              <label>
                PAN Number

                <input
                  type="text"
                  value={details.masked_pan || "Not available"}
                  disabled
                  readOnly
                />

                <small>
                  Your PAN is encrypted and displayed in masked form.
                </small>
              </label>

              <label>
                Bank Account Number

                <input
                  type="text"
                  value={
                    details.masked_bank_account_number ||
                    "Not available"
                  }
                  disabled
                  readOnly
                />

                <small>
                  Your bank account number is protected.
                </small>
              </label>

              <label>
                Account Holder Name

                <input
                  type="text"
                  value={details.account_holder_name || ""}
                  disabled
                  readOnly
                />
              </label>

              <label>
                Bank Name

                <input
                  type="text"
                  value={details.bank_name || ""}
                  disabled
                  readOnly
                />
              </label>

              <label>
                IFSC Code

                <input
                  type="text"
                  value={details.ifsc_code || ""}
                  disabled
                  readOnly
                />
              </label>

            </div>
          </section>

          {/* =================================
              FORM ACTIONS
          ================================= */}

          <div className="dp-profile-actions">

            <button
              type="button"
              className="dp-cancel-button"
              onClick={() => navigate("/delivery-dashboard")}
              disabled={saving}
            >
              Cancel
            </button>

            <button
              type="submit"
              className="dp-save-button"
              disabled={saving}
            >
              {saving
                ? "Saving..."
                : "Save Changes"}
            </button>

          </div>
        </form>
      </div>
    </div>
  );
}

export default DeliveryPartnerProfile;
