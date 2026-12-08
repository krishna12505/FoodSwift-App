
import { useEffect, useState } from "react";
import API_BASE_URL from "../config/api";
import "./RestaurantOnboardingWizard.css";

const API_ROOT = API_BASE_URL.replace(/\/$/, "");

const STEPS = [
  {
    id: "basic_info",
    title: "Basic Information",
    shortTitle: "Basic Info",
    description: "Tell us about your restaurant and how customers can contact you.",
    fields: [
      {
        name: "name",
        label: "Restaurant Name",
        placeholder: "Enter your restaurant name",
        required: true,
        hint: "Use the name customers will recognize.",
      },
      {
        name: "description",
        label: "Restaurant Description",
        type: "textarea",
        placeholder: "Describe your restaurant, specialties and food...",
        hint: "A good description helps customers understand your restaurant.",
      },
      {
        name: "phone",
        label: "Restaurant Contact Number",
        placeholder: "Enter a 10-digit mobile number",
        required: true,
        type: "tel",
      },
      {
        name: "cuisine",
        label: "Primary Cuisine",
        placeholder: "Example: North Indian, South Indian, Chinese",
        required: true,
      },
    ],
  },
  {
    id: "address",
    title: "Restaurant Address",
    shortTitle: "Address",
    description: "Provide the location where your restaurant operates.",
    fields: [
      {
        name: "address",
        label: "Full Restaurant Address",
        type: "textarea",
        placeholder: "Building, street, area and locality",
        required: true,
      },
      {
        name: "city",
        label: "City",
        placeholder: "Enter your city",
        required: true,
      },
      {
        name: "state",
        label: "State",
        placeholder: "Enter your state",
      },
      {
        name: "postal_code",
        label: "Postal Code",
        placeholder: "6-digit PIN code",
        type: "text",
      },
      {
        name: "landmark",
        label: "Nearby Landmark",
        placeholder: "Example: Near a shopping mall",
      },
    ],
  },
  {
    id: "hours",
    title: "Operating Hours",
    shortTitle: "Hours",
    description: "Let customers know when your restaurant is available.",
    fields: [
      {
        name: "opening_time",
        label: "Opening Time",
        type: "time",
      },
      {
        name: "closing_time",
        label: "Closing Time",
        type: "time",
      },
      {
        name: "working_days",
        label: "Working Days",
        placeholder: "Example: Monday to Sunday",
      },
      {
        name: "is_open",
        label: "Is Your Restaurant Currently Operating?",
        type: "select",
        options: [
          { value: "true", label: "Yes, currently operating" },
          { value: "false", label: "No, not currently operating" },
        ],
      },
    ],
  },
  {
    id: "details",
    title: "Restaurant Details",
    shortTitle: "Details",
    description: "Share more information about your restaurant and facilities.",
    fields: [
      {
        name: "food_categories",
        label: "Food Categories",
        placeholder: "Example: Biryani, Pizza, Chinese",
      },
      {
        name: "dining_type",
        label: "Dining Type",
        placeholder: "Example: Dine-in, Takeaway, Delivery",
      },
      {
        name: "facilities",
        label: "Facilities Available",
        type: "textarea",
        placeholder: "Example: Parking, AC, Wi-Fi",
      },
      {
        name: "seating_capacity",
        label: "Seating Capacity",
        type: "number",
        placeholder: "Enter number of seats",
      },
    ],
  },
  {
    id: "images",
    title: "Restaurant Images",
    shortTitle: "Images",
    description: "Add links to your restaurant logo and cover image.",
    fields: [
      {
        name: "image",
        label: "Restaurant Logo / Image URL",
        type: "url",
        placeholder: "https://example.com/restaurant-logo.jpg",
      },
      {
        name: "cover_image",
        label: "Restaurant Cover Image URL",
        type: "url",
        placeholder: "https://example.com/restaurant-cover.jpg",
      },
    ],
  },
  {
    id: "documents",
    title: "Business Documents",
    shortTitle: "Documents",
    description: "Provide your business registration and food safety details.",
    fields: [
      {
        name: "fssai_license_number",
        label: "FSSAI Licence Number",
        placeholder: "Enter your FSSAI licence number",
      },
      {
        name: "fssai_expiry_date",
        label: "FSSAI Expiry Date",
        type: "date",
      },
      {
        name: "gst_number",
        label: "GST Number",
        placeholder: "Enter your GST number, if applicable",
      },
      {
        name: "business_registration_type",
        label: "Business Registration Type",
        placeholder: "Example: Proprietorship, Partnership, LLP",
      },
    ],
  },
  {
    id: "bank_details",
    title: "Bank & Settlement Information",
    shortTitle: "Settlement",
    description: "Understand how restaurant payments and settlements will be handled.",
    fields: [],
  },
  {
    id: "review",
    title: "Review & Submit",
    shortTitle: "Review",
    description: "Review the information you provided before submitting your application.",
    fields: [],
  },
];

