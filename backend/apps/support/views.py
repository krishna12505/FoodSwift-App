
from django.db.models import Q
from django.utils import timezone

from rest_framework import generics, permissions
from rest_framework.exceptions import PermissionDenied

from apps.accounts.permissions import (
    IsCustomer,
    IsSuperAdminOrStaffModulePermission,
)

from .models import (
    FAQ,
    SupportTicket,
    TicketMessage,
    SupportTicketNote,
)

from .serializers import (
    FAQSerializer,
    SupportTicketSerializer,
    AdminSupportTicketSerializer,
    TicketMessageSerializer,
    SupportTicketNoteSerializer,
)

class IsCustomerOrSupportModulePermission(permissions.BasePermission):
    """
    Customers can access their own support tickets.
    Support staff must have the required support module permission.
    """

    message = "You do not have permission to access support."

    def has_permission(self, request, view):
        user = request.user

        if not user or not user.is_authenticated or not user.is_active:
            return False

        if user.role == "customer":
            return True

        if user.role not in [
            "admin",
            "support_manager",
            "support_agent",
        ]:
            return False

        return IsSuperAdminOrStaffModulePermission().has_permission(
            request, view
        )

# -----------------------------------------
# FAQ
# -----------------------------------------

class FAQListView(generics.ListAPIView):
    serializer_class = FAQSerializer
    permission_classes = [permissions.AllowAny]

    def get_queryset(self):
        queryset = FAQ.objects.filter(is_active=True)

        category = self.request.query_params.get("category")
        search = self.request.query_params.get("search")

        if category:
            queryset = queryset.filter(category=category)

        if search:
            queryset = queryset.filter(
                Q(question__icontains=search)
                | Q(answer__icontains=search)
            )

        return queryset


# -----------------------------------------
# CUSTOMER TICKETS
# -----------------------------------------

class CustomerTicketListCreateView(generics.ListCreateAPIView):
    serializer_class = SupportTicketSerializer
    permission_classes = [IsCustomer]

    def get_queryset(self):
        return (
            SupportTicket.objects
            .filter(customer=self.request.user)
            .select_related("customer", "order")
            .prefetch_related("messages__sender")
            .order_by("-created_at")
        )

    def perform_create(self, serializer):
        serializer.save(customer=self.request.user)


class CustomerTicketDetailView(generics.RetrieveAPIView):
    serializer_class = SupportTicketSerializer
    permission_classes = [IsCustomer]

    def get_queryset(self):
        return (
            SupportTicket.objects
            .filter(customer=self.request.user)
            .select_related("customer", "order")
            .prefetch_related("messages__sender")
        )


# -----------------------------------------
# SUPPORT TEAM TICKET ACCESS
# -----------------------------------------

class AdminTicketListView(generics.ListAPIView):
    """
    Super Admin and Support Manager:
        Can view all tickets.

    Support Agent:
        Can view only assigned tickets.
    """

    serializer_class = AdminSupportTicketSerializer
    permission_classes = [IsSuperAdminOrStaffModulePermission]
    staff_module = "support"

    def get_queryset(self):
        user = self.request.user

        queryset = SupportTicket.objects.select_related(
            "customer",
            "order",
            "assigned_to",
            "assigned_by",
        ).prefetch_related(
            "messages__sender",
        )

        if user.role == "support_agent":
            queryset = queryset.filter(assigned_to=user)

        status = self.request.query_params.get("status")
        category = self.request.query_params.get("category")
        priority = self.request.query_params.get("priority")
        search = self.request.query_params.get("search")
        assigned_to = self.request.query_params.get("assigned_to")

        if status:
            queryset = queryset.filter(status=status)

        if category:
            queryset = queryset.filter(category=category)

        if priority:
            queryset = queryset.filter(priority=priority)

        if assigned_to and user.role in ["admin", "support_manager"]:
            queryset = queryset.filter(assigned_to_id=assigned_to)

        if search:
            queryset = queryset.filter(
                Q(subject__icontains=search)
                | Q(description__icontains=search)
                | Q(customer__name__icontains=search)
                | Q(customer__email__icontains=search)
            )

        return queryset.order_by("-created_at")


