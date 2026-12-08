
import { useState } from "react";

import AuthLayout from "../components/AuthLayout";
import RegistrationForm from "../components/RegistrationForm";
import EmailOTPVerification from "../components/EmailOTPVerification";
import RestaurantOnboardingWizard from "../components/RestaurantOnboardingWizard";

const ONBOARDING_TOKEN_KEY = "foodswift_restaurant_onboarding_token";
const APPLICATION_SUBMITTED_KEY = "foodswift_restaurant_application_submitted";

function RestaurantRegistration({ onOpenLogin }) {
  const [registration, setRegistration] = useState(null);

  const [onboardingToken, setOnboardingToken] = useState(
    () => localStorage.getItem(ONBOARDING_TOKEN_KEY) || ""
  );

  const [applicationSubmitted, setApplicationSubmitted] = useState(
    () => localStorage.getItem(APPLICATION_SUBMITTED_KEY) === "true"
  );

  const [onboardingError, setOnboardingError] = useState("");

  const handleRegistrationStarted = (data) => {
    setRegistration(data);
    setOnboardingError("");
  };

  // Called after successful email OTP verification.
  // This deliberately does not log the owner in.
  const handleVerified = (data) => {
    const token = data?.onboarding?.token;

    if (!token) {
      setOnboardingError(
        "Email verification succeeded, but the onboarding access token was not received. Please contact FoodSwift support."
      );
      return;
    }

    localStorage.setItem(ONBOARDING_TOKEN_KEY, token);
    localStorage.removeItem(APPLICATION_SUBMITTED_KEY);

    setOnboardingToken(token);
    setApplicationSubmitted(false);
    setRegistration(null);
    setOnboardingError("");
  };

  // Called after the owner submits the completed application.
  const handleApplicationSubmitted = () => {
    localStorage.removeItem(ONBOARDING_TOKEN_KEY);
    localStorage.setItem(APPLICATION_SUBMITTED_KEY, "true");

    setOnboardingToken("");
    setApplicationSubmitted(true);
    setRegistration(null);
  };

  const handleOpenLogin = () => {
    if (onOpenLogin) {
      onOpenLogin();
    }
  };

  const getTitle = () => {
    if (applicationSubmitted) {
      return "Application Submitted";
    }

    if (onboardingToken) {
      return "Complete Restaurant Onboarding";
    }

    if (registration) {
      return "Verify Your Email";
    }

    return "Become a Restaurant Partner";
  };

  const getSubtitle = () => {
    if (applicationSubmitted) {
      return "Your restaurant application is awaiting Super Admin review.";
    }

    if (onboardingToken) {
      return "Complete your restaurant details before submitting your application.";
    }

    if (registration) {
      return "Verify your email to continue with restaurant registration.";
    }

    return "Join FoodSwift and grow your restaurant business.";
  };

  return (
    <AuthLayout title={getTitle()} subtitle={getSubtitle()}>
      {applicationSubmitted ? (
        <div className="registration-success">
          <div className="registration-success-icon">✓</div>

          <h2>Application Submitted Successfully!</h2>

          <p>
            Thank you for choosing FoodSwift. Your restaurant
            application has been submitted to our Super Admin team
            for verification.
          </p>

          <p>
            You will receive an email notification when your
            application is approved, rejected, or requires
            additional information.
          </p>

          <p>
            You can sign in to your restaurant partner account
            only after your application is approved.
          </p>

          <button
            type="button"
            className="auth-submit-button"
            onClick={handleOpenLogin}
          >
            Go to Sign In
          </button>
        </div>
      ) : onboardingToken ? (
        <RestaurantOnboardingWizard
          token={onboardingToken}
          onSubmitted={handleApplicationSubmitted}
        />
      ) : registration ? (
        <>
          {onboardingError && (
            <div className="onboarding-alert onboarding-alert-error">
              {onboardingError}
            </div>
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
      ) : (
        <>
          <div className="partner-registration-intro">
            <h2>Let's get your restaurant started</h2>

            <p>
              Create your restaurant partner account using your
              personal contact details. After email verification,
              you can complete your restaurant application before
              signing in.
            </p>
          </div>

          <RegistrationForm
            role="restaurant_owner"
            endpoint="restaurant-owner"
            onRegistrationStarted={handleRegistrationStarted}
          />

          <div className="auth-login-link">
            Already a FoodSwift partner?{" "}
            <button
              type="button"
              onClick={handleOpenLogin}
            >
              Sign In
            </button>
          </div>
        </>
      )}
    </AuthLayout>
  );
}

export default RestaurantRegistration;