function RestaurantOnboardingWizard({ token, onSubmitted }) {
  const [formData, setFormData] = useState({
    city: "Hyderabad",
    state: "Telangana",
    is_open: "true",
  });

  const [currentStep, setCurrentStep] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const current = STEPS[currentStep];
  const progress = ((currentStep + 1) / STEPS.length) * 100;

  const headers = {
    "Content-Type": "application/json",
    "X-Onboarding-Token": token,
  };

  useEffect(() => {
    let cancelled = false;

    async function loadDraft() {
      try {
        const response = await fetch(
          `${API_ROOT}/restaurants/onboarding/draft/`,
          {
            method: "GET",
            headers: {
              "X-Onboarding-Token": token,
            },
          }
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            data.detail || "Could not load your application."
          );
        }

        if (cancelled) return;

        setFormData((previous) => ({
          ...previous,
          ...(data.application_data || {}),
        }));

        const savedIndex = STEPS.findIndex(
          (step) => step.id === data.current_step
        );

        setCurrentStep(savedIndex >= 0 ? savedIndex : 0);
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    if (token) {
      loadDraft();
    } else {
      setError("Your onboarding access token is missing.");
      setLoading(false);
    }

    return () => {
      cancelled = true;
    };
  }, [token]);

  const updateField = (name, value) => {
    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));

    setError("");
    setMessage("");
  };

  const validateCurrentStep = () => {
    for (const field of current.fields) {
      if (
        field.required &&
        !String(formData[field.name] || "").trim()
      ) {
        setError(`${field.label} is required.`);
        return false;
      }
    }

    setError("");
    return true;
  };

  const validateApplication = () => {
    const requiredFields = [
      ["name", "Restaurant Name"],
      ["phone", "Restaurant Contact Number"],
      ["cuisine", "Cuisine Type"],
      ["address", "Restaurant Address"],
      ["city", "City"],
    ];

    for (const [name, label] of requiredFields) {
      if (!String(formData[name] || "").trim()) {
        setError(
          `${label} is required. Please complete the relevant section.`
        );
        return false;
      }
    }

    setError("");
    return true;
  };

  const getPayload = () => ({
    ...formData,
    is_open: formData.is_open === "false" ? false : true,
    opening_time: formData.opening_time || null,
    closing_time: formData.closing_time || null,
  });

  const saveDraft = async (nextStep) => {
    setSaving(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(
        `${API_ROOT}/restaurants/onboarding/draft/`,
        {
          method: "PATCH",
          headers,
          body: JSON.stringify({
            application_data: getPayload(),
            current_step: nextStep,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.detail || "Unable to save your progress."
        );
      }

      setMessage("Your application progress has been saved.");
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleNext = async () => {
    if (!validateCurrentStep()) return;

    const nextIndex = Math.min(
      currentStep + 1,
      STEPS.length - 1
    );

    const saved = await saveDraft(STEPS[nextIndex].id);

    if (saved) {
      setCurrentStep(nextIndex);
      setMessage("");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handlePrevious = async () => {
    if (currentStep === 0) return;

    const previousIndex = currentStep - 1;
    const saved = await saveDraft(STEPS[previousIndex].id);

    if (saved) {
      setCurrentStep(previousIndex);
      setMessage("");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleEdit = async (stepIndex) => {
    const saved = await saveDraft(STEPS[stepIndex].id);

    if (saved) {
      setCurrentStep(stepIndex);
      setMessage("");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleSubmit = async () => {
    if (!validateApplication()) return;

    const confirmed = window.confirm(
      "Submit your restaurant application for Super Admin review?"
    );

    if (!confirmed) return;

    const saved = await saveDraft("review");
    if (!saved) return;

    setSubmitting(true);
    setError("");

    try {
      const response = await fetch(
        `${API_ROOT}/restaurants/onboarding/submit/`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({}),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message ||
          data.detail ||
          "Application submission failed."
        );
      }

      if (onSubmitted) {
        onSubmitted(data);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const renderField = (field) => (
    <div
      className="onboarding-field"
      key={field.name}
    >
      <label htmlFor={`onboarding-${field.name}`}>
        {field.label}
        {field.required && (
          <span className="required-mark"> *</span>
        )}
      </label>

      {field.type === "textarea" ? (
        <textarea
          id={`onboarding-${field.name}`}
          value={formData[field.name] || ""}
          placeholder={field.placeholder || ""}
          onChange={(event) =>
            updateField(field.name, event.target.value)
          }
          rows={4}
        />
      ) : field.type === "select" ? (
        <select
          id={`onboarding-${field.name}`}
          value={formData[field.name] ?? field.defaultValue ?? ""}
          onChange={(event) =>
            updateField(field.name, event.target.value)
          }
        >
          {field.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={`onboarding-${field.name}`}
          type={field.type || "text"}
          value={formData[field.name] ?? field.defaultValue ?? ""}
          placeholder={field.placeholder || ""}
          onChange={(event) =>
            updateField(field.name, event.target.value)
          }
        />
      )}

      {field.hint && (
        <small className="onboarding-field-hint">
          {field.hint}
        </small>
      )}
    </div>
  );

  const renderReviewValue = (field) => {
    const value = formData[field.name];

    if (value === undefined || value === null || value === "") {
      return "Not provided";
    }

    if (field.name === "is_open") {
      return value === true || value === "true"
        ? "Currently operating"
        : "Not currently operating";
    }

    return String(value);
  };

  if (loading) {
    return (
      <div className="onboarding-loading">
        <div className="onboarding-spinner" />
        <h3>Preparing your application</h3>
        <p>Please wait while we retrieve your saved progress.</p>
      </div>
    );
  }

  return (
    <div className="restaurant-onboarding">
      <header className="onboarding-header">
        <div className="onboarding-brand">
          <div className="onboarding-brand-mark">F</div>
          <div>
            <h2>FoodSwift</h2>
            <span>Restaurant Partner Portal</span>
          </div>
        </div>

        <div className="onboarding-header-status">
          <span className="onboarding-status-dot" />
          New Partner Application
        </div>
      </header>

      <div className="onboarding-intro">
        <span className="onboarding-eyebrow">
          RESTAURANT PARTNER REGISTRATION
        </span>

        <h1>Let's get your restaurant on FoodSwift</h1>

        <p>
          Complete the following sections to submit your restaurant
          for verification and approval.
        </p>
      </div>

      <section className="onboarding-progress-card">
        <div className="onboarding-progress-top">
          <div>
            <span className="onboarding-progress-caption">
              APPLICATION PROGRESS
            </span>
            <strong>
              Step {currentStep + 1} of {STEPS.length}
            </strong>
          </div>

          <span className="onboarding-progress-percent">
            {Math.round(progress)}% completed
          </span>
        </div>

        <div
          className="onboarding-progress-track"
          role="progressbar"
          aria-valuenow={Math.round(progress)}
          aria-valuemin="0"
          aria-valuemax="100"
        >
          <div
            className="onboarding-progress-fill"
            style={{ width: `${progress}%` }}
          />
        </div>
      </section>

      <nav
        className="onboarding-step-navigation"
        aria-label="Application steps"
      >
        {STEPS.map((step, index) => {
          const completed = index < currentStep;
          const active = index === currentStep;

          return (
            <div
              key={step.id}
              className={`onboarding-step-indicator ${
                active ? "active" : ""
              } ${completed ? "completed" : ""}`}
            >
              <div className="onboarding-step-circle">
                {completed ? "✓" : String(index + 1).padStart(2, "0")}
              </div>

              <span>{step.shortTitle}</span>
            </div>
          );
        })}
      </nav>

      <main className="onboarding-section">
        <div className="onboarding-section-heading">
          <div className="onboarding-section-number">
            {String(currentStep + 1).padStart(2, "0")}
          </div>

          <div>
            <h2>{current.title}</h2>
            <p>{current.description}</p>
          </div>
        </div>

        {current.id === "bank_details" && (
          <div className="onboarding-information">
            <div className="onboarding-information-icon">i</div>
            <div>
              <h4>Secure payment settlement setup</h4>
              <p>
                Your bank account and settlement details will be
                collected through a separate secure process before
                your restaurant is activated. Do not enter bank
                account numbers, card details or banking passwords
                into this application.
              </p>
            </div>
          </div>
        )}

        {current.id === "review" ? (
          <div className="onboarding-review">
            {STEPS.filter(
              (step) =>
                !["review", "bank_details"].includes(step.id)
            ).map((step) => {
              const stepIndex = STEPS.findIndex(
                (item) => item.id === step.id
              );

              return (
                <section
                  className="onboarding-review-section"
                  key={step.id}
                >
                  <div className="onboarding-review-heading">
                    <h3>{step.title}</h3>

                    <button
                      type="button"
                      className="onboarding-edit-button"
                      onClick={() => handleEdit(stepIndex)}
                      disabled={saving || submitting}
                    >
                      Edit details
                    </button>
                  </div>

                  <div className="onboarding-review-grid">
                    {step.fields.map((field) => (
                      <div
                        className="onboarding-review-item"
                        key={field.name}
                      >
                        <span>{field.label}</span>
                        <strong>
                          {renderReviewValue(field)}
                        </strong>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}

            <div className="onboarding-review-notice">
              Please ensure that all the information provided is
              accurate. Your application will be sent to the FoodSwift
              Super Admin team for verification.
            </div>
          </div>
        ) : (
          current.fields.length > 0 && (
            <div className="onboarding-fields">
              {current.fields.map(renderField)}
            </div>
          )
        )}
      </main>

      {error && (
        <div className="onboarding-alert onboarding-alert-error" role="alert">
          <span>!</span>
          {error}
        </div>
      )}

      {message && (
        <div className="onboarding-alert onboarding-alert-success" role="status">
          <span>✓</span>
          {message}
        </div>
      )}

      <footer className="onboarding-actions">
        <button
          type="button"
          className="onboarding-secondary-button"
          onClick={handlePrevious}
          disabled={currentStep === 0 || saving || submitting}
        >
          ← Previous
        </button>

        <button
          type="button"
          className="onboarding-save-button"
          onClick={() => saveDraft(current.id)}
          disabled={saving || submitting}
        >
          {saving ? "Saving..." : "Save Progress"}
        </button>

        {currentStep < STEPS.length - 1 ? (
          <button
            type="button"
            className="onboarding-primary-button"
            onClick={handleNext}
            disabled={saving || submitting}
          >
            {saving ? "Saving..." : "Save & Continue →"}
          </button>
        ) : (
          <button
            type="button"
            className="onboarding-primary-button"
            onClick={handleSubmit}
            disabled={saving || submitting}
          >
            {submitting
              ? "Submitting..."
              : "Submit Application →"}
          </button>
        )}
      </footer>

      <div className="onboarding-footer-note">
        <span>🔒</span>
        Your application information is handled securely by FoodSwift.
      </div>
    </div>
  );
}

export default RestaurantOnboardingWizard;
