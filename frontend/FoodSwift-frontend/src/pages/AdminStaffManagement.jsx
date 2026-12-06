
import { useCallback, useEffect, useMemo, useState } from "react";
import "./AdminStaffManagement.css";
import API_BASE_URL from "../config/api";

const STAFF_API = `${API_BASE_URL}/account/staff/`;
const DEPARTMENTS_API = `${API_BASE_URL}/account/departments/`;
const DESIGNATIONS_API = `${API_BASE_URL}/account/designations/`;

// =========================================
// STAFF MODULE PERMISSIONS
// Must match backend STAFF_MODULE_PERMISSIONS
// =========================================

const STAFF_PERMISSION_MODULES = [
  {
    key: "dashboard",
    label: "Dashboard",
    actions: ["view"],
  },
  {
    key: "users",
    label: "Users",
    actions: ["view", "create", "edit", "delete", "manage"],
  },
  {
    key: "orders",
    label: "Orders",
    actions: ["view", "create", "edit", "delete", "manage"],
  },
  {
    key: "restaurants",
    label: "Restaurants",
    actions: ["view", "create", "edit", "delete", "manage"],
  },
  {
    key: "menu",
    label: "Menu Management",
    actions: ["view", "create", "edit", "delete", "manage"],
  },
  {
    key: "reviews",
    label: "Reviews",
    actions: ["view", "edit", "delete", "manage"],
  },
  {
    key: "reports",
    label: "Reports",
    actions: ["view", "manage"],
  },
  {
    key: "support",
    label: "Support",
    actions: ["view", "create", "edit", "delete", "manage"],
  },
  {
    key: "staff_management",
    label: "Staff Management",
    actions: ["view", "create", "edit", "delete", "manage"],
  },
  {
    key: "notifications",
    label: "Notifications",
    actions: ["view", "manage"],
  },
  {
    key: "delivery_partners",
    label: "Delivery Partners",
    actions: ["view", "create", "edit", "delete", "manage"],
  },
  {
    key: "coupons",
    label: "Coupons",
    actions: ["view", "create", "edit", "delete", "manage"],
  },
];

const getEmptyPermissions = () => ({});

const normalizePermissions = (permissions = {}) => {
  const normalized = {};

  STAFF_PERMISSION_MODULES.forEach((module) => {
    const actions = permissions?.[module.key];

    normalized[module.key] = Array.isArray(actions)
      ? actions.filter((action) =>
          module.actions.includes(action)
        )
      : [];
  });

  return normalized;
};

const getEmptyForm = () => ({
  name: "",
  email: "",
  password: "",
  phone: "",
  role: "support_agent",
  employee_id: "",
  department: "",
  designation: "",
  joining_date: new Date().toISOString().slice(0, 10),
  employment_type: "full_time",
  emergency_contact: "",
  permissions: getEmptyPermissions(),
});

const getList = (data) =>
  Array.isArray(data) ? data : data?.results || [];

const getErrorMessage = (data) => {
  if (!data) return "Something went wrong. Please try again.";

  if (typeof data === "string") return data;

  if (Array.isArray(data)) {
    return data
      .map((item) =>
        typeof item === "object" ? JSON.stringify(item) : item
      )
      .join(", ");
  }

  if (typeof data === "object") {
    return Object.entries(data)
      .map(([field, messages]) => {
        const message = Array.isArray(messages)
          ? messages
              .map((item) =>
                typeof item === "object" ? JSON.stringify(item) : item
              )
              .join(", ")
          : typeof messages === "object"
            ? JSON.stringify(messages)
            : String(messages);

        return `${field.replaceAll("_", " ")}: ${message}`;
      })
      .join(" | ");
  }

  return "Something went wrong. Please try again.";
};

const formatRole = (role) => {
  if (role === "staff") return "Staff";
  if (role === "support_manager") return "Support Manager";
  if (role === "support_agent") return "Support Agent";

  return role || "Staff";
};

const formatDate = (date) => {
  if (!date) return "—";

  const [year, month, day] = String(date).split("-");

  if (year && month && day) {
    return `${day}/${month}/${year}`;
  }

  return date;
};

const getInitials = (name) =>
  (name || "FS")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

const getPermissionCount = (permissions = {}) => {
  return Object.values(permissions).reduce((total, actions) => {
    if (!Array.isArray(actions) || actions.length === 0) {
      return total;
    }

    return total + 1;
  }, 0);
};

const getPermissionLabels = (permissions = {}) => {
  return STAFF_PERMISSION_MODULES.filter((module) => {
    const actions = permissions?.[module.key];

    return Array.isArray(actions) && actions.length > 0;
  }).map((module) => module.label);
};

