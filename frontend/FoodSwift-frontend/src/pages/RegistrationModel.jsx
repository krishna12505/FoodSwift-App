
import { useState } from "react";

import "./LoginModel.css";
import "../components/AuthLayout.css";

import RegistrationForm from "../components/RegistrationForm";
import EmailOTPVerification from "../components/EmailOTPVerification";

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

  const handleRegistrationStarted = (data) => {
    setRegistration(data);
  };

  const handleVerified = () => {
    setSuccess(true);
  };

  const currentRole = selectedRole
    ? registrationRoles[selectedRole]
    : null;

  return (
    <div
      className="modal-overlay"
      onClick={closeRegister}
    >
      <div
        className="login-modal registration-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="close-button"
          onClick={closeRegister}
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

          {success ? (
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
              <EmailOTPVerification
                registrationId={registration.registrationId}
                email={registration.email}
                onVerified={handleVerified}
                onBack={() => setRegistration(null)}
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
                  onClick={() => setSelectedRole(null)}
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
