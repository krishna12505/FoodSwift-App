
import { useCallback, useEffect, useState } from "react";
import "./AdminCoupons.css";
import API_BASE_URL from "../config/api";

const API_URL = `${API_BASE_URL}/orders/admin/coupons/`;

const getEmptyForm = () => ({
  code: "",
  description: "",
  discount_type: "percentage",
  discount_value: "",
  minimum_order_amount: "0",
  maximum_discount: "",
  start_date: new Date(
    Date.now() - new Date().getTimezoneOffset() * 60000
  )
    .toISOString()
    .slice(0, 16),
  expiry_date: "",
  usage_limit: "",
  per_customer_limit: "1",
  is_active: true,
});

const toLocalDateTime = (dateValue) => {
  if (!dateValue) return "";

  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return "";

  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};

const formatDate = (dateValue) => {
  if (!dateValue) return "—";

  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const getErrorMessage = (data) => {
  if (!data) return "Something went wrong. Please try again.";

  if (typeof data === "string") return data;

  if (Array.isArray(data)) return data.join(", ");

  if (typeof data === "object") {
    return Object.entries(data)
      .map(([field, messages]) => {
        const message = Array.isArray(messages)
          ? messages.join(", ")
          : String(messages);

        return `${field.replaceAll("_", " ")}: ${message}`;
      })
      .join(" | ");
  }

  return "Something went wrong. Please try again.";
};

function AdminCoupons({
  getAuthHeaders,
  isSuperAdmin = false,
  staffPermissions = {},
}) {
  const [coupons, setCoupons] = useState([]);
  const [form, setForm] = useState(getEmptyForm);
  const [editingId, setEditingId] = useState(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionId, setActionId] = useState(null);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // =========================================
  // COUPON PERMISSIONS
  // =========================================

  const permissions = Array.isArray(staffPermissions?.coupons)
    ? staffPermissions.coupons
    : [];

  const hasPermission = (action) => {
    return (
      isSuperAdmin ||
      permissions.includes("manage") ||
      permissions.includes(action)
    );
  };

  const canViewCoupons = hasPermission("view");
  const canCreateCoupon = hasPermission("create");
  const canEditCoupon = hasPermission("edit");
  const canDeleteCoupon = hasPermission("delete");

  const canOpenCoupons =
    canViewCoupons ||
    canCreateCoupon ||
    canEditCoupon ||
    canDeleteCoupon;

  const canShowActions = canEditCoupon || canDeleteCoupon;

  // =========================================
  // AUTHENTICATION
  // =========================================

  const authHeaders = useCallback(() => {
    return getAuthHeaders ? getAuthHeaders() : {};
  }, [getAuthHeaders]);

  // =========================================
  // LOAD COUPONS
  // =========================================

  const loadCoupons = useCallback(async () => {
    if (!canViewCoupons) {
      setCoupons([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await fetch(API_URL, {
        method: "GET",
        headers: {
          ...authHeaders(),
        },
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(getErrorMessage(data));
      }

      setCoupons(Array.isArray(data) ? data : data?.results || []);
    } catch (err) {
      setError(err.message || "Unable to load coupons.");
    } finally {
      setLoading(false);
    }
  }, [authHeaders, canViewCoupons]);

  useEffect(() => {
    loadCoupons();
  }, [loadCoupons]);

  // =========================================
  // FORM HANDLING
  // =========================================

  const updateField = (event) => {
    const { name, value, type, checked } = event.target;

    setForm((previous) => ({
      ...previous,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  const resetForm = () => {
    setForm(getEmptyForm());
    setEditingId(null);
  };

  // =========================================
  // EDIT COUPON
  // =========================================

  const handleEdit = (coupon) => {
    if (!canEditCoupon) return;

    setEditingId(coupon.id);

    setForm({
      code: coupon.code || "",
      description: coupon.description || "",
      discount_type: coupon.discount_type || "percentage",
      discount_value: coupon.discount_value ?? "",
      minimum_order_amount: coupon.minimum_order_amount ?? "0",
      maximum_discount: coupon.maximum_discount ?? "",
      start_date: toLocalDateTime(coupon.start_date),
      expiry_date: toLocalDateTime(coupon.expiry_date),
      usage_limit: coupon.usage_limit ?? "",
      per_customer_limit: coupon.per_customer_limit ?? "1",
      is_active: Boolean(coupon.is_active),
    });

    setError("");
    setSuccess("");

    document
      .getElementById("admin-coupon-form")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // =========================================
  // CREATE / UPDATE COUPON
  // =========================================

  const handleSubmit = async (event) => {
    event.preventDefault();

    const isEditing = Boolean(editingId);

    if (isEditing && !canEditCoupon) {
      setError("You do not have permission to edit coupons.");
      return;
    }

    if (!isEditing && !canCreateCoupon) {
      setError("You do not have permission to create coupons.");
      return;
    }

    setError("");
    setSuccess("");

    if (!form.code.trim()) {
      setError("Please enter a coupon code.");
      return;
    }

    if (!form.discount_value || Number(form.discount_value) <= 0) {
      setError("Discount value must be greater than zero.");
      return;
    }

    if (!form.start_date || !form.expiry_date) {
      setError("Please select both start and expiry dates.");
      return;
    }

    if (new Date(form.expiry_date) <= new Date(form.start_date)) {
      setError("Expiry date must be later than the start date.");
      return;
    }

    if (
      form.discount_type === "percentage" &&
      Number(form.discount_value) > 100
    ) {
      setError("Percentage discount cannot be greater than 100.");
      return;
    }

    if (
      Number(form.minimum_order_amount || 0) < 0 ||
      Number(form.per_customer_limit || 1) < 1 ||
      (form.usage_limit !== "" && Number(form.usage_limit) < 1) ||
      (form.maximum_discount !== "" &&
        Number(form.maximum_discount) < 0)
    ) {
      setError("Please enter valid coupon limits and amounts.");
      return;
    }

    const payload = {
      code: form.code.trim().toUpperCase(),
      description: form.description.trim(),
      discount_type: form.discount_type,
      discount_value: Number(form.discount_value),
      minimum_order_amount: Number(form.minimum_order_amount || 0),
      maximum_discount:
        form.maximum_discount === ""
          ? null
          : Number(form.maximum_discount),
      start_date: new Date(form.start_date).toISOString(),
      expiry_date: new Date(form.expiry_date).toISOString(),
      usage_limit:
        form.usage_limit === "" ? null : Number(form.usage_limit),
      per_customer_limit: Number(form.per_customer_limit || 1),
      is_active: form.is_active,
    };

    setSaving(true);

    try {
      const response = await fetch(
        editingId ? `${API_URL}${editingId}/` : API_URL,
        {
          method: editingId ? "PATCH" : "POST",
          headers: {
            "Content-Type": "application/json",
            ...authHeaders(),
          },
          body: JSON.stringify(payload),
        }
      );

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(getErrorMessage(data));
      }

      setSuccess(
        editingId
          ? "Coupon updated successfully."
          : "Coupon created successfully."
      );

      resetForm();

      if (canViewCoupons) {
        await loadCoupons();
      }
    } catch (err) {
      setError(err.message || "Unable to save coupon.");
    } finally {
      setSaving(false);
    }
  };

  // =========================================
  // ACTIVATE / DEACTIVATE COUPON
  // =========================================

  const handleToggleStatus = async (coupon) => {
    if (!canEditCoupon) return;

    setError("");
    setSuccess("");
    setActionId(coupon.id);

    try {
      const response = await fetch(`${API_URL}${coupon.id}/`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(),
        },
        body: JSON.stringify({
          is_active: !coupon.is_active,
        }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(getErrorMessage(data));
      }

      setSuccess(
        `Coupon ${
          coupon.is_active ? "deactivated" : "activated"
        } successfully.`
      );

      await loadCoupons();
    } catch (err) {
      setError(err.message || "Unable to update coupon status.");
    } finally {
      setActionId(null);
    }
  };

  // =========================================
  // DELETE COUPON
  // =========================================

  const handleDelete = async (coupon) => {
    if (!canDeleteCoupon) return;

    const confirmed = window.confirm(
      `Are you sure you want to delete coupon "${coupon.code}"?`
    );

    if (!confirmed) return;

    setError("");
    setSuccess("");
    setActionId(coupon.id);

    try {
      const response = await fetch(`${API_URL}${coupon.id}/`, {
        method: "DELETE",
        headers: {
          ...authHeaders(),
        },
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(getErrorMessage(data));
      }

      setSuccess(`Coupon ${coupon.code} deleted successfully.`);

      if (editingId === coupon.id) {
        resetForm();
      }

      await loadCoupons();
    } catch (err) {
      setError(err.message || "Unable to delete coupon.");
    } finally {
      setActionId(null);
    }
  };

  // =========================================
  // FILTERS AND STATISTICS
  // =========================================

  const filteredCoupons = coupons.filter((coupon) => {
    const matchesSearch =
      coupon.code?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      coupon.description?.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesStatus =
      statusFilter === "all" ||
      (statusFilter === "active" && coupon.is_active) ||
      (statusFilter === "inactive" && !coupon.is_active);

    return matchesSearch && matchesStatus;
  });

  const activeCount = coupons.filter((coupon) => coupon.is_active).length;
  const inactiveCount = coupons.length - activeCount;

  const totalUsage = coupons.reduce(
    (total, coupon) => total + Number(coupon.usage_count || 0),
    0
  );

  // =========================================
  // ACCESS CONTROL
  // =========================================

  if (!canOpenCoupons) {
    return (
      <div className="admin-coupons-page">
        <div className="coupon-alert coupon-alert-error" role="alert">
          You are not authorized to access Coupon Management.
          Please contact your Super Admin.
        </div>
      </div>
    );
  }

  return (
    <div className="admin-coupons-page">
      {/* PAGE HEADER */}

      <div className="admin-coupons-heading">
        <div>
          <span className="admin-coupons-eyebrow">
            PROMOTIONS MANAGEMENT
          </span>

          <h2>Coupon Management</h2>

          <p>
            Create and manage discount offers for FoodSwift customers.
          </p>
        </div>

        {canViewCoupons && (
          <button
            type="button"
            className="coupon-refresh-button"
            onClick={loadCoupons}
            disabled={loading}
          >
            ↻ Refresh
          </button>
        )}
      </div>

      {/* ALERTS */}

      {error && (
        <div className="coupon-alert coupon-alert-error" role="alert">
          {error}
        </div>
      )}

      {success && (
        <div className="coupon-alert coupon-alert-success" role="status">
          {success}
        </div>
      )}

      {/* STATISTICS */}

      {canViewCoupons && (
        <div className="coupon-stat-grid">
          <div className="coupon-stat-card">
            <span>Total Coupons</span>
            <strong>{coupons.length}</strong>
            <small>All created offers</small>
          </div>

          <div className="coupon-stat-card">
            <span>Active Coupons</span>
            <strong>{activeCount}</strong>
            <small>Currently enabled</small>
          </div>

          <div className="coupon-stat-card">
            <span>Inactive Coupons</span>
            <strong>{inactiveCount}</strong>
            <small>Currently disabled</small>
          </div>

          <div className="coupon-stat-card">
            <span>Total Redemptions</span>
            <strong>{totalUsage}</strong>
            <small>Recorded coupon usage</small>
          </div>
        </div>
      )}

      {/* CREATE / EDIT FORM */}

      {(canCreateCoupon || (editingId && canEditCoupon)) && (
        <section
          className="coupon-panel coupon-form-panel"
          id="admin-coupon-form"
        >
          <div className="coupon-panel-heading">
            <div>
              <h3>{editingId ? "Edit Coupon" : "Create New Coupon"}</h3>

              <p>
                {editingId
                  ? "Update the selected coupon details."
                  : "Configure a new discount offer for your customers."}
              </p>
            </div>

            {editingId && (
              <button
                type="button"
                className="coupon-cancel-button"
                onClick={resetForm}
                disabled={saving}
              >
                Cancel Editing
              </button>
            )}
          </div>

          <form onSubmit={handleSubmit}>
            <div className="coupon-form-grid">
              <label className="coupon-field">
                <span>Coupon Code *</span>

                <input
                  type="text"
                  name="code"
                  value={form.code}
                  onChange={updateField}
                  placeholder="e.g. WELCOME10"
                  maxLength={30}
                  required
                />
              </label>

              <label className="coupon-field">
                <span>Description</span>

                <input
                  type="text"
                  name="description"
                  value={form.description}
                  onChange={updateField}
                  placeholder="Welcome offer for new customers"
                />
              </label>

              <label className="coupon-field">
                <span>Discount Type *</span>

                <select
                  name="discount_type"
                  value={form.discount_type}
                  onChange={updateField}
                  required
                >
                  <option value="percentage">Percentage (%)</option>
                  <option value="fixed">Fixed Amount (₹)</option>
                </select>
              </label>

              <label className="coupon-field">
                <span>
                  Discount Value *{" "}
                  {form.discount_type === "percentage" ? "(%)" : "(₹)"}
                </span>

                <input
                  type="number"
                  name="discount_value"
                  value={form.discount_value}
                  onChange={updateField}
                  placeholder="Enter discount"
                  min="0.01"
                  step="0.01"
                  required
                />
              </label>

              <label className="coupon-field">
                <span>Minimum Order Amount (₹)</span>

                <input
                  type="number"
                  name="minimum_order_amount"
                  value={form.minimum_order_amount}
                  onChange={updateField}
                  min="0"
                  step="0.01"
                />
              </label>

              <label className="coupon-field">
                <span>Maximum Discount (₹)</span>

                <input
                  type="number"
                  name="maximum_discount"
                  value={form.maximum_discount}
                  onChange={updateField}
                  placeholder="Leave blank for no limit"
                  min="0"
                  step="0.01"
                />
              </label>

              <label className="coupon-field">
                <span>Start Date & Time *</span>

                <input
                  type="datetime-local"
                  name="start_date"
                  value={form.start_date}
                  onChange={updateField}
                  required
                />
              </label>

              <label className="coupon-field">
                <span>Expiry Date & Time *</span>

                <input
                  type="datetime-local"
                  name="expiry_date"
                  value={form.expiry_date}
                  onChange={updateField}
                  required
                />
              </label>

              <label className="coupon-field">
                <span>Total Usage Limit</span>

                <input
                  type="number"
                  name="usage_limit"
                  value={form.usage_limit}
                  onChange={updateField}
                  placeholder="Leave blank for unlimited"
                  min="1"
                  step="1"
                />
              </label>

              <label className="coupon-field">
                <span>Per Customer Limit *</span>

                <input
                  type="number"
                  name="per_customer_limit"
                  value={form.per_customer_limit}
                  onChange={updateField}
                  min="1"
                  step="1"
                  required
                />
              </label>
            </div>

            <label className="coupon-active-toggle">
              <input
                type="checkbox"
                name="is_active"
                checked={form.is_active}
                onChange={updateField}
              />

              <span>
                <strong>Activate coupon</strong>

                <small>
                  Allow customers to use this coupon when eligible.
                </small>
              </span>
            </label>

            <div className="coupon-form-actions">
              <button
                type="button"
                className="coupon-cancel-button"
                onClick={resetForm}
                disabled={saving}
              >
                Clear
              </button>

              <button
                type="submit"
                className="coupon-save-button"
                disabled={
                  saving ||
                  (editingId ? !canEditCoupon : !canCreateCoupon)
                }
              >
                {saving
                  ? "Saving..."
                  : editingId
                  ? "Update Coupon"
                  : "Create Coupon"}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* COUPON LIST */}

      {canViewCoupons && (
        <section className="coupon-panel coupon-list-panel">
          <div className="coupon-panel-heading coupon-list-heading">
            <div>
              <h3>All Coupons</h3>

              <p>
                View, edit and manage your discount campaigns.
              </p>
            </div>

            <div className="coupon-filters">
              <input
                type="search"
                placeholder="Search coupon..."
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
              />

              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
              >
                <option value="all">All Status</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="coupon-empty-state">
              Loading coupons...
            </div>
          ) : filteredCoupons.length === 0 ? (
            <div className="coupon-empty-state">
              <strong>No coupons found</strong>

              <p>
                {coupons.length === 0
                  ? "No coupons have been created yet."
                  : "Try changing your search or status filter."}
              </p>
            </div>
          ) : (
            <div className="coupon-table-wrapper">
              <table className="coupon-table">
                <thead>
                  <tr>
                    <th>Coupon</th>
                    <th>Discount</th>
                    <th>Minimum Order</th>
                    <th>Usage</th>
                    <th>Validity</th>
                    <th>Status</th>
                    {canShowActions && <th>Actions</th>}
                  </tr>
                </thead>

                <tbody>
                  {filteredCoupons.map((coupon) => (
                    <tr key={coupon.id}>
                      <td>
                        <strong className="coupon-code">
                          {coupon.code}
                        </strong>

                        <small className="coupon-description">
                          {coupon.description || "No description"}
                        </small>
                      </td>

                      <td>
                        <strong>
                          {coupon.discount_type === "percentage"
                            ? `${Number(coupon.discount_value)}%`
                            : `₹${Number(coupon.discount_value).toFixed(2)}`}
                        </strong>

                        {coupon.maximum_discount !== null &&
                          coupon.maximum_discount !== undefined && (
                            <small className="coupon-description">
                              Max ₹
                              {Number(coupon.maximum_discount).toFixed(2)}
                            </small>
                          )}
                      </td>

                      <td>
                        ₹
                        {Number(
                          coupon.minimum_order_amount || 0
                        ).toFixed(2)}
                      </td>

                      <td>
                        <strong>{coupon.usage_count || 0}</strong>

                        <small className="coupon-description">
                          {coupon.usage_limit ?? "Unlimited"} limit
                        </small>
                      </td>

                      <td>
                        <small className="coupon-date-label">
                          Starts
                        </small>

                        <span>{formatDate(coupon.start_date)}</span>

                        <small className="coupon-date-label">
                          Expires
                        </small>

                        <span>{formatDate(coupon.expiry_date)}</span>
                      </td>

                      <td>
                        <span
                          className={`coupon-status ${
                            coupon.is_active
                              ? "is-active"
                              : "is-inactive"
                          }`}
                        >
                          {coupon.is_active ? "Active" : "Inactive"}
                        </span>
                      </td>

                      {canShowActions && (
                        <td>
                          <div className="coupon-action-buttons">
                            {canEditCoupon && (
                              <>
                                <button
                                  type="button"
                                  className="coupon-edit-button"
                                  onClick={() => handleEdit(coupon)}
                                  disabled={actionId === coupon.id}
                                >
                                  Edit
                                </button>

                                <button
                                  type="button"
                                  className="coupon-toggle-button"
                                  onClick={() =>
                                    handleToggleStatus(coupon)
                                  }
                                  disabled={actionId === coupon.id}
                                >
                                  {actionId === coupon.id
                                    ? "Please wait..."
                                    : coupon.is_active
                                    ? "Deactivate"
                                    : "Activate"}
                                </button>
                              </>
                            )}

                            {canDeleteCoupon && (
                              <button
                                type="button"
                                className="coupon-delete-button"
                                onClick={() => handleDelete(coupon)}
                                disabled={actionId === coupon.id}
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* CREATE-ONLY / ACTION-ONLY STAFF MESSAGE */}

      {!canViewCoupons && (
        <div className="coupon-alert">
          You have permission to perform assigned coupon operations,
          but you do not have permission to view the coupon list.
        </div>
      )}
    </div>
  );
}

export default AdminCoupons;
