
from django.contrib import admin

from .models import FAQ, SupportTicket


@admin.register(FAQ)
class FAQAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "question",
        "category",
        "is_active",
        "display_order",
        "created_at",
    )

    list_filter = ("category", "is_active")
    search_fields = ("question", "answer")
    list_editable = ("is_active", "display_order")
    ordering = ("display_order", "-created_at")


@admin.register(SupportTicket)
class SupportTicketAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "customer",
        "category",
        "subject",
        "status",
        "created_at",
    )

    list_filter = ("status", "category", "created_at")
    search_fields = (
        "customer__email",
        "customer__name",
        "subject",
        "description",
    )

    readonly_fields = (
        "customer",
        "order",
        "category",
        "subject",
        "description",
        "image",
        "created_at",
        "updated_at",
    )

    ordering = ("-created_at",)
