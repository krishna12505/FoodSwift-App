
import { useCallback, useEffect, useState } from "react";

import "./DeliveryPartnerOnboardingWizard.css";

const API_BASE_URL = (
  import.meta.env.VITE_API_URL ||
  "http://127.0.0.1:8000/api"
).replace(/\/$/, "");

const DRAFT_URL =
  `${API_BASE_URL}/account/delivery-partner/onboarding/draft/`;

const SUBMIT_URL =
  `${API_BASE_URL}/account/delivery-partner/onboarding/submit/`;

const STEPS = [
  { id: "personal_details", title: "Personal Details" },
  { id: "address", title: "Address" },
  { id: "identity_bank", title: "Identity & Bank" },
  { id: "review", title: "Review & Submit" },
];

const initialProfile = {
  date_of_birth: "",
  gender: "",
  emergency_contact: "",
  address_line: "",
  landmark: "",
  city: "",
  state: "",
  postal_code: "",
  account_holder_name: "",
  bank_name: "",
  ifsc_code: "",
};

function getErrorMessage(data, fallback) {
  return (
    data?.message ||
    data?.detail ||
    fallback
  );
}

function DeliveryPartnerOnboardingWizard({
  token,
  onSubmitted,
}) {
  const [profile, setProfile] = useState(initialProfile);

  const [applicationData, setApplicationData] = useState({});

  const [pan, setPan] = useState("");
  const [bankAccountNumber, setBankAccountNumber] = useState("");

  const [panMasked, setPanMasked] = useState("");
  const [bankAccountMasked, setBankAccountMasked] = useState("");

  const [currentStep, setCurrentStep] = useState(0);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const apiRequest = useCallback(
    async (url, method = "GET", body = null) => {
      const headers = {
        "X-Onboarding-Token": token,
      };

      if (body !== null) {
        headers["Content-Type"] = "application/json";
      }

      const response = await fetch(url, {
        method,
        headers,
        body: body !== null ? JSON.stringify(body) : undefined,
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          getErrorMessage(
            data,
            `Request failed with status ${response.status}.`
          )
        );
      }

      return data;
    },
    [token]
  );

  // Load the previously saved onboarding draft.
  useEffect(() => {
    let cancelled = false;

    const loadDraft = async () => {
      setLoading(true);
      setError("");

      try {
        const data = await apiRequest(DRAFT_URL);

        if (cancelled) return;

        const savedProfile = data.profile || {};

        setProfile({
          date_of_birth: savedProfile.date_of_birth || "",
          gender: savedProfile.gender || "",
          emergency_contact: savedProfile.emergency_contact || "",
          address_line: savedProfile.address_line || "",
          landmark: savedProfile.landmark || "",
          city: savedProfile.city || "",
          state: savedProfile.state || "",
          postal_code: savedProfile.postal_code || "",
          account_holder_name:
            savedProfile.account_holder_name || "",
          bank_name: savedProfile.bank_name || "",
          ifsc_code: savedProfile.ifsc_code || "",
        });

        setPanMasked(savedProfile.pan_masked || "");

        setBankAccountMasked(
          savedProfile.bank_account_number_masked || ""
        );

        setApplicationData(data.application_data || {});

        const savedStep = STEPS.findIndex(
          (step) => step.id === data.current_step
        );

        setCurrentStep(savedStep >= 0 ? savedStep : 0);
      } catch (requestError) {
        if (!cancelled) {
          setError(requestError.message);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    if (token) {
      loadDraft();
    } else {
      setError("Delivery onboarding token is missing.");
      setLoading(false);
    }

    return () => {
      cancelled = true;
    };
  }, [apiRequest, token]);

  const updateProfile = (field, value) => {
    setProfile((previous) => ({
      ...previous,
      [field]: value,
    }));

    setError("");
    setSuccessMessage("");
  };

  // Save the current progress to the backend.
  const saveDraft = async (stepId = STEPS[currentStep].id) => {
    setSaving(true);
    setError("");
    setSuccessMessage("");

    try {
      const profilePayload = { ...profile };

      // Sensitive fields are sent only through profile.
      // Empty values are omitted so existing encrypted values
      // are not accidentally overwritten.
      if (pan.trim()) {
        profilePayload.pan = pan.trim().toUpperCase();
      }

      if (bankAccountNumber.trim()) {
        profilePayload.bank_account_number =
          bankAccountNumber.trim();
      }

      const data = await apiRequest(DRAFT_URL, "PATCH", {
        application_data: applicationData,
        profile: profilePayload,
        current_step: stepId,
      });

      const savedProfile = data.profile || {};

      setPan("");
      setBankAccountNumber("");

      setPanMasked(savedProfile.pan_masked || panMasked);

      setBankAccountMasked(
        savedProfile.bank_account_number_masked ||
          bankAccountMasked
      );

      setSuccessMessage("Your progress has been saved.");

      return true;
    } catch (requestError) {
      setError(requestError.message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const validateBeforeSubmit = () => {
    const requiredFields = [
      ["address_line", "Address"],
      ["city", "City"],
      ["state", "State"],
      ["postal_code", "Postal code"],
      ["account_holder_name", "Account holder name"],
      ["bank_name", "Bank name"],
      ["ifsc_code", "IFSC code"],
    ];

    for (const [field, label] of requiredFields) {
      if (!String(profile[field] || "").trim()) {
        setError(`${label} is required.`);
        return false;
      }
    }

    if (!pan.trim() && !panMasked) {
      setError("PAN number is required.");
      return false;
    }

    if (
      pan.trim() &&
      !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(
        pan.trim().toUpperCase()
      )
    ) {
      setError("Enter a valid 10-character Indian PAN.");
      return false;
    }

    if (!bankAccountNumber.trim() && !bankAccountMasked) {
      setError("Bank account number is required.");
      return false;
    }

    if (
      bankAccountNumber.trim() &&
      !/^[0-9]{9,18}$/.test(bankAccountNumber.trim())
    ) {
      setError("Bank account number must contain 9 to 18 digits.");
      return false;
    }

    if (
      !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(
        profile.ifsc_code.trim().toUpperCase()
      )
    ) {
      setError("Enter a valid 11-character IFSC code.");
      return false;
    }

    return true;
  };

  const handleNext = async () => {
    if (currentStep >= STEPS.length - 1) return;

    const nextStep = currentStep + 1;

    const saved = await saveDraft(STEPS[nextStep].id);

    if (saved) {
      setCurrentStep(nextStep);
      setSuccessMessage("Progress saved successfully.");
    }
  };

  const handleBack = () => {
    if (currentStep > 0) {
      setCurrentStep((previous) => previous - 1);
      setError("");
      setSuccessMessage("");
    }
  };

  const handleSubmit = async () => {
    if (!validateBeforeSubmit()) return;

    setSubmitting(true);
    setError("");
    setSuccessMessage("");

    try {
      // Save the final details before submitting.
      const saved = await saveDraft("review");

      if (!saved) return;

      const data = await apiRequest(
        SUBMIT_URL,
        "POST"
      );

      setSuccessMessage(
        data.message ||
          "Your application has been submitted successfully."
      );

      if (typeof onSubmitted === "function") {
        onSubmitted();
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  };

  const renderPersonalDetails = () => (
    <div className="delivery-form-section">
      <h2>Personal Details</h2>

      <p className="delivery-section-description">
        Provide your personal information for your delivery
        partner application.
      </p>

      <div className="delivery-form-grid">
        <div className="delivery-field">
          <label htmlFor="delivery-dob">
            Date of Birth
          </label>

          <input
            id="delivery-dob"
            type="date"
            value={profile.date_of_birth}
            max={new Date().toISOString().split("T")[0]}
            onChange={(event) =>
              updateProfile("date_of_birth", event.target.value)
            }
          />
        </div>

        <div className="delivery-field">
          <label htmlFor="delivery-gender">
            Gender
          </label>

          <select
            id="delivery-gender"
            value={profile.gender}
            onChange={(event) =>
              updateProfile("gender", event.target.value)
            }
          >
            <option value="">Select gender</option>
            <option value="Male">Male</option>
            <option value="Female">Female</option>
            <option value="Other">Other</option>
            <option value="Prefer not to say">
              Prefer not to say
            </option>
          </select>
        </div>

        <div className="delivery-field delivery-field-full">
          <label htmlFor="delivery-emergency">
            Emergency Contact
          </label>

          <input
            id="delivery-emergency"
            type="tel"
            placeholder="Enter emergency contact number"
            value={profile.emergency_contact}
            onChange={(event) =>
              updateProfile(
                "emergency_contact",
                event.target.value
              )
            }
          />
        </div>
      </div>
    </div>
  );

  const renderAddress = () => (
    <div className="delivery-form-section">
      <h2>Address Details</h2>

      <p className="delivery-section-description">
        Enter your current residential address.
      </p>

      <div className="delivery-form-grid">
        <div className="delivery-field delivery-field-full">
          <label htmlFor="delivery-address">
            Address *
          </label>

          <textarea
            id="delivery-address"
            rows="3"
            placeholder="House number, street and area"
            value={profile.address_line}
            onChange={(event) =>
              updateProfile("address_line", event.target.value)
            }
          />
        </div>

        <div className="delivery-field delivery-field-full">
          <label htmlFor="delivery-landmark">
            Landmark
          </label>

          <input
            id="delivery-landmark"
            type="text"
            placeholder="Nearby landmark"
            value={profile.landmark}
            onChange={(event) =>
              updateProfile("landmark", event.target.value)
            }
          />
        </div>

        <div className="delivery-field">
          <label htmlFor="delivery-city">
            City *
          </label>

          <input
            id="delivery-city"
            type="text"
            placeholder="City"
            value={profile.city}
            onChange={(event) =>
              updateProfile("city", event.target.value)
            }
          />
        </div>

        <div className="delivery-field">
          <label htmlFor="delivery-state">
            State *
          </label>

          <input
            id="delivery-state"
            type="text"
            placeholder="State"
            value={profile.state}
            onChange={(event) =>
              updateProfile("state", event.target.value)
            }
          />
        </div>

        <div className="delivery-field">
          <label htmlFor="delivery-postal">
            Postal Code *
          </label>

          <input
            id="delivery-postal"
            type="text"
            inputMode="numeric"
            maxLength="10"
            placeholder="Postal code"
            value={profile.postal_code}
            onChange={(event) =>
              updateProfile("postal_code", event.target.value)
            }
          />
        </div>
      </div>
    </div>
  );

  const renderIdentityBank = () => (
    <div className="delivery-form-section">
      <h2>Identity & Bank Details</h2>

      <p className="delivery-section-description">
        These details are required for identity verification
        and delivery partner payments.
      </p>

      <div className="delivery-form-grid">
        <div className="delivery-field delivery-field-full">
          <label htmlFor="delivery-pan">
            PAN Number *
          </label>

          <input
            id="delivery-pan"
            type="text"
            maxLength="10"
            placeholder={
              panMasked
                ? "Enter a new PAN only if you want to change it"
                : "Enter your PAN number"
            }
            value={pan}
            autoCapitalize="characters"
            onChange={(event) =>
              setPan(event.target.value.toUpperCase())
            }
          />

          {panMasked && (
            <small className="delivery-field-hint">
              Previously saved PAN: {panMasked}. Leave blank
              to keep it unchanged.
            </small>
          )}
        </div>

        <div className="delivery-field">
          <label htmlFor="delivery-holder">
            Account Holder Name *
          </label>

          <input
            id="delivery-holder"
            type="text"
            placeholder="Name on bank account"
            value={profile.account_holder_name}
            onChange={(event) =>
              updateProfile(
                "account_holder_name",
                event.target.value
              )
            }
          />
        </div>

        <div className="delivery-field">
          <label htmlFor="delivery-bank">
            Bank Name *
          </label>

          <input
            id="delivery-bank"
            type="text"
            placeholder="Bank name"
            value={profile.bank_name}
            onChange={(event) =>
              updateProfile("bank_name", event.target.value)
            }
          />
        </div>

        <div className="delivery-field delivery-field-full">
          <label htmlFor="delivery-account">
            Bank Account Number *
          </label>

          <input
            id="delivery-account"
            type="password"
            inputMode="numeric"
            maxLength="18"
            autoComplete="off"
            placeholder={
              bankAccountMasked
                ? "Enter a new account number only if changing it"
                : "Enter bank account number"
            }
            value={bankAccountNumber}
            onChange={(event) =>
              setBankAccountNumber(
                event.target.value.replace(/\D/g, "")
              )
            }
          />

          {bankAccountMasked && (
            <small className="delivery-field-hint">
              Previously saved account: {bankAccountMasked}.
              Leave blank to keep it unchanged.
            </small>
          )}
        </div>

        <div className="delivery-field delivery-field-full">
          <label htmlFor="delivery-ifsc">
            IFSC Code *
          </label>

          <input
            id="delivery-ifsc"
            type="text"
            maxLength="11"
            placeholder="Enter 11-character IFSC code"
            value={profile.ifsc_code}
            onChange={(event) =>
              updateProfile(
                "ifsc_code",
                event.target.value.toUpperCase()
              )
            }
          />
        </div>
      </div>

      <div className="delivery-security-note">
        <strong>Security notice</strong>
        <p>
          PAN and bank account information are sent through
          the secure profile endpoint and encrypted by the
          backend. They are not stored in application_data.
        </p>
      </div>
    </div>
  );

  const renderReview = () => (
    <div className="delivery-form-section">
      <h2>Review Your Application</h2>

      <p className="delivery-section-description">
        Review your details before submitting your application
        for Super Admin approval.
      </p>

      <div className="delivery-review-group">
        <h3>Personal Details</h3>

        <div className="delivery-review-row">
          <span>Date of Birth</span>
          <strong>{profile.date_of_birth || "Not provided"}</strong>
        </div>

        <div className="delivery-review-row">
          <span>Gender</span>
          <strong>{profile.gender || "Not provided"}</strong>
        </div>

        <div className="delivery-review-row">
          <span>Emergency Contact</span>
          <strong>
            {profile.emergency_contact || "Not provided"}
          </strong>
        </div>
      </div>

      <div className="delivery-review-group">
        <h3>Address</h3>

        <div className="delivery-review-row">
          <span>Address</span>
          <strong>{profile.address_line || "Not provided"}</strong>
        </div>

        <div className="delivery-review-row">
          <span>Landmark</span>
          <strong>{profile.landmark || "Not provided"}</strong>
        </div>

        <div className="delivery-review-row">
          <span>City</span>
          <strong>{profile.city || "Not provided"}</strong>
        </div>

        <div className="delivery-review-row">
          <span>State</span>
          <strong>{profile.state || "Not provided"}</strong>
        </div>

        <div className="delivery-review-row">
          <span>Postal Code</span>
          <strong>{profile.postal_code || "Not provided"}</strong>
        </div>
      </div>

      <div className="delivery-review-group">
        <h3>Identity & Bank Details</h3>

        <div className="delivery-review-row">
          <span>PAN</span>
          <strong>
            {panMasked || (pan ? "New PAN provided" : "Not provided")}
          </strong>
        </div>

        <div className="delivery-review-row">
          <span>Account Holder</span>
          <strong>
            {profile.account_holder_name || "Not provided"}
          </strong>
        </div>

        <div className="delivery-review-row">
          <span>Bank</span>
          <strong>{profile.bank_name || "Not provided"}</strong>
        </div>

        <div className="delivery-review-row">
          <span>Account Number</span>
          <strong>
            {bankAccountMasked ||
              (bankAccountNumber
                ? "New account number provided"
                : "Not provided")}
          </strong>
        </div>

        <div className="delivery-review-row">
          <span>IFSC</span>
          <strong>{profile.ifsc_code || "Not provided"}</strong>
        </div>
      </div>

      <div className="delivery-submit-note">
        By submitting, you confirm that the information
        provided is accurate. Your account will remain
        inactive until Super Admin approval.
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="delivery-onboarding-loading">
        <div className="delivery-loading-spinner" />
        <p>Loading your saved application...</p>
      </div>
    );
  }

  return (
    <div className="delivery-onboarding">
      <div className="delivery-onboarding-header">
        <span className="delivery-onboarding-tag">
          FoodSwift Delivery Partner
        </span>

        <h1>Complete Your Application</h1>

        <p>
          Complete the following details to apply as a
          FoodSwift delivery partner.
        </p>
      </div>

      <div className="delivery-progress">
        {STEPS.map((step, index) => (
          <div
            key={step.id}
            className={`delivery-progress-step ${
              index === currentStep ? "active" : ""
            } ${
              index < currentStep ? "completed" : ""
            }`}
          >
            <span className="delivery-progress-number">
              {index < currentStep ? "✓" : index + 1}
            </span>

            <span className="delivery-progress-title">
              {step.title}
            </span>
          </div>
        ))}
      </div>

      {error && (
        <div className="delivery-alert error" role="alert">
          {error}
        </div>
      )}

      {successMessage && (
        <div className="delivery-alert success" role="status">
          {successMessage}
        </div>
      )}

      {currentStep === 0 && renderPersonalDetails()}
      {currentStep === 1 && renderAddress()}
      {currentStep === 2 && renderIdentityBank()}
      {currentStep === 3 && renderReview()}

      <div className="delivery-onboarding-actions">
        {currentStep > 0 && (
          <button
            type="button"
            className="delivery-secondary-button"
            onClick={handleBack}
            disabled={saving || submitting}
          >
            Back
          </button>
        )}

        <button
          type="button"
          className="delivery-save-button"
          onClick={() => saveDraft()}
          disabled={saving || submitting}
        >
          {saving ? "Saving..." : "Save Progress"}
        </button>

        {currentStep < STEPS.length - 1 ? (
          <button
            type="button"
            className="delivery-primary-button"
            onClick={handleNext}
            disabled={saving || submitting}
          >
            {saving ? "Saving..." : "Continue"}
          </button>
        ) : (
          <button
            type="button"
            className="delivery-primary-button"
            onClick={handleSubmit}
            disabled={saving || submitting}
          >
            {submitting
              ? "Submitting..."
              : "Submit Application"}
          </button>
        )}
      </div>

      <p className="delivery-onboarding-footer">
        Your application will be reviewed by the FoodSwift
        Super Admin team.
      </p>
    </div>
  );
}

export default DeliveryPartnerOnboardingWizard;
