
import { useState } from "react";
import API_BASE_URL from "../config/api";

function RegistrationForm({
  role,
  endpoint,
  onRegistrationStarted,
}) {
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    confirm_password: "",
  });

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] =
    useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleChange = (e) => {
    const { name, value } = e.target;

    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));

    setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    const name = formData.name.trim();
    const email = formData.email.trim().toLowerCase();
    const phone = formData.phone.trim();

    if (!name || !email || !formData.password ||
        !formData.confirm_password) {
      setError("Please fill in all required fields.");
      return;
    }

    if (phone && !/^\d{10}$/.test(phone)) {
      setError("Enter a valid 10-digit phone number.");
      return;
    }

    if (formData.password !== formData.confirm_password) {
      setError("Passwords do not match.");
      return;
    }

    if (formData.password.length < 8) {
      setError("Password must contain at least 8 characters.");
      return;
    }

    try {
      setLoading(true);

      const response = await fetch(
        `${API_BASE_URL}/account/register/${endpoint}/`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name,
            email,
            phone,
            password: formData.password,
            confirm_password: formData.confirm_password,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        const errorMessage =
          typeof data === "object"
            ? Object.values(data)
                .flat()
                .join(" ")
            : "Registration failed. Please try again.";

        throw new Error(errorMessage);
      }

      onRegistrationStarted({
        registrationId: data.registration_id,
        email: data.email || email,
        role,
      });
    } catch (err) {
      setError(
        err.message || "Unable to register. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="registration-form" onSubmit={handleSubmit}>

      <div className="auth-input-group">
        <label htmlFor="register-name">Full Name</label>
        <input
          id="register-name"
          type="text"
          name="name"
          placeholder="Enter your full name"
          value={formData.name}
          onChange={handleChange}
          autoComplete="name"
          required
        />
      </div>

      <div className="auth-input-group">
        <label htmlFor="register-email">Email Address</label>
        <input
          id="register-email"
          type="email"
          name="email"
          placeholder="Enter your email address"
          value={formData.email}
          onChange={handleChange}
          autoComplete="email"
          required
        />
      </div>

      <div className="auth-input-group">
        <label htmlFor="register-phone">
          Phone Number <span>(Optional)</span>
        </label>
        <input
          id="register-phone"
          type="tel"
          name="phone"
          placeholder="Enter your 10-digit phone number"
          value={formData.phone}
          onChange={handleChange}
          maxLength={10}
          autoComplete="tel"
        />
      </div>

      <div className="auth-input-group">
        <label htmlFor="register-password">Password</label>

        <div className="auth-password-wrapper">
          <input
            id="register-password"
            type={showPassword ? "text" : "password"}
            name="password"
            placeholder="Create a password"
            value={formData.password}
            onChange={handleChange}
            autoComplete="new-password"
            required
          />

          <button
            type="button"
            className="auth-password-toggle"
            onClick={() => setShowPassword(!showPassword)}
          >
            {showPassword ? "Hide" : "Show"}
          </button>
        </div>
      </div>

      <div className="auth-input-group">
        <label htmlFor="register-confirm-password">
          Confirm Password
        </label>

        <div className="auth-password-wrapper">
          <input
            id="register-confirm-password"
            type={showConfirmPassword ? "text" : "password"}
            name="confirm_password"
            placeholder="Confirm your password"
            value={formData.confirm_password}
            onChange={handleChange}
            autoComplete="new-password"
            required
          />

          <button
            type="button"
            className="auth-password-toggle"
            onClick={() =>
              setShowConfirmPassword(!showConfirmPassword)
            }
          >
            {showConfirmPassword ? "Hide" : "Show"}
          </button>
        </div>
      </div>

      {error && (
        <div className="auth-error" role="alert">
          {error}
        </div>
      )}

      <button
        type="submit"
        className="auth-submit-button"
        disabled={loading}
      >
        {loading ? "Sending OTP..." : "Create Account"}
      </button>

    </form>
  );
}

export default RegistrationForm;
