
import { useCallback, useEffect, useMemo, useState } from "react";
import API_BASE_URL from "../config/api";
import "./AdminDeliveryPartners.css";

const API_URL = API_BASE_URL;

function AdminDeliveryPartners({ getAuthHeaders }) {
  const [partners, setPartners] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [updatingId, setUpdatingId] = useState(null);
  const [selectedPartner, setSelectedPartner] = useState(null);
  const [adminNotes, setAdminNotes] = useState("");
  const [requestingInfo, setRequestingInfo] = useState(false);

  const fetchPartners = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `${API_URL}/account/admin/delivery-partners/`,
        { headers: getAuthHeaders() }
      );

      if (!response.ok) {
        throw new Error(
          response.status === 401 || response.status === 403
            ? "You are not authorized to manage delivery partners."
            : `Unable to load delivery partners (${response.status}).`
        );
      }

      const data = await response.json();

      setPartners(
        Array.isArray(data)
          ? data
          : Array.isArray(data.results)
            ? data.results
            : []
      );
    } catch (err) {
      setError(err.message || "Unable to load delivery partners.");
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    fetchPartners();
  }, [fetchPartners]);

  const getApplicationStatus = (partner) =>
    partner.application_status ||
    partner.delivery_partner_status ||
    "pending";

  const openApplication = (partner, requestInfo = false) => {
    setSelectedPartner(partner);
    setAdminNotes(partner.admin_notes || "");
    setRequestingInfo(requestInfo);
    setError("");
  };

  const closeApplication = () => {
    setSelectedPartner(null);
    setAdminNotes("");
    setRequestingInfo(false);
  };

  const updatePartnerStatus = async (
    partner,
    newStatus,
    notes = ""
  ) => {
    const actionLabels = {
      approved: "approve",
      rejected: "reject",
      needs_info: "request additional information from",
    };

    const action = actionLabels[newStatus];

    if (!action) return;

    if (
      !window.confirm(
        `Are you sure you want to ${action} ${
          partner.name || partner.email
        }?`
      )
    ) {
      return;
    }

    setUpdatingId(partner.id);
    setError("");

    try {
      const response = await fetch(
        `${API_URL}/account/admin/delivery-partners/${partner.id}/status/`,
        {
          method: "PATCH",
          headers: {
            ...getAuthHeaders(),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            delivery_partner_status: newStatus,
            admin_notes: notes.trim(),
          }),
        }
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          data.message ||
            `Unable to update status (${response.status}).`
        );
      }

      closeApplication();
      await fetchPartners();

      window.alert(
        data.message ||
          "Delivery partner application updated successfully."
      );
    } catch (err) {
      setError(
        err.message || "Unable to update delivery partner status."
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const filteredPartners = useMemo(() => {
    const searchText = search.trim().toLowerCase();

    return partners.filter((partner) => {
      const matchesSearch = [
        partner.id,
        partner.name,
        partner.email,
        partner.phone,
      ].some((value) =>
        String(value ?? "").toLowerCase().includes(searchText)
      );

      const matchesStatus =
        statusFilter === "all" ||
        getApplicationStatus(partner) === statusFilter;

      return matchesSearch && matchesStatus;
    });
  }, [partners, search, statusFilter]);

  const counts = {
    total: partners.length,
    pending: partners.filter(
      (p) => getApplicationStatus(p) === "pending"
    ).length,
    submitted: partners.filter(
      (p) => getApplicationStatus(p) === "submitted"
    ).length,
    needsInfo: partners.filter(
      (p) => getApplicationStatus(p) === "needs_info"
    ).length,
    approved: partners.filter(
      (p) => getApplicationStatus(p) === "approved"
    ).length,
    rejected: partners.filter(
      (p) => getApplicationStatus(p) === "rejected"
    ).length,
  };

  const formatDate = (date) => {
    if (!date) return "—";

    const parsedDate = new Date(date);

    return Number.isNaN(parsedDate.getTime())
      ? "—"
      : parsedDate.toLocaleString("en-IN");
  };

  const formatLabel = (value) =>
    String(value || "")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/[_-]/g, " ")
      .replace(/\b\w/g, (letter) => letter.toUpperCase());

  const displayValue = (value) => {
    if (value === null || value === undefined || value === "") {
      return "—";
    }

    if (typeof value === "boolean") {
      return value ? "Yes" : "No";
    }

    if (typeof value === "object") {
      return JSON.stringify(value);
    }

    return String(value);
  };

  const profileFields = [
    ["Date of Birth", "date_of_birth"],
    ["Gender", "gender"],
    ["Emergency Contact", "emergency_contact"],
    ["Address", "address_line"],
    ["Landmark", "landmark"],
    ["City", "city"],
    ["State", "state"],
    ["Postal Code", "postal_code"],
    ["PAN Number", "pan_masked"],
    ["Account Holder", "account_holder_name"],
    ["Bank Name", "bank_name"],
    ["Bank Account Number", "bank_account_number_masked"],
    ["IFSC Code", "ifsc_code"],
  ];

  const selectedStatus = selectedPartner
    ? getApplicationStatus(selectedPartner)
    : "";

  const submitInfoRequest = () => {
    if (!adminNotes.trim()) {
      setError(
        "Please enter the additional information required from the applicant."
      );
      return;
    }

    updatePartnerStatus(
      selectedPartner,
      "needs_info",
      adminNotes
    );
  };

  return (
    <div className="admin-delivery-partners">
      <div className="delivery-partners-header">
        <div>
          <h2>Delivery Partner Management</h2>
          <p>
            Review delivery partner registrations and manage their
            application status.
          </p>
        </div>

        <button
          type="button"
          className="delivery-refresh-btn"
          onClick={fetchPartners}
          disabled={loading}
        >
          {loading ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      <div className="delivery-partner-stats">
        <div className="delivery-stat-card">
          <span>Total Partners</span>
          <strong>{counts.total}</strong>
        </div>

        <div className="delivery-stat-card pending">
          <span>Pending</span>
          <strong>{counts.pending}</strong>
        </div>

        <div className="delivery-stat-card">
          <span>Submitted</span>
          <strong>{counts.submitted}</strong>
        </div>

        <div className="delivery-stat-card">
          <span>Needs More Info</span>
          <strong>{counts.needsInfo}</strong>
        </div>

        <div className="delivery-stat-card approved">
          <span>Approved</span>
          <strong>{counts.approved}</strong>
        </div>

        <div className="delivery-stat-card rejected">
          <span>Rejected</span>
          <strong>{counts.rejected}</strong>
        </div>
      </div>

      <div className="delivery-partner-filters">
        <input
          type="text"
          placeholder="Search by name, email, phone or ID..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="all">All Applications</option>
          <option value="pending">Pending</option>
          <option value="submitted">Submitted</option>
          <option value="needs_info">Needs More Information</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select>
      </div>

      {error && (
        <div className="delivery-partner-error">{error}</div>
      )}

      {loading ? (
        <div className="delivery-partner-message">
          Loading delivery partners...
        </div>
      ) : filteredPartners.length === 0 ? (
        <div className="delivery-partner-message">
          No delivery partners found.
        </div>
      ) : (
        <div className="delivery-partner-table-wrapper">
          <table className="delivery-partner-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Name</th>
                <th>Email</th>
                <th>Phone</th>
                <th>Account</th>
                <th>Application Status</th>
                <th>Submitted</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>
              {filteredPartners.map((partner) => {
                const status = getApplicationStatus(partner);
                const isUpdating = updatingId === partner.id;

                return (
                  <tr key={partner.id}>
                    <td>{partner.id}</td>
                    <td>{partner.name || "—"}</td>
                    <td>{partner.email || "—"}</td>
                    <td>{partner.phone || "—"}</td>

                    <td>
                      <span
                        className={`delivery-account-status ${
                          partner.is_active ? "active" : "inactive"
                        }`}
                      >
                        {partner.is_active ? "Active" : "Inactive"}
                      </span>
                    </td>

                    <td>
                      <span
                        className={`delivery-approval-status ${status}`}
                      >
                        {formatLabel(status)}
                      </span>
                    </td>

                    <td>{formatDate(partner.submitted_at)}</td>

                    <td>
                      <div className="delivery-partner-actions">
                        <button
                          type="button"
                          className="delivery-view-btn"
                          onClick={() => openApplication(partner)}
                        >
                          View Application
                        </button>

                        {status === "submitted" && (
                          <>
                            <button
                              type="button"
                              className="delivery-approve-btn"
                              disabled={isUpdating}
                              onClick={() =>
                                updatePartnerStatus(
                                  partner,
                                  "approved",
                                  partner.admin_notes || ""
                                )
                              }
                            >
                              Approve
                            </button>

                            <button
                              type="button"
                              className="delivery-reject-btn"
                              disabled={isUpdating}
                              onClick={() =>
                                updatePartnerStatus(
                                  partner,
                                  "rejected",
                                  partner.admin_notes || ""
                                )
                              }
                            >
                              Reject
                            </button>

                            <button
                              type="button"
                              className="delivery-request-info-btn"
                              disabled={isUpdating}
                              onClick={() =>
                                openApplication(partner, true)
                              }
                            >
                              Request More Info
                            </button>
                          </>
                        )}

                        {isUpdating && <span>Updating...</span>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {selectedPartner && (
        <div
          className="delivery-application-overlay"
          onClick={closeApplication}
        >
          <section
            className="delivery-application-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delivery-application-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="delivery-application-modal-header">
              <div>
                <h2 id="delivery-application-title">
                  Delivery Partner Application
                </h2>
                <p>
                  Application #{selectedPartner.id} ·{" "}
                  {selectedPartner.name || selectedPartner.email}
                </p>
              </div>

              <button
                type="button"
                className="delivery-modal-close"
                onClick={closeApplication}
                aria-label="Close application"
              >
                ×
              </button>
            </div>

            <div className="delivery-application-modal-body">
              <div className="delivery-application-summary">
                <div>
                  <span>Application Status</span>
                  <strong
                    className={`delivery-approval-status ${selectedStatus}`}
                  >
                    {formatLabel(selectedStatus)}
                  </strong>
                </div>

                <div>
                  <span>Current Step</span>
                  <strong>
                    {formatLabel(selectedPartner.current_step || "—")}
                  </strong>
                </div>

                <div>
                  <span>Submitted On</span>
                  <strong>
                    {formatDate(selectedPartner.submitted_at)}
                  </strong>
                </div>

                <div>
                  <span>Registered On</span>
                  <strong>
                    {formatDate(selectedPartner.date_joined)}
                  </strong>
                </div>
              </div>

              <section className="delivery-detail-section">
                <h3>Account Information</h3>

                <div className="delivery-detail-grid">
                  <div>
                    <span>Full Name</span>
                    <strong>{displayValue(selectedPartner.name)}</strong>
                  </div>

                  <div>
                    <span>Email</span>
                    <strong>{displayValue(selectedPartner.email)}</strong>
                  </div>

                  <div>
                    <span>Phone</span>
                    <strong>{displayValue(selectedPartner.phone)}</strong>
                  </div>

                  <div>
                    <span>Account Status</span>
                    <strong>
                      {selectedPartner.is_active ? "Active" : "Inactive"}
                    </strong>
                  </div>
                </div>
              </section>

              <section className="delivery-detail-section">
                <h3>Personal, Address and Bank Details</h3>

                <div className="delivery-detail-grid">
                  {profileFields.map(([label, key]) => (
                    <div key={key}>
                      <span>{label}</span>
                      <strong>
                        {displayValue(selectedPartner.profile?.[key])}
                      </strong>
                    </div>
                  ))}
                </div>

                <p className="delivery-sensitive-note">
                  Sensitive identity and bank details are displayed in
                  masked form for security.
                </p>
              </section>

              <section className="delivery-detail-section">
                <h3>Additional Application Information</h3>

                {selectedPartner.application_data &&
                Object.keys(selectedPartner.application_data).length > 0 ? (
                  <div className="delivery-detail-grid">
                    {Object.entries(
                      selectedPartner.application_data
                    ).map(([key, value]) => (
                      <div key={key}>
                        <span>{formatLabel(key)}</span>
                        <strong>{displayValue(value)}</strong>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="delivery-empty-detail">
                    No additional application information provided.
                  </p>
                )}
              </section>

              <section className="delivery-detail-section">
                <h3>
                  {requestingInfo
                    ? "Request Additional Information"
                    : "Super Admin Review Notes"}
                </h3>

                <textarea
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  placeholder={
                    requestingInfo
                      ? "Explain what additional information the applicant must provide..."
                      : "Review notes..."
                  }
                  rows={4}
                  maxLength={2000}
                  disabled={updatingId === selectedPartner.id}
                />

                <small>{adminNotes.length}/2000 characters</small>

                {selectedPartner.admin_notes && (
                  <p className="delivery-previous-notes">
                    Previous notes: {selectedPartner.admin_notes}
                  </p>
                )}
              </section>
            </div>

            <div className="delivery-application-modal-footer">
              <button
                type="button"
                className="delivery-modal-cancel-btn"
                onClick={closeApplication}
                disabled={updatingId === selectedPartner.id}
              >
                Close
              </button>

              {requestingInfo && (
                <button
                  type="button"
                  className="delivery-request-info-btn"
                  disabled={updatingId === selectedPartner.id}
                  onClick={submitInfoRequest}
                >
                  {updatingId === selectedPartner.id
                    ? "Sending..."
                    : "Send Request"}
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default AdminDeliveryPartners;
