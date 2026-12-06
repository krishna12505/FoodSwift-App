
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

  const fetchPartners = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `${API_URL}/account/admin/delivery-partners/`,
        {
          headers: getAuthHeaders(),
        }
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

  const updatePartnerStatus = async (partner, newStatus) => {
    const action =
      newStatus === "approved"
        ? "approve"
        : newStatus === "rejected"
          ? "reject"
          : "return to pending";

    const confirmed = window.confirm(
      `Are you sure you want to ${action} ${partner.name || partner.email}?`
    );

    if (!confirmed) return;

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
          }),
        }
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          data.message || `Unable to update status (${response.status}).`
        );
      }

      await fetchPartners();
      window.alert(data.message || "Delivery partner status updated.");
    } catch (err) {
      setError(err.message || "Unable to update delivery partner status.");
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
        partner.delivery_partner_status === statusFilter;

      return matchesSearch && matchesStatus;
    });
  }, [partners, search, statusFilter]);

  const counts = {
    total: partners.length,
    pending: partners.filter(
      (p) => p.delivery_partner_status === "pending"
    ).length,
    approved: partners.filter(
      (p) => p.delivery_partner_status === "approved"
    ).length,
    rejected: partners.filter(
      (p) => p.delivery_partner_status === "rejected"
    ).length,
  };

  const formatDate = (date) => {
    if (!date) return "—";

    const parsedDate = new Date(date);

    return Number.isNaN(parsedDate.getTime())
      ? "—"
      : parsedDate.toLocaleDateString("en-IN");
  };

  return (
    <div className="admin-delivery-partners">
      <div className="delivery-partners-header">
        <div>
          <h2>Delivery Partner Management</h2>
          <p>
            Review delivery partner registrations and manage their approval
            status.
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
          <option value="all">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select>
      </div>

      {error && <div className="delivery-partner-error">{error}</div>}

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
                <th>Approval Status</th>
                <th>Registered</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>
              {filteredPartners.map((partner) => {
                const status = partner.delivery_partner_status || "pending";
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
                        {status}
                      </span>
                    </td>

                    <td>{formatDate(partner.date_joined)}</td>

                    <td>
                      <div className="delivery-partner-actions">
                        {status !== "approved" && (
                          <button
                            type="button"
                            className="delivery-approve-btn"
                            disabled={isUpdating}
                            onClick={() =>
                              updatePartnerStatus(partner, "approved")
                            }
                          >
                            Approve
                          </button>
                        )}

                        {status !== "rejected" && (
                          <button
                            type="button"
                            className="delivery-reject-btn"
                            disabled={isUpdating}
                            onClick={() =>
                              updatePartnerStatus(partner, "rejected")
                            }
                          >
                            Reject
                          </button>
                        )}

                        {status !== "pending" && (
                          <button
                            type="button"
                            className="delivery-pending-btn"
                            disabled={isUpdating}
                            onClick={() =>
                              updatePartnerStatus(partner, "pending")
                            }
                          >
                            Return to Pending
                          </button>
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
    </div>
  );
}

export default AdminDeliveryPartners;
