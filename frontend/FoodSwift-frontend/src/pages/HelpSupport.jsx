
import { useCallback, useEffect, useMemo, useState } from "react";
import API_BASE_URL from "../config/api";
import "./HelpSupport.css";

const API = `${API_BASE_URL}`;
const POLL_INTERVAL = 12000;

const HELPLINE_PHONE = "9478783485";
const HELPLINE_DISPLAY = "+91 9478783485";
const HELPLINE_TEL = `tel:+91${HELPLINE_PHONE}`;

const CATEGORIES = [
  ["order_not_delivered", "Order not delivered"],
  ["wrong_item", "Wrong food item"],
  ["missing_item", "Missing food item"],
  ["food_quality", "Food quality issue"],
  ["payment", "Payment issue"],
  ["refund", "Refund issue"],
  ["delivery_partner", "Delivery partner issue"],
  ["restaurant", "Restaurant issue"],
  ["account", "Account issue"],
  ["other", "Other"],
];

const STATUSES = [
  ["pending", "Pending"],
  ["in_progress", "In progress"],
  ["resolved", "Resolved"],
  ["rejected", "Rejected"],
];

const PRIORITIES = [
  ["low", "Low"],
  ["medium", "Medium"],
  ["high", "High"],
  ["urgent", "Urgent"],
];

function getStoredUser() {
  try {
    return JSON.parse(localStorage.getItem("user") || "{}");
  } catch {
    return {};
  }
}

function getAccessToken() {
  return localStorage.getItem("accessToken") || "";
}

function getList(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.results)) return data.results;
  return [];
}

function formatDate(value) {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleString();
}

function getErrorMessage(data) {
  if (!data) return "Something went wrong. Please try again.";

  if (typeof data === "string") return data;

  if (data.detail) return data.detail;
  if (data.message) return data.message;

  return Object.entries(data)
    .map(([key, value]) => {
      const message = Array.isArray(value)
        ? value.join(", ")
        : String(value);

      return `${key.replaceAll("_", " ")}: ${message}`;
    })
    .join(" | ");
}

/*
 * Supports common serializer structures:
 * user.staff_profile.permissions
 * user.staffProfile.permissions
 * user.staff_permissions
 * user.permissions
 *
 * Expected module format:
 * {
 *   "support": ["view", "create", "edit"]
 * }
 */
function getSupportPermissions(user) {
  const permissionSource =
    user?.staff_profile?.permissions ??
    user?.staffProfile?.permissions ??
    user?.staff_permissions ??
    user?.permissions ??
    {};

  const supportPermissions =
    permissionSource?.support ??
    permissionSource?.modules?.support ??
    [];

  if (Array.isArray(supportPermissions)) {
    return supportPermissions;
  }

  if (
    supportPermissions &&
    typeof supportPermissions === "object"
  ) {
    return Object.entries(supportPermissions)
      .filter(([, enabled]) => enabled === true)
      .map(([action]) => action);
  }

  return [];
}

