
from django.urls import path

from .views import (
    FAQListView,
    CustomerTicketListCreateView,
    CustomerTicketDetailView,
    AdminTicketListView,
    AdminTicketDetailView,
    TicketMessageListCreateView,
    SupportTicketNoteListCreateView,
)

urlpatterns = [
    # -----------------------------------------
    # CUSTOMER FAQ
    # -----------------------------------------

    path(
        "faqs/",
        FAQListView.as_view(),
        name="support-faqs",
    ),

    # -----------------------------------------
    # CUSTOMER SUPPORT TICKETS
    # -----------------------------------------

    path(
        "tickets/",
        CustomerTicketListCreateView.as_view(),
        name="support-tickets",
    ),

    path(
        "tickets/<int:pk>/",
        CustomerTicketDetailView.as_view(),
        name="support-ticket-detail",
    ),

    # -----------------------------------------
    # CUSTOMER AND STAFF CONVERSATIONS
    # -----------------------------------------

    path(
        "tickets/<int:ticket_id>/messages/",
        TicketMessageListCreateView.as_view(),
        name="support-ticket-messages",
    ),

    # -----------------------------------------
    # PRIVATE INTERNAL STAFF NOTES
    # -----------------------------------------

    path(
        "admin/tickets/<int:ticket_id>/notes/",
        SupportTicketNoteListCreateView.as_view(),
        name="support-ticket-internal-notes",
    ),

    # -----------------------------------------
    # SUPPORT MANAGEMENT
    # -----------------------------------------

    path(
        "admin/tickets/",
        AdminTicketListView.as_view(),
        name="admin-support-tickets",
    ),

    path(
        "admin/tickets/<int:pk>/",
        AdminTicketDetailView.as_view(),
        name="admin-support-ticket-detail",
    ),
]
