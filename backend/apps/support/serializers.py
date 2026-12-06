
from django.utils import timezone
from rest_framework import serializers

from .models import (
    FAQ,
    SupportTicket,
    TicketMessage,
    SupportTicketNote,
)


class FAQSerializer(serializers.ModelSerializer):
    category_display = serializers.CharField(
        source="get_category_display",
        read_only=True,
    )

    class Meta:
        model = FAQ
        fields = [
            "id",
            "question",
            "answer",
            "category",
            "category_display",
        ]


class TicketMessageSerializer(serializers.ModelSerializer):
    sender_name = serializers.CharField(
        source="sender.name",
        read_only=True,
        default=None,
    )

    sender_role = serializers.CharField(
        source="sender.role",
        read_only=True,
        default=None,
    )

    class Meta:
        model = TicketMessage
        fields = [
            "id",
            "sender",
            "sender_name",
            "sender_role",
            "message",
            "created_at",
        ]

        read_only_fields = [
            "id",
            "sender",
            "sender_name",
            "sender_role",
            "created_at",
        ]

    def validate_message(self, value):
        if not value.strip():
            raise serializers.ValidationError(
                "Message cannot be empty."
            )

        return value.strip()


class SupportTicketSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(
        source="customer.name",
        read_only=True,
    )

    order_id = serializers.IntegerField(
        source="order.id",
        read_only=True,
        allow_null=True,
    )

    status_display = serializers.CharField(
        source="get_status_display",
        read_only=True,
    )

    category_display = serializers.CharField(
        source="get_category_display",
        read_only=True,
    )

    priority_display = serializers.CharField(
        source="get_priority_display",
        read_only=True,
    )

    messages = TicketMessageSerializer(
        many=True,
        read_only=True,
    )

    class Meta:
        model = SupportTicket
        fields = [
            "id",
            "customer_name",
            "order",
            "order_id",
            "category",
            "category_display",
            "subject",
            "description",
            "image",
            "status",
            "status_display",
            "priority",
            "priority_display",
            "admin_response",
            "messages",
            "resolved_at",
            "created_at",
            "updated_at",
        ]

        read_only_fields = [
            "id",
            "customer_name",
            "order_id",
            "status",
            "status_display",
            "priority",
            "priority_display",
            "admin_response",
            "messages",
            "resolved_at",
            "created_at",
            "updated_at",
        ]

        extra_kwargs = {
            "order": {
                "required": False,
                "allow_null": True,
            }
        }

    def validate_order(self, order):
        request = self.context.get("request")

        # General support tickets do not require an order.
        if order is None:
            return None

        # Validate order ownership.
        if request and request.user.is_authenticated:
            if order.customer_id != request.user.id:
                raise serializers.ValidationError(
                    "You can only submit complaints for your own orders."
                )

        return order

    def create(self, validated_data):
        request = self.context.get("request")

        if request and request.user.is_authenticated:
            validated_data["customer"] = request.user

        return super().create(validated_data)


class AdminSupportTicketSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(
        source="customer.name",
        read_only=True,
    )

    customer_email = serializers.EmailField(
        source="customer.email",
        read_only=True,
    )

    assigned_to_name = serializers.CharField(
        source="assigned_to.name",
        read_only=True,
        default=None,
    )

    assigned_by_name = serializers.CharField(
        source="assigned_by.name",
        read_only=True,
        default=None,
    )

    status_display = serializers.CharField(
        source="get_status_display",
        read_only=True,
    )

    category_display = serializers.CharField(
        source="get_category_display",
        read_only=True,
    )

    priority_display = serializers.CharField(
        source="get_priority_display",
        read_only=True,
    )

    messages = TicketMessageSerializer(
        many=True,
        read_only=True,
    )

    class Meta:
        model = SupportTicket
        fields = [
            "id",
            "customer_name",
            "customer_email",
            "order",
            "category",
            "category_display",
            "subject",
            "description",
            "image",
            "status",
            "status_display",
            "priority",
            "priority_display",
            "assigned_to",
            "assigned_to_name",
            "assigned_by",
            "assigned_by_name",
            "assigned_at",
            "first_response_at",
            "messages",
            "admin_response",
            "resolved_at",
            "created_at",
            "updated_at",
        ]

        read_only_fields = [
            "id",
            "customer_name",
            "customer_email",
            "order",
            "category",
            "subject",
            "description",
            "image",
            "assigned_by",
            "assigned_at",
            "first_response_at",
            "messages",
            "resolved_at",
            "created_at",
            "updated_at",
        ]

    def update(self, instance, validated_data):
        previous_status = instance.status

        new_status = validated_data.get(
            "status",
            previous_status,
        )

        # Clear an outdated resolution response when reopening a ticket.
        if (
            previous_status == SupportTicket.Status.RESOLVED
            and new_status != SupportTicket.Status.RESOLVED
        ):
            instance.admin_response = ""

        # Set resolution timestamp when resolving a ticket.
        if new_status == SupportTicket.Status.RESOLVED:
            if previous_status != SupportTicket.Status.RESOLVED:
                instance.resolved_at = timezone.now()
        else:
            instance.resolved_at = None

        return super().update(instance, validated_data)


class SupportTicketNoteSerializer(serializers.ModelSerializer):
    author_name = serializers.CharField(
        source="author.name",
        read_only=True,
        default=None,
    )

    author_role = serializers.CharField(
        source="author.role",
        read_only=True,
        default=None,
    )

    class Meta:
        model = SupportTicketNote
        fields = [
            "id",
            "ticket",
            "author",
            "author_name",
            "author_role",
            "note",
            "created_at",
        ]

        read_only_fields = [
            "id",
            "ticket",
            "author",
            "author_name",
            "author_role",
            "created_at",
        ]

    def validate_note(self, value):
        if not value.strip():
            raise serializers.ValidationError(
                "Internal note cannot be empty."
            )

        return value.strip()
