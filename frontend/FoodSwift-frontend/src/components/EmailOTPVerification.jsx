
import { useEffect, useState } from "react";
import API_BASE_URL from "../config/api";

function EmailOTPVerification({
  registrationId,
  email,
  onVerified,
  onBack,
}) {
  const [otp, setOtp] = useState("");
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [countdown, setCountdown] = useState(60);

  useEffect(() => {
    if (countdown <= 0) return;

    const timer = setTimeout(() => {
      setCountdown((previous) => previous - 1);
    }, 1000);

    return () => clearTimeout(timer);
  }, [countdown]);

  const handleVerify = async (e) => {
    e.preventDefault();
    setError("");
    setMessage("");

    if (!/^\d{6}$/.test(otp)) {
      setError("Enter a valid 6-digit OTP.");
      return;
    }

    try {
      setLoading(true);

      const response = await fetch(
        `${API_BASE_URL}/account/otp/email/verify/`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            registration_id: registrationId,
            otp,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        const errorMessage =
          typeof data === "object"
            ? Object.values(data).flat().join(" ")
            : "OTP verification failed.";

        throw new Error(errorMessage);
      }

      onVerified(data);
    } catch (err) {
      setError(err.message || "Unable to verify OTP.");
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setError("");
    setMessage("");

    try {
      setResending(true);

      const response = await fetch(
        `${API_BASE_URL}/account/otp/email/resend/`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            registration_id: registrationId,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        const errorMessage =
          typeof data === "object"
            ? Object.values(data).flat().join(" ")
            : "Unable to resend OTP.";

        throw new Error(errorMessage);
      }

      setCountdown(60);
      setOtp("");
      setMessage(data.message || "A new OTP has been sent.");
    } catch (err) {
      setError(err.message || "Unable to resend OTP.");
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="otp-verification">

      <div className="otp-icon">
        <span>✉</span>
      </div>

      <h2>Verify Your Email</h2>

      <p>
        We've sent a 6-digit verification code to
        <strong> {email}</strong>
      </p>

      <form onSubmit={handleVerify}>
        <div className="auth-input-group">
          <label htmlFor="email-otp">Email Verification Code</label>

          <input
            id="email-otp"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="Enter 6-digit OTP"
            value={otp}
            onChange={(e) =>
              setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
            }
            maxLength={6}
            required
          />
        </div>

        {error && (
          <div className="auth-error" role="alert">
            {error}
          </div>
        )}

        {message && (
          <div className="auth-success" role="status">
            {message}
          </div>
        )}

        <button
          type="submit"
          className="auth-submit-button"
          disabled={loading || otp.length !== 6}
        >
          {loading ? "Verifying..." : "Verify Email"}
        </button>
      </form>

      <div className="otp-resend">
        {countdown > 0 ? (
          <p>
            Resend OTP in <strong>{countdown}s</strong>
          </p>
        ) : (
          <button
            type="button"
            onClick={handleResend}
            disabled={resending}
          >
            {resending ? "Sending..." : "Resend OTP"}
          </button>
        )}
      </div>

      <button
        type="button"
        className="auth-back-button"
        onClick={onBack}
      >
        Back to Registration
      </button>

    </div>
  );
}

export default EmailOTPVerification;