function AdminStaffManagement({ getAuthHeaders }) {
  const [staff, setStaff] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [designations, setDesignations] = useState([]);

  const [form, setForm] = useState(getEmptyForm);
  const [editingId, setEditingId] = useState(null);
  const [showForm, setShowForm] = useState(false);

  const [loading, setLoading] = useState(true);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionId, setActionId] = useState(null);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [searchTerm, setSearchTerm] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [departmentForm, setDepartmentForm] = useState({
    name: "",
    description: "",
    is_active: true,
  });

  const [designationForm, setDesignationForm] = useState({
    name: "",
    description: "",
    department: "",
  });

  const [editingDepartmentId, setEditingDepartmentId] = useState(null);
  const [editingDesignationId, setEditingDesignationId] = useState(null);

  const [showDepartmentForm, setShowDepartmentForm] = useState(false);
  const [showDesignationForm, setShowDesignationForm] = useState(false);
  const [expandedDepartments, setExpandedDepartments] = useState([]);
  const toggleDepartment = (departmentId) => {
    setExpandedDepartments((prev) =>
      prev.includes(departmentId)
        ? prev.filter((id) => id !== departmentId)
        : [...prev, departmentId]
    );
  };
  const [organizationSaving, setOrganizationSaving] = useState(false);
  const [organizationActionId, setOrganizationActionId] = useState(null);
  // =========================================
  // API HEADERS
  // =========================================

  const authHeaders = useCallback(() => {
    return getAuthHeaders ? getAuthHeaders() : {};
  }, [getAuthHeaders]);

  const requestHeaders = useCallback(
    () => ({
      ...authHeaders(),
      "Content-Type": "application/json",
    }),
    [authHeaders]
  );

  // =========================================
  // LOAD STAFF
  // =========================================

  const loadStaff = useCallback(
    async (showLoader = true) => {
      if (showLoader) setLoading(true);

      setError("");

      try {
        const response = await fetch(STAFF_API, {
          method: "GET",
          headers: authHeaders(),
        });

        const data = await response.json().catch(() => null);

        if (!response.ok) {
          throw new Error(getErrorMessage(data));
        }

        setStaff(getList(data));
      } catch (err) {
        setError(err.message || "Unable to load staff members.");
      } finally {
        if (showLoader) setLoading(false);
      }
    },
    [authHeaders]
  );

  // =========================================
  // LOAD DEPARTMENTS AND DESIGNATIONS
  // =========================================

  const loadDepartmentsAndDesignations = useCallback(async () => {
    setOptionsLoading(true);

    try {
      const [departmentResponse, designationResponse] =
        await Promise.all([
          fetch(DEPARTMENTS_API, {
            headers: authHeaders(),
          }),
          fetch(DESIGNATIONS_API, {
            headers: authHeaders(),
          }),
        ]);

      const [departmentData, designationData] = await Promise.all([
        departmentResponse.json().catch(() => null),
        designationResponse.json().catch(() => null),
      ]);

      if (!departmentResponse.ok) {
        throw new Error(getErrorMessage(departmentData));
      }

      if (!designationResponse.ok) {
        throw new Error(getErrorMessage(designationData));
      }

      setDepartments(getList(departmentData));
      setDesignations(getList(designationData));
    } catch (err) {
      setDepartments([]);
      setDesignations([]);

      setError(
        err.message || "Unable to load departments and designations."
      );
    } finally {
      setOptionsLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    loadStaff();
    loadDepartmentsAndDesignations();
  }, [loadStaff, loadDepartmentsAndDesignations]);

    // =========================================
  // DEPARTMENT MANAGEMENT
  // =========================================

  const resetDepartmentForm = () => {
    setDepartmentForm({
      name: "",
      description: "",
      is_active: true,
    });

    setEditingDepartmentId(null);
    setShowDepartmentForm(false);
  };

  const openCreateDepartmentForm = () => {
    setError("");
    setSuccess("");

    setDepartmentForm({
      name: "",
      description: "",
      is_active: true,
    });

    setEditingDepartmentId(null);
    setShowDepartmentForm(true);
    setShowDesignationForm(false);
  };

  const openEditDepartmentForm = (department) => {
    setError("");
    setSuccess("");

    setDepartmentForm({
      name: department.name || "",
      description: department.description || "",
      is_active: department.is_active !== false,
    });

    setEditingDepartmentId(department.id);
    setShowDepartmentForm(true);
    setShowDesignationForm(false);
  };

  const handleDepartmentSubmit = async (event) => {
    event.preventDefault();

    setError("");
    setSuccess("");

    if (!departmentForm.name.trim()) {
      setError("Please enter a department name.");
      return;
    }

    setOrganizationSaving(true);

    try {
      const url = editingDepartmentId
        ? `${DEPARTMENTS_API}${editingDepartmentId}/`
        : DEPARTMENTS_API;

      const response = await fetch(url, {
        method: editingDepartmentId ? "PATCH" : "POST",
        headers: requestHeaders(),
        body: JSON.stringify({
          name: departmentForm.name.trim(),
          description: departmentForm.description.trim(),
          is_active: departmentForm.is_active,
        }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(getErrorMessage(data));
      }

      setSuccess(
        editingDepartmentId
          ? "Department updated successfully."
          : "Department created successfully."
      );

      resetDepartmentForm();
      await loadDepartmentsAndDesignations();
    } catch (err) {
      setError(err.message || "Unable to save department.");
    } finally {
      setOrganizationSaving(false);
    }
  };

  const handleDepartmentStatus = async (department) => {
    const nextStatus = !department.is_active;

    const action = nextStatus ? "activate" : "deactivate";

    const confirmed = window.confirm(
      `Are you sure you want to ${action} the ${department.name} department?`
    );

    if (!confirmed) return;

    setError("");
    setSuccess("");
    setOrganizationActionId(`department-${department.id}`);

    try {
      const response = await fetch(
        `${DEPARTMENTS_API}${department.id}/`,
        {
          method: "PATCH",
          headers: requestHeaders(),
          body: JSON.stringify({
            is_active: nextStatus,
          }),
        }
      );

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(getErrorMessage(data));
      }

      setSuccess(
        `${department.name} department has been ${
          nextStatus ? "activated" : "deactivated"
        }.`
      );

      await loadDepartmentsAndDesignations();
    } catch (err) {
      setError(err.message || `Unable to ${action} department.`);
    } finally {
      setOrganizationActionId(null);
    }
  };

  // =========================================
  // DESIGNATION MANAGEMENT
  // =========================================

  const resetDesignationForm = () => {
    setDesignationForm({
      name: "",
      description: "",
      department: "",
    });

    setEditingDesignationId(null);
    setShowDesignationForm(false);
  };

  const openCreateDesignationForm = (departmentId = "") => {
    setError("");
    setSuccess("");

    setDesignationForm({
      name: "",
      description: "",
      department: departmentId ? String(departmentId) : "",
    });

    setEditingDesignationId(null);
    setShowDesignationForm(true);
    setShowDepartmentForm(false);
  };

  const openEditDesignationForm = (designation) => {
    setError("");
    setSuccess("");

    const departmentId =
      designation.department?.id ??
      designation.department_id ??
      designation.department;

    setDesignationForm({
      name: designation.name || "",
      description: designation.description || "",
      department: departmentId ? String(departmentId) : "",
    });

    setEditingDesignationId(designation.id);
    setShowDesignationForm(true);
    setShowDepartmentForm(false);
  };

  const handleDesignationSubmit = async (event) => {
    event.preventDefault();

    setError("");
    setSuccess("");

    if (!designationForm.name.trim()) {
      setError("Please enter a designation name.");
      return;
    }

    if (!designationForm.department) {
      setError("Please select a department for this designation.");
      return;
    }

    setOrganizationSaving(true);

    try {
      const url = editingDesignationId
        ? `${DESIGNATIONS_API}${editingDesignationId}/`
        : DESIGNATIONS_API;

      const response = await fetch(url, {
        method: editingDesignationId ? "PATCH" : "POST",
        headers: requestHeaders(),
        body: JSON.stringify({
          name: designationForm.name.trim(),
          description: designationForm.description.trim(),
          department: Number(designationForm.department),
        }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(getErrorMessage(data));
      }

      setSuccess(
        editingDesignationId
          ? "Designation updated successfully."
          : "Designation created successfully."
      );

      resetDesignationForm();
      await loadDepartmentsAndDesignations();
    } catch (err) {
      setError(err.message || "Unable to save designation.");
    } finally {
      setOrganizationSaving(false);
    }
  };

  // =========================================
  // DEPARTMENT AND DESIGNATION FILTERS
  // =========================================

  const activeDepartments = useMemo(
    () => departments.filter((item) => item.is_active !== false),
    [departments]
  );

  const filteredDesignations = useMemo(() => {
    return designations.filter((item) => {
      if (!form.department) return true;

      const itemDepartment =
        item.department?.id ??
        item.department_id ??
        item.department;

      return String(itemDepartment) === String(form.department);
    });
  }, [designations, form.department]);

  // =========================================
  // STAFF SEARCH AND FILTERS
  // =========================================

  const filteredStaff = useMemo(() => {
    const search = searchTerm.trim().toLowerCase();

    return staff.filter((member) => {
      const matchesSearch =
        !search ||
        [
          member.name,
          member.email,
          member.employee_id,
          member.phone,
          member.department,
          member.designation,
        ].some((value) =>
          String(value || "").toLowerCase().includes(search)
        );

      const matchesRole =
        roleFilter === "all" || member.role === roleFilter;

      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "active" && member.is_active) ||
        (statusFilter === "inactive" && !member.is_active);

      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [staff, searchTerm, roleFilter, statusFilter]);

  // =========================================
  // STAFF STATISTICS
  // =========================================

  const totalStaff = staff.length;

  const managerCount = staff.filter(
    (member) => member.role === "support_manager"
  ).length;

  const agentCount = staff.filter(
    (member) => member.role === "support_agent"
  ).length;


  const activeCount = staff.filter(
    (member) => member.is_active
  ).length;

  const inactiveCount = totalStaff - activeCount;



  // =========================================
  // FORM FIELD UPDATES
  // =========================================

  const updateField = (event) => {
    const { name, value } = event.target;

    setForm((previous) => ({
      ...previous,
      [name]: value,
      ...(name === "department" ? { designation: "" } : {}),
    }));
  };

  // =========================================
  // PERMISSION MANAGEMENT
  // =========================================

  const handlePermissionChange = (module, action, checked) => {
    setForm((previous) => {
      const currentActions = previous.permissions?.[module] || [];

      let updatedActions;

      if (action === "manage") {
        // Manage grants every action for this module.
        updatedActions = checked ? ["manage"] : [];
      } else {
        // Selecting individual permissions removes Manage.
        updatedActions = currentActions.filter(
          (item) => item !== "manage"
        );

        if (checked) {
          updatedActions = [...updatedActions, action];
        } else {
          updatedActions = updatedActions.filter(
            (item) => item !== action
          );
        }
      }

      return {
        ...previous,
        permissions: {
          ...previous.permissions,
          [module]: updatedActions,
        },
      };
    });
  };

  const selectAllModulePermissions = (module) => {
    setForm((previous) => ({
      ...previous,
      permissions: {
        ...previous.permissions,
        [module]: ["manage"],
      },
    }));
  };

  const clearModulePermissions = (module) => {
    setForm((previous) => ({
      ...previous,
      permissions: {
        ...previous.permissions,
        [module]: [],
      },
    }));
  };

  const selectAllPermissions = () => {
    const allPermissions = {};

    STAFF_PERMISSION_MODULES.forEach((module) => {
      allPermissions[module.key] = module.actions.includes("manage")
        ? ["manage"]
        : [...module.actions];
    });

    setForm((previous) => ({
      ...previous,
      permissions: allPermissions,
    }));
  };

  const clearAllPermissions = () => {
    const clearedPermissions = {};

    STAFF_PERMISSION_MODULES.forEach((module) => {
      clearedPermissions[module.key] = [];
    });

    setForm((previous) => ({
      ...previous,
      permissions: clearedPermissions,
    }));
  };

  // =========================================
  // RESET FORM
  // =========================================

  const resetForm = () => {
    setForm(getEmptyForm());
    setEditingId(null);
    setShowForm(false);
  };

  // =========================================
  // CREATE STAFF FORM
  // =========================================


const openCreateForm = () => {
  setError("");
  setSuccess("");

  setForm(getEmptyForm());
  setEditingId(null);
  setShowForm(true);

  // Scroll to the staff form after it renders
  setTimeout(() => {
    document
      .querySelector(".admin-staff-form-section")
      ?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
  }, 150);
};


  // =========================================
  // EDIT STAFF FORM
  // =========================================

  const openEditForm = (member) => {
    setError("");
    setSuccess("");

    const departmentValue =
      member.department?.id ?? member.department;

    const departmentMatch = departments.find(
      (item) =>
        String(item.id) === String(departmentValue) ||
        item.name === member.department
    );

    const departmentId = departmentMatch?.id || "";

    const designationValue =
      member.designation?.id ?? member.designation;

    const designationMatch = designations.find(
      (item) =>
        String(item.id) === String(designationValue) ||
        item.name === member.designation
    );

    setForm({
      name: member.name || "",
      email: member.email || "",
      password: "",
      phone: member.phone || "",
      role: member.role || "support_agent",
      employee_id: member.employee_id || "",
      department: departmentId ? String(departmentId) : "",
      designation: designationMatch?.id
        ? String(designationMatch.id)
        : "",
      joining_date: member.joining_date || "",
      employment_type: member.employment_type || "full_time",
      emergency_contact: member.emergency_contact || "",
      permissions: normalizePermissions(member.permissions),
    });

    setEditingId(member.id);
    setShowForm(true);

    setTimeout(() => {
      document
        .querySelector(".admin-staff-form-section")
        ?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
    }, 100);
  };

  // =========================================
  // SUBMIT STAFF FORM
  // =========================================

  const handleSubmit = async (event) => {
    event.preventDefault();

    setError("");
    setSuccess("");

    if (!form.department || !form.designation) {
      setError(
        "Please select both a department and a designation."
      );
      return;
    }

    if (!editingId && !form.password.trim()) {
      setError(
        "Please enter a password for the new staff account."
      );
      return;
    }

    if (!form.name.trim()) {
      setError("Please enter the employee's full name.");
      return;
    }

    const payload = {
      name: form.name.trim(),
      phone: form.phone.trim(),
      role: form.role,
      employee_id: form.employee_id.trim(),
      department: Number(form.department),
      designation: Number(form.designation),
      joining_date: form.joining_date || null,
      employment_type: form.employment_type,
      emergency_contact: form.emergency_contact.trim(),
      permissions: form.permissions || {},
    };

    if (!editingId) {
      payload.email = form.email.trim().toLowerCase();
      payload.password = form.password;
    }

    setSaving(true);

    try {
      const response = await fetch(
        editingId ? `${STAFF_API}${editingId}/` : STAFF_API,
        {
          method: editingId ? "PATCH" : "POST",
          headers: requestHeaders(),
          body: JSON.stringify(payload),
        }
      );

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(getErrorMessage(data));
      }

      setSuccess(
        editingId
          ? "Staff member updated successfully."
          : "Staff account created successfully."
      );

      resetForm();

      await loadStaff(false);
    } catch (err) {
      setError(err.message || "Unable to save staff details.");
    } finally {
      setSaving(false);
    }
  };

  // =========================================
  // ACTIVATE / DEACTIVATE STAFF
  // =========================================

  const handleToggleStatus = async (member) => {
    const nextStatus = !member.is_active;

    const action = nextStatus ? "activate" : "deactivate";

    const confirmed = window.confirm(
      `Are you sure you want to ${action} ${member.name}'s account?`
    );

    if (!confirmed) return;

    setError("");
    setSuccess("");

    setActionId(member.id);

    try {
      const response = await fetch(`${STAFF_API}${member.id}/`, {
        method: "PATCH",
        headers: requestHeaders(),
        body: JSON.stringify({
          is_active: nextStatus,
        }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(getErrorMessage(data));
      }

      setSuccess(
        `${member.name}'s account has been ${
          nextStatus ? "activated" : "deactivated"
        }.`
      );

      await loadStaff(false);
    } catch (err) {
      setError(
        err.message || `Unable to ${action} staff account.`
      );
    } finally {
      setActionId(null);
    }
  };

  // =========================================
  // RENDER
  // =========================================

  return (
    <div className="admin-staff-page">

      {/* PAGE HEADER */}

      <div className="staff-page-header">
        <div>
          <span className="staff-eyebrow">
            ADMINISTRATION
          </span>

          <h2>Staff Management</h2>

          <p>
            Create and manage FoodSwift staff accounts and
            module-level access permissions.
          </p>
        </div>

        <button
          type="button"
          className="staff-primary-btn"
          onClick={showForm ? resetForm : openCreateForm}
        >
          <span>{showForm ? "×" : "+"}</span>
          {showForm ? "Close Form" : "Add New Staff"}
        </button>
      </div>

      {/* ALERTS */}

      {error && (
        <div className="staff-alert staff-alert-error" role="alert">
          <strong>!</strong>
          <span>{error}</span>

          <button
            type="button"
            onClick={() => setError("")}
          >
            ×
          </button>
        </div>
      )}

      {success && (
        <div
          className="staff-alert staff-alert-success"
          role="status"
        >
          <strong>✓</strong>
          <span>{success}</span>

          <button
            type="button"
            onClick={() => setSuccess("")}
          >
            ×
          </button>
        </div>
      )}

      {/* STAFF STATISTICS */}

      <div className="staff-stats-grid">

        <div className="staff-stat-card">
          <div className="staff-stat-icon staff-stat-orange">
            ST
          </div>

          <div>
            <span>Total Staff</span>
            <strong>{totalStaff}</strong>
            <small>Registered staff accounts</small>
          </div>
        </div>

        <div className="staff-stat-card">
          <div className="staff-stat-icon staff-stat-purple">
            SM
          </div>

          <div>
            <span>Support Managers</span>
            <strong>{managerCount}</strong>
            <small>Manager accounts</small>
          </div>
        </div>

        <div className="staff-stat-card">
          <div className="staff-stat-icon staff-stat-blue">
            SA
          </div>

          <div>
            <span>Support Agents</span>
            <strong>{agentCount}</strong>
            <small>Agent accounts</small>
          </div>
        </div>

        <div className="staff-stat-card">
          <div className="staff-stat-icon staff-stat-green">
            AC
          </div>

          <div>
            <span>Active Accounts</span>
            <strong>{activeCount}</strong>
            <small>{inactiveCount} inactive accounts</small>
          </div>
        </div>


      </div>

      {/* =========================================
          DEPARTMENT AND DESIGNATION MANAGEMENT
      ========================================= */}

      <section className="staff-panel staff-organization-panel">

        {/* SECTION HEADER */}

        <div className="staff-panel-heading">
          <div>
            <h3>Department & Designation Management</h3>
            <p>
              Create departments and organize employee designations
              within each department.
            </p>
          </div>

          <div className="staff-organization-header-actions">
            <button
              type="button"
              className="staff-secondary-btn"
              onClick={() => loadDepartmentsAndDesignations()}
              disabled={optionsLoading}
            >
              {optionsLoading ? "Refreshing..." : "Refresh"}
            </button>

            <button
              type="button"
              className="staff-primary-btn"
              onClick={openCreateDepartmentForm}
            >
              + Add Department
            </button>
          </div>
        </div>

        {/* ALERTS */}

        {/* DEPARTMENT FORM */}

        {showDepartmentForm && (
          <form
            className="staff-organization-form"
            onSubmit={handleDepartmentSubmit}
          >
            <div className="staff-organization-form-heading">
              <h4>
                {editingDepartmentId
                  ? "Edit Department"
                  : "Create New Department"}
              </h4>
              <p>
                Enter the department information below.
              </p>
            </div>

            <div className="staff-organization-form-grid">
              <div className="staff-field">
                <label>Department Name *</label>
                <input
                  type="text"
                  value={departmentForm.name}
                  onChange={(e) =>
                    setDepartmentForm((prev) => ({
                      ...prev,
                      name: e.target.value,
                    }))
                  }
                  placeholder="e.g. Human Resources"
                  required
                />
              </div>

              <div className="staff-field staff-organization-description">
                <label>Description</label>
                <textarea
                  value={departmentForm.description}
                  onChange={(e) =>
                    setDepartmentForm((prev) => ({
                      ...prev,
                      description: e.target.value,
                    }))
                  }
                  placeholder="Enter department description"
                  rows={3}
                />
              </div>

              {editingDepartmentId && (
                <label className="staff-organization-status-control">
                  <input
                    type="checkbox"
                    checked={departmentForm.is_active}
                    onChange={(e) =>
                      setDepartmentForm((prev) => ({
                        ...prev,
                        is_active: e.target.checked,
                      }))
                    }
                  />
                  <span>Department is active</span>
                </label>
              )}
            </div>

            <div className="staff-form-actions">
              <button
                type="button"
                className="staff-secondary-btn"
                onClick={resetDepartmentForm}
                disabled={organizationSaving}
              >
                Cancel
              </button>

              <button
                type="submit"
                className="staff-primary-btn"
                disabled={organizationSaving}
              >
                {organizationSaving
                  ? "Saving..."
                  : editingDepartmentId
                    ? "Update Department"
                    : "Create Department"}
              </button>
            </div>
          </form>
        )}

        {/* DESIGNATION FORM */}

        {showDesignationForm && (
          <form
            className="staff-organization-form"
            onSubmit={handleDesignationSubmit}
          >
            <div className="staff-organization-form-heading">
              <h4>
                {editingDesignationId
                  ? "Edit Designation"
                  : "Add New Designation"}
              </h4>
              <p>
                Add a designation under the selected department.
              </p>
            </div>

            <div className="staff-organization-form-grid">
              <div className="staff-field">
                <label>Designation Name *</label>
                <input
                  type="text"
                  value={designationForm.name}
                  onChange={(e) =>
                    setDesignationForm((prev) => ({
                      ...prev,
                      name: e.target.value,
                    }))
                  }
                  placeholder="e.g. HR Manager"
                  required
                />
              </div>

              <div className="staff-field">
                <label>Department *</label>
                <select
                  value={designationForm.department}
                  onChange={(e) =>
                    setDesignationForm((prev) => ({
                      ...prev,
                      department: e.target.value,
                    }))
                  }
                  required
                >
                  <option value="">Select Department</option>

                  {activeDepartments.map((department) => (
                    <option
                      key={department.id}
                      value={department.id}
                    >
                      {department.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="staff-field staff-organization-description">
                <label>Description</label>
                <textarea
                  value={designationForm.description}
                  onChange={(e) =>
                    setDesignationForm((prev) => ({
                      ...prev,
                      description: e.target.value,
                    }))
                  }
                  placeholder="Enter designation description"
                  rows={3}
                />
              </div>
            </div>

            <div className="staff-form-actions">
              <button
                type="button"
                className="staff-secondary-btn"
                onClick={resetDesignationForm}
                disabled={organizationSaving}
              >
                Cancel
              </button>

              <button
                type="submit"
                className="staff-primary-btn"
                disabled={
                  organizationSaving ||
                  activeDepartments.length === 0
                }
              >
                {organizationSaving
                  ? "Saving..."
                  : editingDesignationId
                    ? "Update Designation"
                    : "Create Designation"}
              </button>
            </div>
          </form>
        )}

        {/* DEPARTMENT DIRECTORY */}

        <div className="staff-organization-directory">
          <div className="staff-organization-directory-heading">
            <div>
              <h4>Departments</h4>
              <p>
                {departments.length} department
                {departments.length !== 1 ? "s" : ""} configured
              </p>
            </div>
          </div>

          {optionsLoading ? (
            <div className="staff-organization-empty">
              Loading departments and designations...
            </div>
          ) : departments.length === 0 ? (
            <div className="staff-organization-empty">
              <h4>No Departments Found</h4>
              <p>
                Create your first department to organize your staff.
              </p>
              <button
                type="button"
                className="staff-primary-btn"
                onClick={openCreateDepartmentForm}
              >
                + Create First Department
              </button>
            </div>
          ) : (
            <div className="staff-department-list">
              {departments.map((department) => {
                const departmentDesignations = designations.filter(
                  (designation) => {
                    const designationDepartment =
                      designation.department?.id ??
                      designation.department_id ??
                      designation.department;

                    return (
                      String(designationDepartment) ===
                      String(department.id)
                    );
                  }
                );

                return (
                  <div
                    className="staff-department-card"
                    key={department.id}
                  >
                    {/* DEPARTMENT HEADER */}
                    <div className="staff-department-header">
                      <button
                        type="button"
                        className="staff-department-toggle"
                        onClick={() => toggleDepartment(department.id)}
                        aria-expanded={expandedDepartments.includes(department.id)}
                        aria-label={
                          expandedDepartments.includes(department.id)
                            ? `Collapse ${department.name}`
                            : `Expand ${department.name}`
                        }
                      >
                        <span className="staff-department-arrow">
                          {expandedDepartments.includes(department.id) ? "⬆" : "⬇"}
                        </span>

                        <div className="staff-department-info">
                          <div className="staff-department-icon">
                            {getInitials(department.name)}
                          </div>

                          <div>
                            <h4>{department.name}</h4>

                            <p>
                              {department.description || "No description provided"}
                            </p>

                            <span
                              className={`staff-status-badge ${
                                department.is_active !== false
                                  ? "staff-status-active"
                                  : "staff-status-inactive"
                              }`}
                            >
                              {department.is_active !== false ? "Active" : "Inactive"}
                            </span>
                          </div>
                        </div>
                      </button>

                      <div className="staff-department-actions">
                        <button
                          type="button"
                          className="staff-secondary-btn"
                          onClick={() => openEditDepartmentForm(department)}
                          disabled={organizationActionId === `department-${department.id}`}
                        >
                          Edit
                        </button>

                        <button
                          type="button"
                          className="staff-secondary-btn"
                          onClick={() => handleDepartmentStatus(department)}
                          disabled={organizationActionId === `department-${department.id}`}
                        >
                          {organizationActionId === `department-${department.id}`
                            ? "Please wait..."
                            : department.is_active !== false
                              ? "Deactivate"
                              : "Activate"}
                        </button>

                        <button
                          type="button"
                          className="staff-add-designation-btn"
                          onClick={() => {
                            setExpandedDepartments((prev) =>
                              prev.includes(department.id)
                                ? prev
                                : [...prev, department.id]
                            );
                            openCreateDesignationForm(department.id);
                          }}
                          disabled={!department.is_active}
                        >
                          + Add Designation
                        </button>
                      </div>
                    </div>


                    {/* DESIGNATION LIST */}
                  {expandedDepartments.includes(department.id) && (
                    <div className="staff-designation-section">
                      <div className="staff-designation-heading">
                        <h5>Designations</h5>
                        <span>
                          {departmentDesignations.length}
                        </span>
                      </div>

                      {departmentDesignations.length === 0 ? (
                        <div className="staff-no-designations">
                          No designations added to this department yet.
                        </div>
                      ) : (
                        <div className="staff-designation-list">
                          {departmentDesignations.map(
                            (designation) => (
                              <div
                                className="staff-designation-item"
                                key={designation.id}
                              >
                                <div>
                                  <strong>{designation.name}</strong>

                                  <p>
                                    {designation.description ||
                                      "No description provided"}
                                  </p>
                                </div>

                                <button
                                  type="button"
                                  className="staff-secondary-btn"
                                  onClick={() =>
                                    openEditDesignationForm(designation)
                                  }
                                  disabled={organizationSaving}
                                >
                                  Edit
                                </button>
                              </div>
                            )
                          )}
                        </div>
                      )}
                    </div>
                  )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="staff-organization-note">
            <strong>Note:</strong> Deactivating a department prevents
            new staff assignments to it. Existing staff records and
            designations are preserved. Permanent deletion is not
            provided because departments may be linked to staff records.
          </div>
        </div>
      </section>

      {/* STAFF FORM */}

      {showForm && (

        <section className="staff-panel admin-staff-form-section">

          <div className="staff-panel-heading">
            <div>
              <h3>
                {editingId
                  ? "Edit Staff Member"
                  : "Create Staff Account"}
              </h3>

              <p>
                {editingId
                  ? "Update employee information and module permissions."
                  : "Enter employee details and assign module permissions."}
              </p>
            </div>

            <span className="staff-form-tag">
              {editingId ? "EDIT MODE" : "NEW ACCOUNT"}
            </span>
          </div>

          <form onSubmit={handleSubmit}>

            {/* EMPLOYEE INFORMATION */}

            <div className="staff-form-grid">

              <div className="staff-field">
                <label htmlFor="staff-name">
                  Full Name *
                </label>

                <input
                  id="staff-name"
                  name="name"
                  type="text"
                  value={form.name}
                  onChange={updateField}
                  placeholder="Enter full name"
                  required
                />
              </div>

              <div className="staff-field">
                <label htmlFor="staff-email">
                  Email Address *
                </label>

                <input
                  id="staff-email"
                  name="email"
                  type="email"
                  value={form.email}
                  onChange={updateField}
                  placeholder="employee@foodswift.com"
                  disabled={Boolean(editingId)}
                  required
                />
              </div>

              {!editingId && (
                <div className="staff-field">
                  <label htmlFor="staff-password">
                    Temporary Password *
                  </label>

                  <input
                    id="staff-password"
                    name="password"
                    type="password"
                    value={form.password}
                    onChange={updateField}
                    placeholder="Enter initial password"
                    minLength={8}
                    required
                  />
                </div>
              )}

              <div className="staff-field">
                <label htmlFor="staff-phone">
                  Phone Number
                </label>

                <input
                  id="staff-phone"
                  name="phone"
                  type="tel"
                  value={form.phone}
                  onChange={updateField}
                  placeholder="Enter phone number"
                />
              </div>

              <div className="staff-field">
                <label htmlFor="staff-role">
                  Staff Role *
                </label>

                <select
                  id="staff-role"
                  name="role"
                  value={form.role}
                  onChange={updateField}
                  required
                >
                  <option value="staff">Staff</option>
                  <option value="support_agent">
                    Support Agent
                  </option>
                  <option value="support_manager">
                    Support Manager
                  </option>
                </select>
              </div>

              <div className="staff-field">
                <label htmlFor="staff-employee-id">
                  Employee ID *
                </label>

                <input
                  id="staff-employee-id"
                  name="employee_id"
                  type="text"
                  value={form.employee_id}
                  onChange={updateField}
                  placeholder="Example: FS-SA-003"
                  required
                />
              </div>

              <div className="staff-field">
                <label htmlFor="staff-department">
                  Department *
                </label>

                <select
                  id="staff-department"
                  name="department"
                  value={form.department}
                  onChange={updateField}
                  required
                  disabled={optionsLoading}
                >
                  <option value="">
                    Select department
                  </option>

                  {activeDepartments.map((department) => (
                    <option
                      key={department.id}
                      value={department.id}
                    >
                      {department.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="staff-field">
                <label htmlFor="staff-designation">
                  Designation *
                </label>

                <select
                  id="staff-designation"
                  name="designation"
                  value={form.designation}
                  onChange={updateField}
                  required
                  disabled={!form.department || optionsLoading}
                >
                  <option value="">
                    Select designation
                  </option>

                  {filteredDesignations.map((designation) => (
                    <option
                      key={designation.id}
                      value={designation.id}
                    >
                      {designation.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="staff-field">
                <label htmlFor="staff-joining-date">
                  Joining Date *
                </label>

                <input
                  id="staff-joining-date"
                  name="joining_date"
                  type="date"
                  value={form.joining_date}
                  onChange={updateField}
                  required
                />
              </div>

              <div className="staff-field">
                <label htmlFor="staff-employment-type">
                  Employment Type *
                </label>

                <select
                  id="staff-employment-type"
                  name="employment_type"
                  value={form.employment_type}
                  onChange={updateField}
                  required
                >
                  <option value="full_time">Full Time</option>
                  <option value="part_time">Part Time</option>
                  <option value="contract">Contract</option>
                </select>
              </div>

              <div className="staff-field">
                <label htmlFor="staff-emergency-contact">
                  Emergency Contact
                </label>

                <input
                  id="staff-emergency-contact"
                  name="emergency_contact"
                  type="tel"
                  value={form.emergency_contact}
                  onChange={updateField}
                  placeholder="Emergency contact number"
                />
              </div>

            </div>

            {/* MODULE PERMISSIONS */}

            <section className="staff-permissions-section">

              <div className="staff-permissions-heading">

                <div>
                  <span className="staff-eyebrow">
                    ACCESS CONTROL
                  </span>

                  <h3>Module Permissions</h3>

                  <p>
                    Choose the FoodSwift modules this employee
                    can access and the actions they can perform.
                  </p>
                </div>

                <div className="staff-permission-summary">
                  <strong>
                    {getPermissionCount(form.permissions)}
                  </strong>

                  <span>
                    Modules assigned
                  </span>
                </div>

              </div>

              <div className="staff-permission-global-actions">

                <button
                  type="button"
                  onClick={selectAllPermissions}
                >
                  Grant All Modules
                </button>

                <button
                  type="button"
                  onClick={clearAllPermissions}
                >
                  Clear All Permissions
                </button>

              </div>

              <div className="staff-permissions-list">

                {STAFF_PERMISSION_MODULES.map((module) => {
                  const selectedActions =
                    form.permissions?.[module.key] || [];

                  const hasManage =
                    selectedActions.includes("manage");

                  return (
                    <div
                      className="staff-permission-card"
                      key={module.key}
                    >

                      <div className="staff-permission-card-header">

                        <div className="staff-permission-module-info">
                          <h4>{module.label}</h4>

                          <span
                            className={
                              selectedActions.length > 0
                                ? "staff-permission-enabled"
                                : "staff-permission-disabled"
                            }
                          >
                            {hasManage
                              ? "Full access"
                              : selectedActions.length > 0
                                ? `${selectedActions.length} permission(s) selected`
                                : "No access assigned"}
                          </span>
                        </div>

                        <div className="staff-permission-quick-actions">

                          {module.actions.includes("manage") && (
                            <button
                              type="button"
                              onClick={() =>
                                selectAllModulePermissions(module.key)
                              }
                            >
                              Grant All
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              clearModulePermissions(module.key)
                            }
                          >
                            Clear
                          </button>

                        </div>

                      </div>

                      <div className="staff-permission-actions">

                        {module.actions.map((action) => {
                          const checked =
                            selectedActions.includes(action);

                          return (
                            <label
                              className="staff-permission-checkbox"
                              key={action}
                            >

                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={hasManage && action !== "manage"}
                                onChange={(event) =>
                                  handlePermissionChange(
                                    module.key,
                                    action,
                                    event.target.checked
                                  )
                                }
                              />

                              <span>
                                {action.charAt(0).toUpperCase() +
                                  action.slice(1)}
                              </span>

                            </label>
                          );
                        })}

                      </div>

                    </div>
                  );
                })}

              </div>

              <div className="staff-permission-note">
                <strong>Important:</strong>

                <span>
                  Manage grants all available actions for its module.
                  Clearing a module removes all access to that module.
                </span>
              </div>

            </section>

            {/* FORM ACTIONS */}

            <div className="staff-form-actions">

              <button
                type="button"
                className="staff-secondary-btn"
                onClick={resetForm}
                disabled={saving}
              >
                Cancel
              </button>

              <button
                type="submit"
                className="staff-primary-btn"
                disabled={saving || optionsLoading}
              >
                {saving
                  ? "Saving..."
                  : editingId
                    ? "Update Staff"
                    : "Create Staff Account"}
              </button>

            </div>

          </form>
        </section>
      )}

      {/* STAFF DIRECTORY */}

      <section className="staff-panel staff-directory-panel">

        <div className="staff-panel-heading staff-directory-heading">

          <div>
            <h3>Staff Directory</h3>

            <p>
              View, search and manage all support staff accounts.
            </p>
          </div>

          <button
            type="button"
            className="staff-refresh-btn"
            onClick={() => loadStaff()}
            disabled={loading}
          >
            <span>↻</span> Refresh
          </button>

        </div>

        {/* SEARCH AND FILTERS */}

        <div className="staff-filters">

          <div className="staff-search-box">
            <span>⌕</span>

            <input
              type="search"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Search by name, email or employee ID..."
              aria-label="Search staff"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(event) => setRoleFilter(event.target.value)}
            aria-label="Filter by role"
          >
            <option value="all">All Roles</option>
            <option value="staff">Staff</option>
            <option value="support_manager">Support Managers</option>
            <option value="support_agent">Support Agents</option>
          </select>

          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            aria-label="Filter by status"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>

        </div>

        {/* STAFF TABLE */}

        <div className="staff-table-wrapper">

          {loading ? (
            <div className="staff-loading">
              <span className="staff-spinner" />
              <p>Loading staff members...</p>
            </div>

          ) : filteredStaff.length === 0 ? (

            <div className="staff-empty-state">

              <div className="staff-empty-icon">
                ST
              </div>

              <h4>No staff members found</h4>

              <p>
                {staff.length === 0
                  ? "Create your first support staff account to get started."
                  : "Try changing your search or filter settings."}
              </p>

              {staff.length === 0 && (
                <button
                  type="button"
                  className="staff-primary-btn"
                  onClick={openCreateForm}
                >
                  Add New Staff
                </button>
              )}

            </div>

          ) : (

            <table className="staff-table">

              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Employee ID</th>
                  <th>Role</th>
                  <th>Department</th>
                  <th>Designation</th>
                  <th>Permissions</th>
                  <th>Joining Date</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>

                {filteredStaff.map((member) => {
                  const permissionLabels = getPermissionLabels(
                    member.permissions || {}
                  );

                  return (
                    <tr key={member.id}>

                      <td>
                        <div className="staff-employee-cell">

                          <div className="staff-avatar">
                            {getInitials(member.name)}
                          </div>

                          <div>
                            <strong>
                              {member.name || "Unnamed Staff"}
                            </strong>

                            <span>{member.email}</span>
                          </div>

                        </div>
                      </td>

                      <td>
                        <span className="staff-employee-code">
                          {member.employee_id || "—"}
                        </span>
                      </td>

                      <td>
                        <span
                          className={`staff-role-badge ${
                            member.role === "support_manager"
                              ? "staff-role-manager"
                              : member.role === "staff"
                                ? "staff-role-general"
                                : "staff-role-agent"
                          }`}
                        >
                          {formatRole(member.role)}
                        </span>
                      </td>

                      <td>{member.department || "—"}</td>

                      <td>{member.designation || "—"}</td>

                      <td>
                        <div className="staff-directory-permissions">
                          <strong>
                            {permissionLabels.length} modules
                          </strong>

                          <span>
                            {permissionLabels.length > 0
                              ? permissionLabels.join(", ")
                              : "No permissions"}
                          </span>
                        </div>
                      </td>

                      <td>{formatDate(member.joining_date)}</td>

                      <td>
                        <span
                          className={`staff-status-badge ${
                            member.is_active
                              ? "staff-status-active"
                              : "staff-status-inactive"
                          }`}
                        >
                          <span />

                          {member.is_active
                            ? "Active"
                            : "Inactive"}
                        </span>
                      </td>

                      <td>
                        <div className="staff-row-actions">

                          <button
                            type="button"
                            className="staff-edit-btn"
                            onClick={() => openEditForm(member)}
                            disabled={actionId === member.id}
                          >
                            Edit
                          </button>

                          <button
                            type="button"
                            className={`staff-toggle-btn ${
                              member.is_active
                                ? "staff-deactivate-btn"
                                : "staff-activate-btn"
                            }`}
                            onClick={() => handleToggleStatus(member)}
                            disabled={actionId === member.id}
                          >
                            {actionId === member.id
                              ? "Please wait..."
                              : member.is_active
                                ? "Deactivate"
                                : "Activate"}
                          </button>

                        </div>
                      </td>

                    </tr>
                  );
                })}

              </tbody>

            </table>
          )}

        </div>

        {!loading && filteredStaff.length > 0 && (
          <div className="staff-table-footer">
            Showing <strong>{filteredStaff.length}</strong> of{" "}
            <strong>{staff.length}</strong> staff members
          </div>
        )}

      </section>

    </div>
  );
}

export default AdminStaffManagement;
