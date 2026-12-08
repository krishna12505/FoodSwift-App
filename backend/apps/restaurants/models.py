from django.conf import settings
from django.db import models

class Restaurant(models.Model):

    # Restaurant verification status
    class VerificationStatus(models.TextChoices):
        PENDING = "pending", "Pending Verification"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        NEEDS_INFO = "needs_info", "More Information Required"

    # Restaurant owner
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="restaurants",
        limit_choices_to={"role": "restaurant_owner"},
    )

    # Basic restaurant details
    name = models.CharField(max_length=150)
    description = models.TextField(blank=True)
    cuisine = models.CharField(max_length=100)
    address = models.TextField()
    city = models.CharField(max_length=100, default="Hyderabad")
    image = models.URLField(
        max_length=1000,
        blank=True,
    )
    phone = models.CharField(max_length=15)

    # Business hours
    opening_time = models.TimeField(null=True, blank=True)
    closing_time = models.TimeField(null=True, blank=True)

    # Restaurant availability
    is_open = models.BooleanField(default=True)
    is_active = models.BooleanField(default=True)

    # Admin verification
    verification_status = models.CharField(
        max_length=20,
        choices=VerificationStatus.choices,
        default=VerificationStatus.PENDING,
    )

    verification_notes = models.TextField(blank=True)

    verified_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    onboarding_draft = models.OneToOneField(
        "RestaurantOnboardingDraft",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="restaurant",
    )

    def __str__(self):
        return self.name


class RestaurantOnboardingDraft(models.Model):

    class Status(models.TextChoices):
        IN_PROGRESS = "in_progress", "In Progress"
        SUBMITTED = "submitted", "Submitted"
        NEEDS_INFO = "needs_info", "More Information Required"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="restaurant_onboarding_drafts",
        limit_choices_to={"role": "restaurant_owner"},
    )

    # Stores the information entered across the onboarding steps.
    application_data = models.JSONField(
        default=dict,
        blank=True,
    )

    # SHA-256 hash of the private onboarding access token.
    access_token_hash = models.CharField(
        max_length=64,
        unique=True,
    )

    current_step = models.CharField(
        max_length=50,
        default="basic_info",
    )

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.IN_PROGRESS,
    )

    submitted_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    expires_at = models.DateTimeField()

    created_at = models.DateTimeField(
        auto_now_add=True,
    )

    updated_at = models.DateTimeField(
        auto_now=True,
    )

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["owner", "status"]),
            models.Index(fields=["expires_at"]),
        ]

    def __str__(self):
        return f"{self.owner.email} - {self.status}"
