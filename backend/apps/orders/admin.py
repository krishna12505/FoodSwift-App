
from django.contrib import admin, messages
from django.utils import timezone

from .models import Order, OrderItem, DeliveryEarning


class OrderItemInline(admin.TabularInline):
    model = OrderItem
    extra = 0
    readonly_fields = (
        "item_name",
        "unit_price",
        "quantity",
        "line_total",
    )


@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "customer",
        "restaurant",
        "delivery_partner",
        "total_amount",
        "status",
        "payment_status",
        "created_at",
    )

    list_filter = (
        "status",
        "payment_status",
        "payment_method",
        "created_at",
    )

    search_fields = (
        "id",
        "customer__email",
        "customer__name",
        "restaurant__name",
        "customer_phone",
    )

    readonly_fields = (
        "subtotal",
        "delivery_fee",
        "total_amount",
        "created_at",
        "updated_at",
    )

    inlines = [OrderItemInline]


@admin.register(OrderItem)
class OrderItemAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "order",
        "item_name",
        "unit_price",
        "quantity",
        "line_total",
    )

    search_fields = ("item_name", "order__id")


@admin.action(description="Mark selected pending payouts as paid")
def mark_payouts_as_paid(modeladmin, request, queryset):
    pending_payouts = queryset.filter(
        payout_status=DeliveryEarning.PAYOUT_PENDING
    )

    paid_at = timezone.now()

    updated_count = pending_payouts.update(
        payout_status=DeliveryEarning.PAYOUT_PAID,
        paid_at=paid_at,
    )

    skipped_count = queryset.count() - updated_count

    if updated_count:
        modeladmin.message_user(
            request,
            f"{updated_count} payout(s) successfully marked as paid.",
            level=messages.SUCCESS,
        )

    if skipped_count:
        modeladmin.message_user(
            request,
            f"{skipped_count} payout(s) were skipped because they were "
            "already paid.",
            level=messages.WARNING,
        )

    if not updated_count and not skipped_count:
        modeladmin.message_user(
            request,
            "No payouts were selected.",
            level=messages.INFO,
        )


@admin.register(DeliveryEarning)
class DeliveryEarningAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "order",
        "delivery_partner",
        "delivery_fee",
        "partner_share_percentage",
        "partner_earning",
        "foodswift_share",
        "payout_status",
        "created_at",
        "paid_at",
    )

    list_filter = (
        "payout_status",
        "created_at",
        "paid_at",
    )

    search_fields = (
        "order__id",
        "delivery_partner__email",
    )

    readonly_fields = (
        "order",
        "delivery_partner",
        "delivery_fee",
        "partner_share_percentage",
        "partner_earning",
        "foodswift_share",
        "payout_status",
        "created_at",
        "paid_at",
    )

    actions = [mark_payouts_as_paid]

    ordering = ("-created_at",)
    list_per_page = 25
