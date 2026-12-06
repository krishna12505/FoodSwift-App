
import "./AuthLayout.css";

function AuthLayout({ title, subtitle, children }) {
  return (
    <div className="auth-page">
      <div className="auth-container">

        {/* Left Branding Panel */}
        <div className="auth-left">
          <div className="auth-logo">
            <img
              src="/foodswifticon.png"
              alt="FoodSwift Logo"
            />
          </div>

          <h2>FoodSwift</h2>

          <p>
            Delicious food, delivered with care.
            Join FoodSwift and experience something
            better every day.
          </p>
        </div>

        {/* Right Content Panel */}
        <div className="auth-right">
          <div className="auth-heading">
            <h1>{title}</h1>
            <p>{subtitle}</p>
          </div>

          <div className="auth-content">
            {children}
          </div>
        </div>

      </div>
    </div>
  );
}

export default AuthLayout;
