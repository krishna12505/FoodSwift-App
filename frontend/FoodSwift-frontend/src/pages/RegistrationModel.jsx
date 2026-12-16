
import { useState } from "react";

import "./LoginModel.css";
import "../components/AuthLayout.css";

import RegistrationForm from "../components/RegistrationForm";
import EmailOTPVerification from "../components/EmailOTPVerification";
import RestaurantOnboardingWizard from "../components/RestaurantOnboardingWizard";

const ONBOARDING_TOKEN_KEY =
  "foodswift_restaurant_onboarding_token";

const APPLICATION_SUBMITTED_KEY =
  "foodswift_restaurant_application_submitted";

const registrationRoles = {
  customer: {
    title: "Create Customer Account",
    subtitle: "Discover restaurants and order your favourite food.",
    endpoint: "customer",
  },
  restaurant: {
    title: "Restaurant Partner Registration",
    subtitle: "Join FoodSwift and grow your restaurant business.",
    endpoint: "restaurant-owner",
  },
  delivery: {
    title: "Delivery Partner Registration",
    subtitle: "Earn by delivering food with FoodSwift.",
    endpoint: "delivery-partner",
  },
};

function RegistrationModel({ closeRegister, openLogin }) {
  const [selectedRole, setSelectedRole] = useState(null);
  const [registration, setRegistration] = useState(null);
  const [success, setSuccess] = useState(false);

  // Restore an unfinished restaurant onboarding session.
  const [onboardingToken, setOnboardingToken] = useState(
    () => localStorage.getItem(ONBOARDING_TOKEN_KEY) || ""
  );

  // Restore the previous submission confirmation.
  const [applicationSubmitted, setApplicationSubmitted] =
    useState(
      () =>
        localStorage.getItem(APPLICATION_SUBMITTED_KEY) === "true"
    );

  const [onboardingError, setOnboardingError] = useState("");

  // Start registration after the initial registration form succeeds.
  const handleRegistrationStarted = (data) => {
    setRegistration(data);
    setOnboardingError("");
    setSuccess(false);
  };

  // Called after successful email OTP verification.
  const handleVerified = (data) => {
    if (selectedRole === "restaurant") {
      const token = data?.onboarding?.token;

      if (!token) {
        setOnboardingError(
          "Email verification succeeded, but the restaurant onboarding token was not received. Please contact support."
        );
        return;
      }

      // Store the new restaurant owner's onboarding token.
      localStorage.setItem(ONBOARDING_TOKEN_KEY, token);

      // Remove the previous application confirmation.
      localStorage.removeItem(APPLICATION_SUBMITTED_KEY);

      setOnboardingToken(token);
      setApplicationSubmitted(false);
      setRegistration(null);
      setOnboardingError("");

      // Restaurant owners must not automatically log in.
      return;
    }

    // Preserve existing customer and delivery registration flows.
    setSuccess(true);
  };

  // Called after successful restaurant application submission.
  const handleApplicationSubmitted = () => {
    // Remove the completed onboarding session.
    localStorage.removeItem(ONBOARDING_TOKEN_KEY);

    // Preserve the submission confirmation across modal reopening.
    localStorage.setItem(APPLICATION_SUBMITTED_KEY, "true");

    setOnboardingToken("");
    setApplicationSubmitted(true);
    setRegistration(null);
    setSelectedRole(null);
    setOnboardingError("");
  };

  // Start a completely new registration after a previous submission.
  const handleStartNewRegistration = () => {
    // Clear only the frontend submission confirmation.
    // The previous application remains safely in the database.
    localStorage.removeItem(APPLICATION_SUBMITTED_KEY);

    setApplicationSubmitted(false);
    setSelectedRole(null);
    setRegistration(null);
    setSuccess(false);
    setOnboardingError("");
  };

  // Close the registration modal without deleting unfinished sessions.
  const handleClose = () => {
    closeRegister();
  };

  const currentRole = selectedRole
    ? registrationRoles[selectedRole]
    : null;

  // Show the wizard when an unfinished onboarding token exists.
  if (onboardingToken) {
    return (
      <div className="modal-overlay">
        <div
          className="login-modal registration-modal onboarding-modal"
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            className="close-button"
            onClick={handleClose}
            aria-label="Close restaurant onboarding"
          >
            ×
          </button>

          <RestaurantOnboardingWizard
            key={onboardingToken}
            token={onboardingToken}
            onSubmitted={handleApplicationSubmitted}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className="modal-overlay"
      onClick={handleClose}
    >
      <div
        className="login-modal registration-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="close-button"
          onClick={handleClose}
          aria-label="Close registration"
        >
          ×
        </button>

        {/* LEFT BRANDING PANEL */}
        <div className="login-left">
          <div className="login-logo">
            <img
              src="/foodswifticon.png"
              alt="FoodSwift"
            />
          </div>

          <h2>FoodSwift</h2>

          <p>
            Join FoodSwift and be part of a better food
            delivery experience.
          </p>
        </div>

        {/* RIGHT REGISTRATION PANEL */}
        <div className="login-right">

          {/* RESTAURANT APPLICATION SUBMITTED */}
          {applicationSubmitted ? (
            <>
              <h1>Application Submitted!</h1>

              <p className="modal-subtitle">
                Your restaurant application has been submitted
                successfully.
              </p>

              <p className="registration-success">
                Your application is now pending Super Admin
                review. You will receive an email notification
                when a decision is made. You can sign in after
                your restaurant is approved.
              </p>

              <button
                type="button"
                className="login-submit"
                onClick={handleClose}
              >
                Close
              </button>

              <p className="register-text">
                Registering another restaurant?{" "}
                <button
                  type="button"
                  onClick={handleStartNewRegistration}
                >
                  Register Another Restaurant
                </button>
              </p>
            </>
          ) : success ? (
            <>
              <h1>Registration Successful!</h1>

              <p className="modal-subtitle">
                Your email has been verified successfully.
              </p>

              {selectedRole === "delivery" ? (
                <p className="registration-success">
                  Your delivery partner application is
                  submitted and pending admin approval.
                </p>
              ) : (
                <p className="registration-success">
                  Your FoodSwift account has been created.
                  You can now sign in.
                </p>
              )}

              <button
                type="button"
                className="login-submit"
                onClick={openLogin}
              >
                Continue to Sign In
              </button>
            </>
          ) : registration ? (
            <>
              {onboardingError && (
                <p className="registration-error" role="alert">
                  {onboardingError}
                </p>
              )}

              <EmailOTPVerification
                registrationId={registration.registrationId}
                email={registration.email}
                onVerified={handleVerified}
                onBack={() => {
                  setRegistration(null);
                  setOnboardingError("");
                }}
              />
            </>
          ) : selectedRole ? (
            <>
              <h1>{currentRole.title}</h1>

              <p className="modal-subtitle">
                {currentRole.subtitle}
              </p>

              <RegistrationForm
                key={selectedRole}
                role={
                  selectedRole === "customer"
                    ? "customer"
                    : selectedRole === "restaurant"
                    ? "restaurant_owner"
                    : "delivery_partner"
                }
                endpoint={currentRole.endpoint}
                onRegistrationStarted={handleRegistrationStarted}
              />

              <p className="register-text">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRole(null);
                    setRegistration(null);
                    setOnboardingError("");
                  }}
                >
                  Back to account types
                </button>
              </p>
            </>
          ) : (
            <>
              <h1>Create Your Account</h1>

              <p className="modal-subtitle">
                Select how you want to join FoodSwift.
              </p>

              <div className="registration-role-list">
                <button
                  type="button"
                  className="registration-role-option"
                  onClick={() => setSelectedRole("customer")}
                >
                  <span>Customer</span>
                  <small>
                    Order food from your favourite restaurants
                  </small>
                </button>

                <button
                  type="button"
                  className="registration-role-option"
                  onClick={() => setSelectedRole("restaurant")}
                >
                  <span>Restaurant Partner</span>
                  <small>
                    Register your restaurant with FoodSwift
                  </small>
                </button>

                <button
                  type="button"
                  className="registration-role-option"
                  onClick={() => setSelectedRole("delivery")}
                >
                  <span>Delivery Partner</span>
                  <small>
                    Join our delivery partner network
                  </small>
                </button>
              </div>

              <p className="register-text">
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={openLogin}
                >
                  Sign In
                </button>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default RegistrationModel;
