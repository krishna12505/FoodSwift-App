
import { useState } from "react";

import AuthLayout from "../components/AuthLayout";
import RegistrationForm from "../components/RegistrationForm";

import EmailOTPVerification from "../components/EmailOTPVerification";

function DeliveryRegistration({ onOpenLogin }) {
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
          ? "Registration Completed!"
          : registration
          ? "Verify Your Email"
          : "Become a Delivery Partner"
      }
      subtitle={
        success
          ? "Your application has been submitted successfully."
          : registration
          ? "Verify your email to complete your application."
          : "Join FoodSwift, deliver happiness and earn with every order."
      }
    >
      {success ? (
        <div className="registration-success">
          <div className="registration-success-icon">
            ✓
          </div>

          <h2>Application Submitted!</h2>

          <p>
            Your delivery partner account has been created.
            Your account is currently pending admin approval.
            You will be able to access delivery services after
            your application is approved.
          </p>

          <button
            type="button"
            className="auth-submit-button"
            onClick={onOpenLogin}
          >
            Continue to Sign In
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
            <h2>Start your delivery journey</h2>

            <p>
              Create your account using your contact details.
              After email verification, your application will
              be submitted for admin review.
            </p>
          </div>

          <RegistrationForm
            role="delivery_partner"
            endpoint="delivery-partner"
            onRegistrationStarted={handleRegistrationStarted}
          />

          <div className="delivery-approval-notice">
            <strong>Approval required</strong>
            <p>
              Delivery partner accounts require admin approval
              before delivery services become available.
            </p>
          </div>

          <div className="auth-login-link">
            Already registered?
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

export default DeliveryRegistration;
