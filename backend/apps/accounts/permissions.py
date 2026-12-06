
from rest_framework.permissions import BasePermission, SAFE_METHODS
from apps.accounts.models import StaffProfile


# =========================================
# STAFF MODULE PERMISSION CONFIGURATION
# =========================================

STAFF_MODULE_PERMISSIONS = {
    "dashboard": [
        "view",
    ],

    "users": [
        "view", "create", "edit", "delete", "manage",
    ],

    "orders": [
        "view", "create", "edit", "delete", "manage",
    ],

    "restaurants": [
        "view", "create", "edit", "delete", "manage",
    ],

    "delivery_partners": [
        "view", "create", "edit", "delete", "manage",
    ],

    "menu": [
        "view", "create", "edit", "delete", "manage",
    ],

    "coupons": [
        "view", "create", "edit", "delete", "manage",
    ],

    "reviews": [
        "view", "edit", "delete", "manage",
    ],

    "reports": [
        "view", "manage",
    ],

    "support": [
        "view", "create", "edit", "delete", "manage",
    ],

    "staff_management": [
        "view", "create", "edit", "delete", "manage",
    ],

    "notifications": [
        "view", "manage",
    ],
}


# =========================================
# CUSTOMER PERMISSIONS
# =========================================

class IsCustomer(BasePermission):
    """Allow access only to active customers."""

    def has_permission(self, request, view):
        user = request.user

        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and user.role == "customer"
        )


# =========================================
# RESTAURANT OWNER PERMISSIONS
# =========================================

class IsRestaurantOwner(BasePermission):
    """Allow access only to active restaurant owners."""

    def has_permission(self, request, view):
        user = request.user

        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and user.role == "restaurant_owner"
        )


# =========================================
# DELIVERY PARTNER PERMISSIONS
# =========================================

class IsDeliveryPartner(BasePermission):
    """Allow access only to active and approved delivery partners."""

    message = (
        "Your delivery partner account is not approved yet. "
        "Please contact FoodSwift support."
    )

    def has_permission(self, request, view):
        user = request.user

        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and user.role == "delivery_partner"
            and user.delivery_partner_status == "approved"
        )


# =========================================
# DJANGO ADMIN PERMISSION
# =========================================

class IsFoodSwiftAdmin(BasePermission):
    """Preserve existing Django superuser administrator access."""

    def has_permission(self, request, view):
        user = request.user

        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and user.is_staff
            and user.is_superuser
        )


# =========================================
# FOODSWIFT ROLE-BASED ADMIN PERMISSIONS
# =========================================

class IsSuperAdmin(BasePermission):
    """Allow FoodSwift Super Admins and trusted Django superusers."""

    message = "Only Super Admins can access this resource."

    def has_permission(self, request, view):
        user = request.user

        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and (
                user.role == "admin"
                or (user.is_staff and user.is_superuser)
            )
        )


class IsSupportManager(BasePermission):
    """Allow access only to Support Managers."""

    message = "Only Support Managers can access this resource."

    def has_permission(self, request, view):
        user = request.user

        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and user.role == "support_manager"
        )


class IsSupportAgent(BasePermission):
    """Allow access only to Support Agents."""

    message = "Only Support Agents can access this resource."

    def has_permission(self, request, view):
        user = request.user

        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and user.role == "support_agent"
        )


class IsSupportStaff(BasePermission):
    """Allow access to authorized support department staff."""

    message = "You do not have permission to access the support workspace."

    def has_permission(self, request, view):
        user = request.user

        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and user.role in [
                "admin",
                "support_manager",
                "support_agent",
            ]
        )


class IsSuperAdminOrSupportManager(BasePermission):
    """Allow access to Super Admins and Support Managers."""

    message = (
        "Only Super Admins and Support Managers "
        "can perform this action."
    )

    def has_permission(self, request, view):
        user = request.user

        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and user.role in [
                "admin",
                "support_manager",
            ]
        )


# =========================================
# SUPPORT TICKET PERMISSIONS
# =========================================

class IsAssignedSupportTicket(BasePermission):
    """Allow Support Agents to access only their assigned tickets."""

    message = "You can only access tickets assigned to you."

    def has_permission(self, request, view):
        user = request.user

        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and user.role == "support_agent"
        )

    def has_object_permission(self, request, view, obj):
        return obj.assigned_to_id == request.user.id


# =========================================
# STAFF MODULE PERMISSIONS
# =========================================

class HasStaffModulePermission(BasePermission):
    """
    Enforce module-level permissions assigned by the Super Admin.

    Views must define:
        staff_module = "orders"

    Optional:
        staff_action = "view"

    Supported actions:
        view, create, edit, delete, manage
    """

    message = "You do not have permission to perform this action."

    STAFF_ROLES = {
        "staff",
        "support_manager",
        "support_agent",
    }

    ACTIONS = {
        "view",
        "create",
        "edit",
        "delete",
        "manage",
    }

    METHOD_ACTIONS = {
        "POST": "create",
        "PUT": "edit",
        "PATCH": "edit",
        "DELETE": "delete",
    }

    def get_action(self, request, view):
        explicit_action = getattr(view, "staff_action", None)

        if explicit_action:
            return explicit_action

        if request.method in SAFE_METHODS:
            return "view"

        return self.METHOD_ACTIONS.get(request.method)

    def has_permission(self, request, view):
        user = request.user

        if not user or not user.is_authenticated or not user.is_active:
            return False

        # Super Admin has unrestricted access.
        if (
            user.role == "admin"
            or (user.is_staff and user.is_superuser)
        ):
            return True

        # Reject all non-staff roles.
        if user.role not in self.STAFF_ROLES:
            return False

        # Each staff view must declare its module.
        module = getattr(view, "staff_module", None)

        if module not in STAFF_MODULE_PERMISSIONS:
            return False

        action = self.get_action(request, view)

        if action not in self.ACTIONS:
            return False

        # Retrieve the staff profile.
        try:
            profile = user.staff_profile
        except StaffProfile.DoesNotExist:
            return False

        permissions = profile.permissions or {}

        if not isinstance(permissions, dict):
            return False

        module_permissions = permissions.get(module, [])

        if not isinstance(module_permissions, list):
            return False

        # Validate against the permissions allowed for this module.
        allowed_actions = STAFF_MODULE_PERMISSIONS[module]

        if not all(
            permission in allowed_actions
            for permission in module_permissions
        ):
            return False

        # Manage grants every action in this module.
        if "manage" in module_permissions:
            return True

        return action in module_permissions


class IsSuperAdminOrStaffModulePermission(HasStaffModulePermission):
    """
    Allow unrestricted access to Super Admins.

    Allow staff only when they have the required
    module and action permission.

    Deny customers, restaurant owners and delivery partners.
    """

    message = "You do not have permission to access this module."

    def has_permission(self, request, view):
        user = request.user

        if not user or not user.is_authenticated or not user.is_active:
            return False

        # Super Admin has unrestricted access.
        if (
            user.role == "admin"
            or (user.is_staff and user.is_superuser)
        ):
            return True

        # Only assigned staff roles are permitted.
        if user.role not in self.STAFF_ROLES:
            return False

        return super().has_permission(request, view)