function HelpSupport() {
  const user = useMemo(getStoredUser, []);

  const role = user.role || "";

  const isCustomer = role === "customer";
  const isAgent = role === "support_agent";
  const isManager = role === "support_manager";
  const isAdmin = role === "admin";

  const isStaff = isAgent || isManager || isAdmin;

  const supportPermissions = useMemo(
    () => getSupportPermissions(user),
    [user]
  );

  /*
   * Admin/Super Admin bypasses staff module permissions.
   * Other support staff must have explicit permissions.
   */
  const hasSupportPermission = useCallback(
    (action) => {
      if (isAdmin) return true;

      return (
        supportPermissions.includes("manage") ||
        supportPermissions.includes(action)
      );
    },
    [isAdmin, supportPermissions]
  );

  const canViewSupport =
    isCustomer || (isStaff && hasSupportPermission("view"));

  const canReply =
    isCustomer ||
    (isStaff &&
      canViewSupport &&
      hasSupportPermission("create"));

  const canEditTickets =
    isStaff &&
    canViewSupport &&
    hasSupportPermission("edit");

  const canAssignTickets =
    canEditTickets && (isManager || isAdmin);

  const canViewNotes =
    isStaff && canViewSupport;

  const canCreateNotes =
    canViewNotes && hasSupportPermission("create");

  const [faqs, setFaqs] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [agents, setAgents] = useState([]);

  const [selectedTicket, setSelectedTicket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [notes, setNotes] = useState([]);

  const [faqSearch, setFaqSearch] = useState("");
  const [faqCategory, setFaqCategory] = useState("");

  const [ticketSearch, setTicketSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");

  const [activeTab, setActiveTab] = useState(
    isStaff && !canViewSupport ? "faqs" : "tickets"
  );

  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [showCreateForm, setShowCreateForm] = useState(false);

  const [newTicket, setNewTicket] = useState({
    category: "other",
    subject: "",
    description: "",
    order: "",
    image: null,
  });

  const [reply, setReply] = useState("");
  const [internalNote, setInternalNote] = useState("");

  const [staffChanges, setStaffChanges] = useState({
    status: "",
    priority: "",
    assigned_to: "",
  });

  const request = useCallback(async (path, options = {}) => {
    const token = getAccessToken();

    const headers = {
      ...(options.body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    };

    const response = await fetch(`${API}${path}`, {
      ...options,
      headers,
    });

    const contentType =
      response.headers.get("content-type") || "";

    const data = contentType.includes("application/json")
      ? await response.json()
      : await response.text();

    if (!response.ok) {
      throw new Error(
        getErrorMessage(data) ||
          `Request failed (${response.status})`
      );
    }

    return data;
  }, []);

  // -------------------- FAQs --------------------

  const loadFaqs = useCallback(async () => {
    try {
      const params = new URLSearchParams();

      if (faqSearch.trim()) {
        params.set("search", faqSearch.trim());
      }

      if (faqCategory) {
        params.set("category", faqCategory);
      }

      const suffix = params.toString()
        ? `?${params.toString()}`
        : "";

      const data = await request(
        `/support/faqs/${suffix}`
      );

      setFaqs(getList(data));
    } catch (err) {
      setError(err.message);
    }
  }, [faqSearch, faqCategory, request]);

  // -------------------- Tickets --------------------

  const loadTickets = useCallback(
    async (showLoader = false) => {
      if (!isCustomer && !canViewSupport) {
        setTickets([]);
        setLoading(false);
        return;
      }

      if (showLoader) {
        setLoading(true);
      }

      try {
        const params = new URLSearchParams();

        if (isStaff && statusFilter) {
          params.set("status", statusFilter);
        }

        if (isStaff && priorityFilter) {
          params.set("priority", priorityFilter);
        }

        if (isStaff && ticketSearch.trim()) {
          params.set("search", ticketSearch.trim());
        }

        const suffix = params.toString()
          ? `?${params.toString()}`
          : "";

        const path = isCustomer
          ? `/support/tickets/${suffix}`
          : `/support/admin/tickets/${suffix}`;

        const data = await request(path);

        setTickets(getList(data));
        setError("");
      } catch (err) {
        setError(err.message);
      } finally {
        if (showLoader) {
          setLoading(false);
        }
      }
    },
    [
      isCustomer,
      isStaff,
      canViewSupport,
      request,
      statusFilter,
      priorityFilter,
      ticketSearch,
    ]
  );

  // -------------------- Support Agents --------------------

  const loadAgents = useCallback(async () => {
    if (!canAssignTickets) {
      setAgents([]);
      return;
    }

    try {
      const data = await request(
        "/account/support-agents/"
      );

      setAgents(getList(data));
    } catch (err) {
      setError(
        `Could not load support agents: ${err.message}`
      );
    }
  }, [canAssignTickets, request]);

  // -------------------- Ticket Conversation --------------------

  const loadTicketConversation = useCallback(
    async (ticketId) => {
      if (!ticketId) return;

      if (!isCustomer && !canViewSupport) {
        setError(
          "You do not have permission to view support tickets."
        );
        return;
      }

      setDetailLoading(true);

      try {
        const detailPath = isCustomer
          ? `/support/tickets/${ticketId}/`
          : `/support/admin/tickets/${ticketId}/`;

        const detail = await request(detailPath);

        setSelectedTicket(detail);

        const messageData = await request(
          `/support/tickets/${ticketId}/messages/`
        );

        setMessages(getList(messageData));

        if (canViewNotes) {
          try {
            const noteData = await request(
              `/support/admin/tickets/${ticketId}/notes/`
            );

            setNotes(getList(noteData));
          } catch (err) {
            setNotes([]);

            if (!isAgent) {
              setError(err.message);
            }
          }
        } else {
          setNotes([]);
        }

        if (isStaff) {
          setStaffChanges({
            status: detail.status || "pending",
            priority: detail.priority || "medium",
            assigned_to: detail.assigned_to
              ? String(detail.assigned_to)
              : "",
          });
        } else {
          setNotes([]);
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setDetailLoading(false);
      }
    },
    [
      isCustomer,
      isStaff,
      isAgent,
      canViewSupport,
      canViewNotes,
      request,
    ]
  );

  // -------------------- Initial Loading --------------------

  useEffect(() => {
    if (!isCustomer && !isStaff) {
      setError(
        "Your account does not have permission to access Help & Support."
      );

      setLoading(false);
      return;
    }

    loadFaqs();

    if (isCustomer || canViewSupport) {
      loadTickets(true);
    } else {
      setLoading(false);
    }

    if (canAssignTickets) {
      loadAgents();
    }
  }, [
    isCustomer,
    isStaff,
    canViewSupport,
    canAssignTickets,
    loadTickets,
    loadFaqs,
    loadAgents,
  ]);

  // -------------------- Automatic Refresh --------------------

  useEffect(() => {
    if (!isCustomer && !canViewSupport) {
      return undefined;
    }

    const interval = window.setInterval(() => {
      loadTickets(false);

      if (selectedTicket?.id) {
        loadTicketConversation(selectedTicket.id);
      }
    }, POLL_INTERVAL);

    return () => window.clearInterval(interval);
  }, [
    isCustomer,
    canViewSupport,
    loadTickets,
    loadTicketConversation,
    selectedTicket?.id,
  ]);

  // -------------------- Success Message --------------------

  useEffect(() => {
    if (!success) return undefined;

    const timeout = window.setTimeout(
      () => setSuccess(""),
      3500
    );

    return () => window.clearTimeout(timeout);
  }, [success]);

  // -------------------- Open Ticket --------------------

  const openTicket = async (ticket) => {
    setActiveTab("tickets");
    setReply("");
    setInternalNote("");

    await loadTicketConversation(ticket.id);
  };

  // -------------------- Open Ticket Creation --------------------

  const openCreateTicket = () => {
    setActiveTab("tickets");
    setShowCreateForm(true);
  };

  // -------------------- Create Customer Ticket --------------------

  const createTicket = async (event) => {
    event.preventDefault();

    if (!isCustomer) return;

    setSubmitting(true);
    setError("");
    setSuccess("");

    try {
      const body = new FormData();

      body.append("category", newTicket.category);
      body.append("subject", newTicket.subject.trim());
      body.append(
        "description",
        newTicket.description.trim()
      );

      if (newTicket.order.trim()) {
        body.append("order", newTicket.order.trim());
      }

      if (newTicket.image) {
        body.append("image", newTicket.image);
      }

      await request("/support/tickets/", {
        method: "POST",
        body,
      });

      setNewTicket({
        category: "other",
        subject: "",
        description: "",
        order: "",
        image: null,
      });

      setShowCreateForm(false);

      setSuccess(
        "Your support ticket has been submitted."
      );

      await loadTickets(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  // -------------------- Send Reply --------------------

  const sendReply = async (event) => {
    event.preventDefault();

    if (!canReply) {
      setError(
        "You do not have permission to send support replies."
      );
      return;
    }

    if (!selectedTicket?.id || !reply.trim()) {
      return;
    }

    setSubmitting(true);
    setError("");
    setSuccess("");

    try {
      await request(
        `/support/tickets/${selectedTicket.id}/messages/`,
        {
          method: "POST",
          body: JSON.stringify({
            message: reply.trim(),
          }),
        }
      );

      setReply("");

      setSuccess(
        isStaff
          ? "Your reply has been sent to the customer."
          : "Your message has been sent to FoodSwift Support."
      );

      await loadTicketConversation(selectedTicket.id);
      await loadTickets(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  // -------------------- Update Ticket --------------------

  const saveStaffChanges = async () => {
    if (!canEditTickets) {
      setError(
        "You do not have permission to edit support tickets."
      );
      return;
    }

    if (!selectedTicket?.id) return;

    setSubmitting(true);
    setError("");

    try {
      const payload = {
        status: staffChanges.status,
        priority: staffChanges.priority,
      };

      if (canAssignTickets) {
        payload.assigned_to = staffChanges.assigned_to
          ? Number(staffChanges.assigned_to)
          : null;
      }

      const updated = await request(
        `/support/admin/tickets/${selectedTicket.id}/`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        }
      );

      setSelectedTicket(updated);

      setSuccess("Ticket details updated.");

      await loadTickets(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  // -------------------- Internal Notes --------------------

  const addInternalNote = async (event) => {
    event.preventDefault();

    if (!canCreateNotes) {
      setError(
        "You do not have permission to create internal notes."
      );
      return;
    }

    if (!selectedTicket?.id || !internalNote.trim()) {
      return;
    }

    setSubmitting(true);
    setError("");

    try {
      await request(
        `/support/admin/tickets/${selectedTicket.id}/notes/`,
        {
          method: "POST",
          body: JSON.stringify({
            note: internalNote.trim(),
          }),
        }
      );

      setInternalNote("");

      setSuccess("Private note added.");

      const data = await request(
        `/support/admin/tickets/${selectedTicket.id}/notes/`
      );

      setNotes(getList(data));
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  // -------------------- Filter Tickets --------------------

  const filteredTickets = useMemo(() => {
    const query = ticketSearch.trim().toLowerCase();

    return tickets.filter((ticket) => {
      if (isStaff && query) {
        const searchable = [
          ticket.subject,
          ticket.description,
          ticket.customer_name,
          ticket.customer_email,
          String(ticket.id),
        ]
          .join(" ")
          .toLowerCase();

        if (!searchable.includes(query)) {
          return false;
        }
      }

      return true;
    });
  }, [tickets, ticketSearch, isStaff]);

  // -------------------- Ticket Counts --------------------

  const ticketCounts = useMemo(
    () => ({
      total: tickets.length,

      pending: tickets.filter(
        (ticket) => ticket.status === "pending"
      ).length,

      inProgress: tickets.filter(
        (ticket) => ticket.status === "in_progress"
      ).length,

      resolved: tickets.filter(
        (ticket) => ticket.status === "resolved"
      ).length,
    }),
    [tickets]
  );

  const displayName =
    user.name || user.email || "FoodSwift User";

  // -------------------- Unauthorized Role --------------------

  if (!isCustomer && !isStaff) {
    return (
      <main className="hs-page">
        <div className="hs-alert hs-alert-error">
          {error ||
            "You are not authorized to access this page."}
        </div>
      </main>
    );
  }

  return (
    <main className="hs-page">
      {/* Header */}

      <header className="hs-hero">
        <div>
          <span className="hs-eyebrow">
            FOODSWIFT CUSTOMER CARE
          </span>

          <h1>
            {isCustomer
              ? "Help & Support"
              : "Support Workspace"}
          </h1>

          <p>
            {isCustomer
              ? "We're here to help with your orders, payments, and delivery experience."
              : `Welcome, ${displayName}. Manage and resolve customer support requests.`}
          </p>
        </div>

        {isCustomer && (
          <button
            type="button"
            className="hs-primary-btn"
            onClick={() =>
              setShowCreateForm((value) => !value)
            }
          >
            {showCreateForm
              ? "Close form"
              : "+ Create support ticket"}
          </button>
        )}
      </header>

      {/* Customer Helpline */}

      {isCustomer && (
        <section
          className="hs-helpline"
          aria-label="FoodSwift phone support"
        >
          <div className="hs-helpline-info">
            <div className="hs-helpline-icon" aria-hidden="true">
              <span>☎</span>
            </div>

            <div className="hs-helpline-content">
              <span className="hs-helpline-label">
                FOODSWIFT HELPLINE
              </span>

              <h2>Need immediate assistance?</h2>

              <p>
                Speak with our support team for help with
                orders, payments, and delivery.
              </p>

              <a
                href={HELPLINE_TEL}
                className="hs-helpline-number"
                aria-label={`Call FoodSwift at ${HELPLINE_DISPLAY}`}
              >
                {HELPLINE_DISPLAY}
              </a>
            </div>
          </div>

          <div className="hs-helpline-actions">
            <a
              href={HELPLINE_TEL}
              className="hs-helpline-call"
            >
              <span aria-hidden="true">☎</span>
              Call Helpline
            </a>

            <button
              type="button"
              className="hs-helpline-ticket"
              onClick={openCreateTicket}
            >
              Create Support Ticket
            </button>
          </div>
        </section>
      )}

      {/* Alerts */}

      {error && (
        <div
          className="hs-alert hs-alert-error"
          role="alert"
        >
          <span>{error}</span>

          <button
            onClick={() => setError("")}
            aria-label="Dismiss error"
          >
            ×
          </button>
        </div>
      )}

      {success && (
        <div
          className="hs-alert hs-alert-success"
          role="status"
        >
          {success}
        </div>
      )}

      {/* Permission Notice */}

      {isStaff && !canViewSupport && (
        <div className="hs-alert hs-alert-error">
          You do not have the Support module view permission.
          You can still access the public Help & FAQs section.
        </div>
      )}

      {/* Staff Statistics */}

      {isStaff && canViewSupport && (
        <section className="hs-stats">
          <div className="hs-stat-card">
            <span>Total loaded tickets</span>
            <strong>{ticketCounts.total}</strong>
          </div>

          <div className="hs-stat-card">
            <span>Pending</span>
            <strong>{ticketCounts.pending}</strong>
          </div>

          <div className="hs-stat-card">
            <span>In progress</span>
            <strong>{ticketCounts.inProgress}</strong>
          </div>

          <div className="hs-stat-card">
            <span>Resolved</span>
            <strong>{ticketCounts.resolved}</strong>
          </div>
        </section>
      )}

      {/* Tabs */}

      <nav
        className="hs-tabs"
        aria-label="Support sections"
      >
        {(isCustomer || canViewSupport) && (
          <button
            className={
              activeTab === "tickets" ? "active" : ""
            }
            onClick={() => setActiveTab("tickets")}
          >
            {isCustomer ? "My tickets" : "Ticket queue"}
          </button>
        )}

        <button
          className={
            activeTab === "faqs" ? "active" : ""
          }
          onClick={() => setActiveTab("faqs")}
        >
          Help & FAQs
        </button>
      </nav>

      {/* Customer Ticket Creation */}

      {showCreateForm && isCustomer && (
        <section className="hs-panel hs-create-panel">
          <div className="hs-section-heading">
            <div>
              <h2>Create a support ticket</h2>
              <p>
                Tell us what happened. Our support team will
                review your request.
              </p>
            </div>
          </div>

          <form
            onSubmit={createTicket}
            className="hs-form"
          >
            <label>
              Issue category

              <select
                value={newTicket.category}
                onChange={(event) =>
                  setNewTicket({
                    ...newTicket,
                    category: event.target.value,
                  })
                }
                required
              >
                {CATEGORIES.map(([value, label]) => (
                  <option value={value} key={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Subject

              <input
                value={newTicket.subject}
                onChange={(event) =>
                  setNewTicket({
                    ...newTicket,
                    subject: event.target.value,
                  })
                }
                placeholder="Briefly describe your issue"
                maxLength={200}
                required
              />
            </label>

            <label>
              Description

              <textarea
                value={newTicket.description}
                onChange={(event) =>
                  setNewTicket({
                    ...newTicket,
                    description: event.target.value,
                  })
                }
                placeholder="Explain the issue in detail..."
                rows={5}
                required
              />
            </label>

            <label>
              Order ID{" "}
              <span className="hs-optional">
                (optional)
              </span>

              <input
                type="number"
                min="1"
                value={newTicket.order}
                onChange={(event) =>
                  setNewTicket({
                    ...newTicket,
                    order: event.target.value,
                  })
                }
                placeholder="Enter your FoodSwift order ID"
              />
            </label>

            <label>
              Attach an image{" "}
              <span className="hs-optional">
                (optional)
              </span>

              <input
                type="file"
                accept="image/*"
                onChange={(event) =>
                  setNewTicket({
                    ...newTicket,
                    image:
                      event.target.files?.[0] || null,
                  })
                }
              />
            </label>

            <div className="hs-form-actions">
              <button
                type="button"
                className="hs-secondary-btn"
                onClick={() => setShowCreateForm(false)}
              >
                Cancel
              </button>

              <button
                className="hs-primary-btn"
                disabled={submitting}
              >
                {submitting
                  ? "Submitting..."
                  : "Submit ticket"}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Ticket Workspace */}

      {activeTab === "tickets" &&
        (isCustomer || canViewSupport) && (
          <section className="hs-workspace">
            {/* Ticket List */}

            <div className="hs-ticket-column">
              <div className="hs-panel hs-ticket-list-panel">
                <div className="hs-section-heading">
                  <div>
                    <h2>
                      {isCustomer
                        ? "Your support requests"
                        : "Support tickets"}
                    </h2>

                    <p>
                      {isCustomer
                        ? "Track the progress of your requests."
                        : "Select a ticket to view and manage the conversation."}
                    </p>
                  </div>

                  <button
                    className="hs-icon-btn"
                    onClick={() => loadTickets(true)}
                    title="Refresh tickets"
                    aria-label="Refresh tickets"
                  >
                    ↻
                  </button>
                </div>

                <input
                  className="hs-search"
                  value={ticketSearch}
                  onChange={(event) =>
                    setTicketSearch(event.target.value)
                  }
                  placeholder={
                    isCustomer
                      ? "Search your tickets..."
                      : "Search tickets, customers, or ID..."
                  }
                />

                {isStaff && (
                  <div className="hs-filter-row">
                    <select
                      value={statusFilter}
                      onChange={(event) =>
                        setStatusFilter(event.target.value)
                      }
                      aria-label="Filter by status"
                    >
                      <option value="">
                        All statuses
                      </option>

                      {STATUSES.map(([value, label]) => (
                        <option
                          value={value}
                          key={value}
                        >
                          {label}
                        </option>
                      ))}
                    </select>

                    <select
                      value={priorityFilter}
                      onChange={(event) =>
                        setPriorityFilter(event.target.value)
                      }
                      aria-label="Filter by priority"
                    >
                      <option value="">
                        All priorities
                      </option>

                      {PRIORITIES.map(([value, label]) => (
                        <option
                          value={value}
                          key={value}
                        >
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {loading ? (
                  <div className="hs-empty">
                    Loading support tickets...
                  </div>
                ) : filteredTickets.length === 0 ? (
                  <div className="hs-empty">
                    <span className="hs-empty-icon">
                      ☰
                    </span>

                    <strong>
                      No support tickets found
                    </strong>

                    <p>
                      {isCustomer
                        ? "If you need help, create a new support ticket."
                        : "There are no tickets matching these filters."}
                    </p>
                  </div>
                ) : (
                  <div className="hs-ticket-list">
                    {filteredTickets.map((ticket) => (
                      <button
                        type="button"
                        key={ticket.id}
                        className={`hs-ticket-item ${
                          selectedTicket?.id === ticket.id
                            ? "selected"
                            : ""
                        }`}
                        onClick={() => openTicket(ticket)}
                      >
                        <div className="hs-ticket-topline">
                          <span className="hs-ticket-id">
                            Ticket #{ticket.id}
                          </span>

                          <span
                            className={`hs-status status-${ticket.status}`}
                          >
                            {ticket.status_display ||
                              ticket.status?.replaceAll(
                                "_",
                                " "
                              )}
                          </span>
                        </div>

                        <strong>{ticket.subject}</strong>

                        {isStaff && (
                          <span className="hs-ticket-customer">
                            {ticket.customer_name ||
                              ticket.customer_email ||
                              "Customer"}
                          </span>
                        )}

                        <span className="hs-ticket-date">
                          Updated{" "}
                          {formatDate(ticket.updated_at)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Ticket Details */}

            <div className="hs-detail-column">
              {!selectedTicket ? (
                <div className="hs-panel hs-detail-placeholder">
                  <span className="hs-empty-icon">
                    ✉
                  </span>

                  <h2>Select a support ticket</h2>

                  <p>
                    Choose a ticket from the list to view
                    its details and conversation.
                  </p>
                </div>
              ) : detailLoading ? (
                <div className="hs-panel hs-empty">
                  Loading ticket details...
                </div>
              ) : (
                <div className="hs-panel hs-detail-panel">
                  {/* Ticket Header */}

                  <div className="hs-detail-header">
                    <div>
                      <span className="hs-ticket-id">
                        TICKET #{selectedTicket.id}
                      </span>

                      <h2>{selectedTicket.subject}</h2>

                      <p>
                        Created{" "}
                        {formatDate(
                          selectedTicket.created_at
                        )}
                      </p>
                    </div>

                    <span
                      className={`hs-status status-${selectedTicket.status}`}
                    >
                      {selectedTicket.status_display ||
                        selectedTicket.status}
                    </span>
                  </div>

                  {/* Ticket Description */}

                  <div className="hs-ticket-description">
                    <div className="hs-detail-meta">
                      <span>
                        <b>Customer:</b>{" "}
                        {selectedTicket.customer_name ||
                          user.name ||
                          "Customer"}
                      </span>

                      <span>
                        <b>Category:</b>{" "}
                        {selectedTicket.category_display ||
                          selectedTicket.category}
                      </span>

                      {selectedTicket.order && (
                        <span>
                          <b>Order:</b> #
                          {selectedTicket.order}
                        </span>
                      )}
                    </div>

                    <p>{selectedTicket.description}</p>

                    {selectedTicket.image && (
                      <a
                        href={selectedTicket.image}
                        target="_blank"
                        rel="noreferrer"
                        className="hs-attachment-link"
                      >
                        View attached image
                      </a>
                    )}
                  </div>

                  {/* Staff Ticket Management */}

                  {canEditTickets && (
                    <section className="hs-management">
                      <h3>Ticket management</h3>

                      <div className="hs-management-grid">
                        <label>
                          Status

                          <select
                            value={staffChanges.status}
                            onChange={(event) =>
                              setStaffChanges({
                                ...staffChanges,
                                status: event.target.value,
                              })
                            }
                          >
                            {STATUSES.map(
                              ([value, label]) => (
                                <option
                                  value={value}
                                  key={value}
                                >
                                  {label}
                                </option>
                              )
                            )}
                          </select>
                        </label>

                        <label>
                          Priority

                          <select
                            value={staffChanges.priority}
                            onChange={(event) =>
                              setStaffChanges({
                                ...staffChanges,
                                priority: event.target.value,
                              })
                            }
                          >
                            {PRIORITIES.map(
                              ([value, label]) => (
                                <option
                                  value={value}
                                  key={value}
                                >
                                  {label}
                                </option>
                              )
                            )}
                          </select>
                        </label>

                        {canAssignTickets && (
                          <label>
                            Assign support agent

                            <select
                              value={staffChanges.assigned_to}
                              onChange={(event) =>
                                setStaffChanges({
                                  ...staffChanges,
                                  assigned_to:
                                    event.target.value,
                                })
                              }
                            >
                              <option value="">
                                Unassigned
                              </option>

                              {agents.map((agent) => (
                                <option
                                  value={agent.id}
                                  key={agent.id}
                                >
                                  {agent.name || agent.email}{" "}
                                  ({agent.email})
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                      </div>

                      <button
                        className="hs-primary-btn hs-save-btn"
                        onClick={saveStaffChanges}
                        disabled={submitting}
                      >
                        {submitting
                          ? "Saving..."
                          : "Save ticket changes"}
                      </button>
                    </section>
                  )}

                  {/* Conversation */}

                  <section className="hs-conversation">
                    <div className="hs-section-heading">
                      <div>
                        <h3>Conversation</h3>

                        <p>
                          Messages between the customer
                          and FoodSwift support.
                        </p>
                      </div>
                    </div>

                    <div className="hs-message-list">
                      {messages.length === 0 ? (
                        <div className="hs-empty">
                          No messages yet.
                        </div>
                      ) : (
                        messages.map((message) => {
                          const ownMessage =
                            String(message.sender) ===
                            String(user.id);

                          return (
                            <article
                              key={message.id}
                              className={`hs-message ${
                                ownMessage ? "own" : ""
                              }`}
                            >
                              <div className="hs-message-heading">
                                <strong>
                                  {message.sender_name ||
                                    "FoodSwift Support"}
                                </strong>

                                <span>
                                  {formatDate(
                                    message.created_at
                                  )}
                                </span>
                              </div>

                              <p>{message.message}</p>
                            </article>
                          );
                        })
                      )}
                    </div>

                    {/* Reply Form */}

                    {canReply &&
                      selectedTicket.status !==
                        "resolved" &&
                      selectedTicket.status !==
                        "rejected" && (
                        <form
                          className="hs-reply-form"
                          onSubmit={sendReply}
                        >
                          <label htmlFor="hs-reply">
                            {isStaff
                              ? "Reply to customer"
                              : "Send a message to FoodSwift Support"}
                          </label>

                          <textarea
                            id="hs-reply"
                            rows={4}
                            value={reply}
                            onChange={(event) =>
                              setReply(event.target.value)
                            }
                            placeholder={
                              isStaff
                                ? "Write your response to the customer..."
                                : "Type your message to FoodSwift Support..."
                            }
                            required
                          />

                          <div className="hs-form-actions">
                            <button
                              type="submit"
                              className="hs-primary-btn"
                              disabled={
                                submitting || !reply.trim()
                              }
                            >
                              {submitting
                                ? "Sending..."
                                : isStaff
                                  ? "Send reply to customer"
                                  : "Send message"}
                            </button>
                          </div>
                        </form>
                      )}
                  </section>

                  {/* Internal Notes */}

                  {canViewNotes && (
                    <section className="hs-internal-notes">
                      <h3>
                        Internal notes{" "}
                        <span>Staff only</span>
                      </h3>

                      <div className="hs-note-list">
                        {notes.map((note) => (
                          <article
                            className="hs-note"
                            key={note.id}
                          >
                            <div>
                              <strong>
                                {note.author_name ||
                                  "Support staff"}
                              </strong>

                              <span>
                                {formatDate(
                                  note.created_at
                                )}
                              </span>
                            </div>

                            <p>{note.note}</p>
                          </article>
                        ))}

                        {notes.length === 0 && (
                          <p className="hs-muted">
                            No internal notes for this
                            ticket.
                          </p>
                        )}
                      </div>

                      {/* Add Note Form */}

                      {canCreateNotes && (
                        <form
                          onSubmit={addInternalNote}
                          className="hs-reply-form"
                        >
                          <label htmlFor="hs-internal-note">
                            Add a private note
                          </label>

                          <textarea
                            id="hs-internal-note"
                            rows={2}
                            value={internalNote}
                            onChange={(event) =>
                              setInternalNote(
                                event.target.value
                              )
                            }
                            placeholder="This note is visible only to support staff..."
                            required
                          />

                          <div className="hs-form-actions">
                            <button
                              className="hs-secondary-btn"
                              disabled={
                                submitting ||
                                !internalNote.trim()
                              }
                            >
                              {submitting
                                ? "Saving..."
                                : "Add internal note"}
                            </button>
                          </div>
                        </form>
                      )}
                    </section>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

      {/* FAQs */}

      {activeTab === "faqs" && (
        <section className="hs-panel hs-faq-panel">
          <div className="hs-section-heading">
            <div>
              <h2>Frequently asked questions</h2>

              <p>
                Find quick answers to common FoodSwift
                questions.
              </p>
            </div>
          </div>

          <div className="hs-faq-filters">
            <input
              className="hs-search"
              value={faqSearch}
              onChange={(event) =>
                setFaqSearch(event.target.value)
              }
              placeholder="Search questions..."
            />

            <select
              value={faqCategory}
              onChange={(event) =>
                setFaqCategory(event.target.value)
              }
              aria-label="Filter FAQs by category"
            >
              <option value="">All categories</option>

              {[
                ["orders", "Orders"],
                ["payments", "Payments"],
                ["delivery", "Delivery"],
                ["cancellation", "Cancellation"],
                ["refunds", "Refunds"],
                ["account", "Account"],
                ["restaurants", "Restaurants"],
                ["general", "General"],
              ].map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {faqs.length === 0 ? (
            <div className="hs-empty">
              No FAQs found. Try a different search or
              category.
            </div>
          ) : (
            <div className="hs-faq-list">
              {faqs.map((faq) => (
                <details
                  className="hs-faq-item"
                  key={faq.id}
                >
                  <summary>
                    <span>{faq.question}</span>

                    <span className="hs-faq-plus">
                      +
                    </span>
                  </summary>

                  <p>{faq.answer}</p>

                  <span className="hs-faq-category">
                    {faq.category_display ||
                      faq.category}
                  </span>
                </details>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Footer */}

      <footer className="hs-footer">
        <span>FoodSwift Support</span>

        {isCustomer && (
          <a
            href={HELPLINE_TEL}
            className="hs-footer-phone"
          >
            Helpline: {HELPLINE_DISPLAY}
          </a>
        )}

        <span>
          Ticket updates refresh automatically every 12
          seconds.
        </span>
      </footer>
    </main>
  );
}

export default HelpSupport;
