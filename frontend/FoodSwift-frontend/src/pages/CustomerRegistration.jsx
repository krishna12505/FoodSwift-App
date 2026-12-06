
import { useState } from "react";

import AuthLayout from "../components/AuthLayout";
import RegistrationForm from "../components/RegistrationForm";
import EmailOTPVerification from "../components/EmailOTPVerification";

function CustomerRegistration({ onOpenLogin }) {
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
          : "Create Your Account"
      }
      subtitle={
        success
          ? "Your customer account has been created successfully."
          : registration
          ? "One quick step before you start ordering."
          : "Discover great food and get it delivered to your doorstep."
      }
    >
      {success ? (
        <div className="registration-success">
          <div className="registration-success-icon">
            ✓
          </div>

          <h2>Account Created Successfully!</h2>

          <p>
            Your FoodSwift customer account is ready.
            Sign in to explore restaurants and order your
            favourite food.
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
          <RegistrationForm
            role="customer"
            endpoint="customer"
            onRegistrationStarted={handleRegistrationStarted}
          />

          <div className="auth-login-link">
            Already have an account?{" "}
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

export default CustomerRegistration;
