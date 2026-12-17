import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import "./CustomerProfile.css";
import API_BASE_URL from "../config/api";



function CustomerProfile() {
  const navigate = useNavigate();

  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null") || {};
    } catch {
      return {};
    }
  });

  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user.name || "");
  const [email, setEmail] = useState(user.email || "");
  const [phone, setPhone] = useState(user.phone || "");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleteMessage, setDeleteMessage] = useState("");

  // Load the latest profile from Django.
  useEffect(() => {
    const loadProfile = async () => {
      const token = localStorage.getItem("accessToken");

      if (!token) {
        navigate("/");
        return;
      }

      try {
        const response = await fetch(`${API_BASE_URL}/account/profile/`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        const data = await response.json();

        if (!response.ok) {
          if (response.status === 401) {
            setError("Your session has expired. Please log in again.");
          } else {
            setError(data.detail || "Unable to load your profile.");
          }
          return;
        }

        setUser(data);
        setName(data.name || "");
        setEmail(data.email || "");
        setPhone(data.phone || "");
        localStorage.setItem("user", JSON.stringify(data));
      } catch (err) {
        console.error("Profile loading error:", err);
        setError("Cannot connect to Django. Check that the backend is running.");
      } finally {
        setLoading(false);
      }
    };

    loadProfile();
  }, [navigate]);

  // Save profile changes to Django/MySQL.
  const handleSave = async (event) => {
    event.preventDefault();
    setError("");

    const token = localStorage.getItem("accessToken");

    if (!token) {
      setError("Please log in again to update your profile.");
      return;
    }

    setSaving(true);

    try {
      const response = await fetch(`${API_BASE_URL}/account/profile/`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        if (response.status === 401) {
          setError("Your session has expired. Please log in again.");
        } else {
          setError(
            data.detail ||
              data.name?.[0] ||
              data.phone?.[0] ||
              "Unable to save your profile."
          );
        }
        return;
      }

      const updatedUser = { ...user, ...data };

      setUser(updatedUser);
      setName(updatedUser.name || "");
      setEmail(updatedUser.email || "");
      setPhone(updatedUser.phone || "");

      localStorage.setItem("user", JSON.stringify(updatedUser));
      window.dispatchEvent(new Event("foodswift-auth-changed"));

      setEditing(false);
    } catch (err) {
      console.error("Profile update error:", err);
      setError("Cannot connect to Django. Check that the backend is running.");
    } finally {
      setSaving(false);
    }
  };
  
  // Change password through the Django API.
  const handleChangePassword = async (event) => {
    event.preventDefault();
    setPasswordMessage("");
    setPasswordError("");

    if (newPassword !== confirmPassword) {
      setPasswordError("New password and confirmation do not match.");
      return;
    }

    if (currentPassword === newPassword) {
      setPasswordError("Your new password must be different from your current password.");
      return;
    }

    const token = localStorage.getItem("accessToken");

    if (!token) {
      setPasswordError("Please log in again to change your password.");
      return;
    }

    setPasswordSaving(true);

    try {
      const response = await fetch(
        `${API_BASE_URL}/account/change-password/`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            current_password: currentPassword,
            new_password: newPassword,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        const messages = Object.values(data).flat();
        setPasswordError(
          messages.join(" ") || "Unable to change your password."
        );
        return;
      }

      setPasswordMessage(
        data.message || "Password changed successfully."
      );

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      console.error("Change password error:", err);
      setPasswordError(
        "Cannot connect to Django. Check that the backend is running."
      );
    } finally {
      setPasswordSaving(false);
    }
  };

  // Delete or deactivate the logged-in user's account.
  const handleDeleteAccount = async (event) => {
    event.preventDefault();

    setDeleteError("");
    setDeleteMessage("");

    const token = localStorage.getItem("accessToken");

    if (!token) {
      setDeleteError("Please log in again.");
      return;
    }

    setDeleteLoading(true);

    try {
      const response = await fetch(
        `${API_BASE_URL}/account/delete-account/`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            password: deletePassword,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        setDeleteError(
          data.message || "Unable to delete your account."
        );
        return;
      }

      setDeleteMessage(data.message);

      localStorage.removeItem("accessToken");
      localStorage.removeItem("refreshToken");
      localStorage.removeItem("user");

      window.dispatchEvent(new Event("foodswift-auth-changed"));

      setTimeout(() => {
        navigate("/");
        window.location.reload();
      }, 1500);

    } catch (err) {
      console.error("Delete account error:", err);
      setDeleteError("Cannot connect to the server.");
    } finally {
      setDeleteLoading(false);
    }
  };

  const cancelEditing = () => {
    setName(user.name || "");
    setEmail(user.email || "");
    setPhone(user.phone || "");
    setError("");
    setEditing(false);
  };

  if (loading) {
    return (
      <main className="customer-profile-page">
        <p>Loading your profile...</p>
      </main>
    );
  }

  return (
    <main className="customer-profile-page">
      <div className="profile-page-heading">
        <button
          type="button"
          className="profile-back-button"
          onClick={() => navigate("/home")}
        >
          ← Back to Home
        </button>

        <h1>My Profile</h1>
        <p>Manage your FoodSwift account and personal details.</p>
      </div>

      <div className="customer-profile-layout">
        <aside className="profile-sidebar">
          <div className="profile-user-card">
            <div className="profile-large-avatar">
              {(user.name || "U").charAt(0).toUpperCase()}
            </div>

            <h2>{user.name || "FoodSwift User"}</h2>
            <p>{user.email || "No email available"}</p>

           
          </div>

          <nav className="profile-page-nav">
            <button className="active" type="button">
              Personal Information
            </button>

            <button type="button" onClick={() => navigate("/my-orders")}>
              My Orders
            </button>

            <button type="button" onClick={() => navigate("/favourites")}>
              Favourites
            </button>

            <button type="button" onClick={() => navigate("/addresses")}>
              Saved Addresses
            </button>
          </nav>
        </aside>

        <section className="profile-details-card">
          <div className="profile-details-heading">
            <div>
              <h2>Personal Information</h2>
              <p>View and manage your account details.</p>
            </div>

            {!editing && (
              <button
                className="profile-edit-button"
                type="button"
                onClick={() => {
                  setError("");
                  setEditing(true);
                }}
              >
                Edit Profile
              </button>
            )}
          </div>

          {error && (
            <div
              role="alert"
              style={{
                marginTop: "18px",
                padding: "12px 14px",
                borderRadius: "9px",
                background: "#fff0f0",
                color: "#bd2929",
                fontSize: "14px",
              }}
            >
              {error}
            </div>
          )}

          {editing ? (
            <form className="profile-edit-form" onSubmit={handleSave}>
              <label htmlFor="profile-name">Full Name</label>
              <input
                id="profile-name"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={100}
              />

              <label htmlFor="profile-email">Email Address</label>
              <input
                id="profile-email"
                type="email"
                value={email}
                readOnly
              />

              <label htmlFor="profile-phone">Phone Number</label>
              <input
                id="profile-phone"
                type="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                maxLength={15}
                placeholder="Enter your phone number"
              />

              <div className="profile-form-actions">
                <button
                  className="profile-cancel-button"
                  type="button"
                  onClick={cancelEditing}
                  disabled={saving}
                >
                  Cancel
                </button>

                <button
                  className="profile-save-button"
                  type="submit"
                  disabled={saving}
                >
                  {saving ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          ) : (
            <div className="profile-info-grid">
              <div className="profile-info-item">
                <span>Full Name</span>
                <strong>{user.name || "Not provided"}</strong>
              </div>

              <div className="profile-info-item">
                <span>Email Address</span>
                <strong>{user.email || "Not provided"}</strong>
              </div>

              <div className="profile-info-item">
                <span>Account Type</span>
                <strong>
                  {(user.role || "customer").replaceAll("_", " ")}
                </strong>
              </div>

              <div className="profile-info-item">
                <span>Phone Number</span>
                <strong>{user.phone || "Not provided"}</strong>
              </div>
            </div>
          )}

          <div className="profile-security-note">
            <strong>Keep your account secure</strong>
            <p>
              Never share your password or account access token with anyone.
            </p>
          </div>
          
            <div className="change-password-section">
            <div className="profile-details-heading">
                <div>
                <h2>Change Password</h2>
                <p>Update your password to keep your account secure.</p>
                </div>
            </div>

            {passwordMessage && (
                <p className="password-success">{passwordMessage}</p>
            )}

            {passwordError && (
                <p className="password-error" role="alert">
                {passwordError}
                </p>
            )}

            <form onSubmit={handleChangePassword} className="profile-edit-form">
                <label htmlFor="current-password">Current Password</label>
                <input
                id="current-password"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                required
                />

                <label htmlFor="new-password">New Password</label>
                <input
                id="new-password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={8}
                autoComplete="new-password"
                required
                />

                <label htmlFor="confirm-password">Confirm New Password</label>
                <input
                id="confirm-password"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={8}
                autoComplete="new-password"
                required
                />

                <div className="profile-form-actions">
                <button
                    className="profile-save-button"
                    type="submit"
                    disabled={passwordSaving}
                >
                    {passwordSaving ? "Updating..." : "Update Password"}
                </button>
                </div>
            </form>
            </div>
                        {/* Delete Account Section */}
            <div className="delete-account-section">
              <div className="profile-details-heading">
                <div>
                  <h2>Delete Account</h2>
                  <p>
                    Close your FoodSwift account. Business and order records
                    will be preserved where required.
                  </p>
                </div>
              </div>

              {deleteError && (
                <p className="delete-account-error" role="alert">
                  {deleteError}
                </p>
              )}

              {deleteMessage && (
                <p className="delete-account-success" role="status">
                  {deleteMessage}
                </p>
              )}

              {!showDeleteConfirmation ? (
                <button
                  type="button"
                  className="delete-account-button"
                  onClick={() => {
                    setDeleteError("");
                    setDeleteMessage("");
                    setDeletePassword("");
                    setShowDeleteConfirmation(true);
                  }}
                >
                  Delete My Account
                </button>
              ) : (
                <form
                  onSubmit={handleDeleteAccount}
                  className="delete-account-form"
                >
                  <div className="delete-account-warning">
                    <strong>Are you sure?</strong>
                    <p>
                      Your account may be permanently deleted or deactivated
                      depending on your FoodSwift records.
                    </p>
                  </div>

                  <label htmlFor="delete-account-password">
                    Enter Your Password
                  </label>

                  <input
                    id="delete-account-password"
                    type="password"
                    value={deletePassword}
                    onChange={(event) =>
                      setDeletePassword(event.target.value)
                    }
                    placeholder="Enter your current password"
                    autoComplete="current-password"
                    required
                  />

                  <div className="profile-form-actions">
                    <button
                      type="button"
                      className="profile-cancel-button"
                      disabled={deleteLoading}
                      onClick={() => {
                        setShowDeleteConfirmation(false);
                        setDeletePassword("");
                        setDeleteError("");
                      }}
                    >
                      Cancel
                    </button>

                    <button
                      type="submit"
                      className="delete-account-button"
                      disabled={deleteLoading}
                    >
                      {deleteLoading
                        ? "Processing..."
                        : "Confirm Delete Account"}
                    </button>
                  </div>
                </form>
              )}
            </div>
        </section>
      </div>
    </main>
  );
}

export default CustomerProfile;