class AdminTicketDetailView(generics.RetrieveUpdateAPIView):
    """
    Super Admin and Support Manager:
        Can retrieve and update any ticket.

    Support Agent:
        Can retrieve and update only assigned tickets.
    """

    serializer_class = AdminSupportTicketSerializer
    permission_classes = [IsSuperAdminOrStaffModulePermission]
    staff_module = "support"

    def get_queryset(self):
        user = self.request.user

        queryset = SupportTicket.objects.select_related(
            "customer",
            "order",
            "assigned_to",
            "assigned_by",
        ).prefetch_related(
            "messages__sender",
        )

        if user.role == "support_agent":
            queryset = queryset.filter(assigned_to=user)

        return queryset

    def perform_update(self, serializer):
        user = self.request.user
        ticket = serializer.instance

        old_assigned_to_id = ticket.assigned_to_id
        new_assigned_to = serializer.validated_data.get(
            "assigned_to",
            ticket.assigned_to,
        )

        # Agents cannot assign or reassign tickets.
        if (
            user.role == "support_agent"
            and "assigned_to" in serializer.validated_data
        ):
            raise PermissionDenied(
                "Support Agents cannot assign or reassign tickets."
            )

        # Only Super Admin and Support Manager can assign agents.
        if (
            "assigned_to" in serializer.validated_data
            and user.role not in ["admin", "support_manager"]
        ):
            raise PermissionDenied(
                "Only Super Admins and Support Managers can assign tickets."
            )

        if new_assigned_to:
            if (
                not new_assigned_to.is_active
                or new_assigned_to.role != "support_agent"
            ):
                raise PermissionDenied(
                    "Tickets can only be assigned to active Support Agents."
                )

        if new_assigned_to and new_assigned_to.id != old_assigned_to_id:
            serializer.save(
                assigned_by=user,
                assigned_at=timezone.now(),
            )

        elif (
            "assigned_to" in serializer.validated_data
            and new_assigned_to is None
            and old_assigned_to_id is not None
        ):
            serializer.save(
                assigned_by=user,
                assigned_at=None,
            )

        else:
            serializer.save()


# -----------------------------------------
# CUSTOMER AND STAFF MESSAGES
# -----------------------------------------

class TicketMessageListCreateView(generics.ListCreateAPIView):
    """
    Customers can read and send messages on their own tickets.

    Support staff can read and respond to tickets they are
    authorized to access.

    Internal notes are never included here.
    """

    serializer_class = TicketMessageSerializer
    permission_classes = [IsCustomerOrSupportModulePermission]
    staff_module = "support"

    def get_queryset(self):
        user = self.request.user

        queryset = TicketMessage.objects.filter(
            ticket_id=self.kwargs["ticket_id"]
        ).select_related(
            "sender",
            "ticket",
        )

        if user.role == "customer":
            return queryset.filter(ticket__customer=user)

        if user.role in ["admin", "support_manager"]:
            return queryset

        if user.role == "support_agent":
            return queryset.filter(ticket__assigned_to=user)

        return queryset.none()

    def perform_create(self, serializer):
        user = self.request.user

        if user.role not in [
            "customer",
            "admin",
            "support_manager",
            "support_agent",
        ]:
            raise PermissionDenied(
                "You are not allowed to send support messages."
            )

        ticket = SupportTicket.objects.filter(
            pk=self.kwargs["ticket_id"]
        ).first()

        if ticket is None:
            from rest_framework.exceptions import NotFound
            raise NotFound("Support ticket not found.")

        # Customers can only reply to their own tickets.
        if user.role == "customer" and ticket.customer_id != user.id:
            raise PermissionDenied(
                "You can only reply to your own support tickets."
            )

        # Agents can only reply to tickets assigned to them.
        if (
            user.role == "support_agent"
            and ticket.assigned_to_id != user.id
        ):
            raise PermissionDenied(
                "You can only reply to tickets assigned to you."
            )

        serializer.save(
            ticket=ticket,
            sender=user,
        )

        # Record the first response from support staff.
        if (
            user.role in ["admin", "support_manager", "support_agent"]
            and ticket.first_response_at is None
        ):
            ticket.first_response_at = timezone.now()
            ticket.save(update_fields=["first_response_at"])


# -----------------------------------------
# PRIVATE INTERNAL NOTES
# -----------------------------------------

class SupportTicketNoteListCreateView(generics.ListCreateAPIView):
    """
    Only Super Admin, Support Manager, and the assigned
    Support Agent can access private internal notes.
    """

    serializer_class = SupportTicketNoteSerializer
    permission_classes = [IsSuperAdminOrStaffModulePermission]
    staff_module = "support"

    def get_queryset(self):
        user = self.request.user

        queryset = SupportTicketNote.objects.filter(
            ticket_id=self.kwargs["ticket_id"]
        ).select_related(
            "author",
            "ticket",
        )

        if user.role == "support_agent":
            queryset = queryset.filter(ticket__assigned_to=user)

        return queryset

    def perform_create(self, serializer):
        user = self.request.user

        ticket = SupportTicket.objects.filter(
            pk=self.kwargs["ticket_id"]
        ).first()

        if ticket is None:
            from rest_framework.exceptions import NotFound
            raise NotFound("Support ticket not found.")

        if (
            user.role == "support_agent"
            and ticket.assigned_to_id != user.id
        ):
            raise PermissionDenied(
                "You can only add notes to tickets assigned to you."
            )

        serializer.save(
            ticket=ticket,
            author=user,
        )
