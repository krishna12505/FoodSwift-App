
from django.conf import settings
from django.db import models


class FAQ(models.Model):

    class Category(models.TextChoices):
        ORDERS = "orders", "Orders"
        PAYMENTS = "payments", "Payments"
        DELIVERY = "delivery", "Delivery"
        CANCELLATION = "cancellation", "Cancellation"
        REFUNDS = "refunds", "Refunds"
        ACCOUNT = "account", "Account"
        RESTAURANTS = "restaurants", "Restaurants"
        GENERAL = "general", "General"

    question = models.CharField(max_length=255)
    answer = models.TextField()

    category = models.CharField(
        max_length=30,
        choices=Category.choices,
        default=Category.GENERAL,
    )

    is_active = models.BooleanField(default=True)
    display_order = models.PositiveIntegerField(default=0)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["display_order", "-created_at"]
        verbose_name = "Frequently Asked Question"
        verbose_name_plural = "Frequently Asked Questions"

    def __str__(self):
        return self.question


class SupportTicket(models.Model):

    class Category(models.TextChoices):
        ORDER_NOT_DELIVERED = (
            "order_not_delivered",
            "Order Not Delivered",
        )
        WRONG_ITEM = "wrong_item", "Wrong Food Item"
        MISSING_ITEM = "missing_item", "Missing Food Item"
        FOOD_QUALITY = "food_quality", "Food Quality Issue"
        PAYMENT = "payment", "Payment Issue"
        REFUND = "refund", "Refund Issue"
        DELIVERY_PARTNER = (
            "delivery_partner",
            "Delivery Partner Issue",
        )
        RESTAURANT = "restaurant", "Restaurant Issue"
        ACCOUNT = "account", "Account Issue"
        OTHER = "other", "Other"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        IN_PROGRESS = "in_progress", "In Progress"
        RESOLVED = "resolved", "Resolved"
        REJECTED = "rejected", "Rejected"

    class Priority(models.TextChoices):
        LOW = "low", "Low"
        MEDIUM = "medium", "Medium"
        HIGH = "high", "High"
        URGENT = "urgent", "Urgent"

    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="support_tickets",
        limit_choices_to={"role": "customer"},
    )

    order = models.ForeignKey(
        "orders.Order",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="support_tickets",
    )

    category = models.CharField(
        max_length=30,
        choices=Category.choices,
    )

    subject = models.CharField(max_length=200)
    description = models.TextField()

    image = models.ImageField(
        upload_to="support/complaints/",
        null=True,
        blank=True,
    )

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
    )

    # Ticket priority
    priority = models.CharField(
        max_length=10,
        choices=Priority.choices,
        default=Priority.MEDIUM,
    )

    # Agent assignment
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_support_tickets",
        limit_choices_to={"role": "support_agent"},
    )

    assigned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="support_tickets_assigned",
    )

    assigned_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    # First customer-facing response tracking
    first_response_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    # Retained for compatibility with existing admin APIs
    admin_response = models.TextField(blank=True)

    resolved_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        verbose_name = "Support Ticket"
        verbose_name_plural = "Support Tickets"
        indexes = [
            models.Index(fields=["status", "priority"]),
            models.Index(fields=["assigned_to", "status"]),
            models.Index(fields=["created_at"]),
        ]

    def __str__(self):
        return (
            f"Ticket #{self.pk} - "
            f"{self.customer.email} - "
            f"{self.get_status_display()}"
        )


class TicketMessage(models.Model):
    """
    Customer-visible conversation messages.
    Internal notes must never be stored here.
    """

    ticket = models.ForeignKey(
        SupportTicket,
        on_delete=models.CASCADE,
        related_name="messages",
    )

    sender = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="support_ticket_messages",
    )

    message = models.TextField()

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]
        verbose_name = "Support Ticket Message"
        verbose_name_plural = "Support Ticket Messages"

    def __str__(self):
        return f"Message for Ticket #{self.ticket_id}"


class SupportTicketNote(models.Model):
    """
    Private notes for Super Admin, Support Manager,
    and Support Agents. Never expose these to customers.
    """

    ticket = models.ForeignKey(
        SupportTicket,
        on_delete=models.CASCADE,
        related_name="internal_notes",
    )

    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="support_ticket_notes",
    )

    note = models.TextField()

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]
        verbose_name = "Support Ticket Internal Note"
        verbose_name_plural = "Support Ticket Internal Notes"

    def __str__(self):
        return f"Internal Note for Ticket #{self.ticket_id}"
