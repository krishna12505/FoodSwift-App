
import { useState } from "react";

import AuthLayout from "../components/AuthLayout";
import RegistrationForm from "../components/RegistrationForm";
import EmailOTPVerification from "../components/EmailOTPVerification";

function RestaurantRegistration({ onOpenLogin }) {
  const [registration, setRegistration] = useState(null);
  const [success, setSuccess] = useState(false);

  const handleRegistrationStarted = (data) => {
    setRegistration(data);
  };

  const handleVerified = () => {
    setSuccess(true);
  };

  return (
    <AuthLayout
      title={
        success
          ? "Welcome to FoodSwift!"
          : registration
          ? "Verify Your Email"
          : "Become a Restaurant Partner"
      }
      subtitle={
        success
          ? "Your restaurant partner account has been created."
          : registration
          ? "Verify your email to complete your registration."
          : "Join FoodSwift and grow your restaurant business with more customers."
      }
    >
      {success ? (
        <div className="registration-success">
          <div className="registration-success-icon">
            ✓
          </div>

          <h2>Registration Successful!</h2>

          <p>
            Your restaurant partner account has been created.
            You can now sign in to FoodSwift.
          </p>

          <button
            type="button"
            className="auth-submit-button"
            onClick={onOpenLogin}
          >
            Sign In to FoodSwift
          </button>
        </div>
      ) : registration ? (
        <EmailOTPVerification
          registrationId={registration.registrationId}
          email={registration.email}
          onVerified={handleVerified}
          onBack={() => setRegistration(null)}
        />
      ) : (
        <>
          <div className="partner-registration-intro">
            <h2>Let's get your restaurant started</h2>

            <p>
              Create your partner account using your
              personal contact details. You can complete
              your restaurant onboarding after signing in.
            </p>
          </div>

          <RegistrationForm
            role="restaurant_owner"
            endpoint="restaurant-owner"
            onRegistrationStarted={handleRegistrationStarted}
          />

          <div className="auth-login-link">
            Already a FoodSwift partner?
            {" "}
            <button
              type="button"
              onClick={onOpenLogin}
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
