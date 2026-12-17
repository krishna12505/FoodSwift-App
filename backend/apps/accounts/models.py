
from django.contrib.auth.models import AbstractUser
from django.db import models
from .encryption import (
    encrypt_sensitive_value,
    decrypt_sensitive_value,
    mask_sensitive_value,
)

class Account(AbstractUser):

    class Role(models.TextChoices):
        CUSTOMER = "customer", "Customer"
        RESTAURANT_OWNER = "restaurant_owner", "Restaurant Owner"
        DELIVERY_PARTNER = "delivery_partner", "Delivery Partner"

        # FoodSwift Administration
        ADMIN = "admin", "Super Admin"
        STAFF = "staff", "Staff"
        SUPPORT_MANAGER = "support_manager", "Support Manager"
        SUPPORT_AGENT = "support_agent", "Support Agent"

    class DeliveryPartnerStatus(models.TextChoices):
        PENDING = "pending", "Pending Approval"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    name = models.CharField(max_length=100)
    email = models.EmailField(unique=True)

    phone = models.CharField(
        max_length=15,
        blank=True,
    )

    role = models.CharField(
        max_length=30,
        choices=Role.choices,
        default=Role.CUSTOMER,
    )

    delivery_partner_status = models.CharField(
        max_length=20,
        choices=DeliveryPartnerStatus.choices,
        default=DeliveryPartnerStatus.PENDING,
    )

    def __str__(self):
        return self.email


class RegistrationDraft(models.Model):
    """
    Temporarily stores registration details until email OTP verification.
    The password is stored as a hash, never as plain text.
    """

    class RegistrationRole(models.TextChoices):
        CUSTOMER = "customer", "Customer"
        RESTAURANT_OWNER = "restaurant_owner", "Restaurant Owner"
        DELIVERY_PARTNER = "delivery_partner", "Delivery Partner"

    name = models.CharField(max_length=100)
    email = models.EmailField()
    phone = models.CharField(max_length=15, blank=True)

    password_hash = models.CharField(max_length=256)

    role = models.CharField(
        max_length=30,
        choices=RegistrationRole.choices,
    )

    email_verified = models.BooleanField(default=False)

    expires_at = models.DateTimeField()

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["email", "role"]),
            models.Index(fields=["expires_at"]),
        ]

    def __str__(self):
        return f"{self.email} - {self.role}"


class EmailOTPVerification(models.Model):
    """
    Stores a hashed email OTP linked to a registration draft.
    """

    registration = models.ForeignKey(
        RegistrationDraft,
        on_delete=models.CASCADE,
        related_name="email_otps",
    )

    otp_hash = models.CharField(max_length=256)

    expires_at = models.DateTimeField()

    attempts = models.PositiveSmallIntegerField(default=0)

    is_verified = models.BooleanField(default=False)

    last_sent_at = models.DateTimeField(auto_now_add=True)

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["registration", "is_verified"]),
            models.Index(fields=["expires_at"]),
        ]

    def __str__(self):
        return f"Email OTP - {self.registration.email}"


class SavedAddress(models.Model):

    class AddressType(models.TextChoices):
        HOME = "home", "Home"
        WORK = "work", "Work"
        OTHER = "other", "Other"

    customer = models.ForeignKey(
        Account,
        on_delete=models.CASCADE,
        related_name="saved_addresses",
    )

    label = models.CharField(
        max_length=10,
        choices=AddressType.choices,
        default=AddressType.HOME,
    )

    recipient_name = models.CharField(max_length=100)
    phone = models.CharField(max_length=15)

    address_line = models.CharField(max_length=255)
    landmark = models.CharField(max_length=255, blank=True)
    city = models.CharField(max_length=100)
    state = models.CharField(max_length=100, default="Telangana")
    postal_code = models.CharField(max_length=10)

    is_default = models.BooleanField(default=False)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-is_default", "-created_at"]

    def __str__(self):
        return f"{self.get_label_display()} - {self.customer.email}"


class Department(models.Model):
    name = models.CharField(max_length=100, unique=True)
    description = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class Designation(models.Model):
    department = models.ForeignKey(
        Department,
        on_delete=models.PROTECT,
        related_name="designations",
    )

    name = models.CharField(max_length=100)
    description = models.TextField(blank=True)

    class Meta:
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["department", "name"],
                name="unique_designation_per_department",
            )
        ]

    def __str__(self):
        return f"{self.name} - {self.department.name}"


class StaffProfile(models.Model):

    class EmploymentType(models.TextChoices):
        FULL_TIME = "full_time", "Full Time"
        PART_TIME = "part_time", "Part Time"
        CONTRACT = "contract", "Contract"

    account = models.OneToOneField(
        Account,
        on_delete=models.CASCADE,
        related_name="staff_profile",
    )

    employee_id = models.CharField(
        max_length=20,
        unique=True,
    )

    department = models.ForeignKey(
        Department,
        on_delete=models.PROTECT,
        related_name="staff_members",
    )

    designation = models.ForeignKey(
        Designation,
        on_delete=models.PROTECT,
        related_name="staff_members",
    )

    joining_date = models.DateField(
        null=True,
        blank=True,
    )

    employment_type = models.CharField(
        max_length=20,
        choices=EmploymentType.choices,
        default=EmploymentType.FULL_TIME,
    )

    emergency_contact = models.CharField(
        max_length=15,
        blank=True,
    )

    # -----------------------------------------
    # STAFF MODULE PERMISSIONS
    # Assigned and managed by Super Admin
    # -----------------------------------------

    permissions = models.JSONField(
        default=dict,
        blank=True,
        help_text="Module-level permissions assigned by the Super Admin."
    )

    created_by = models.ForeignKey(
        Account,
        on_delete=models.SET_NULL,
        null=True,
        related_name="created_staff_members",
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.employee_id} - {self.account.name}"


class DeliveryPartnerOnboardingDraft(models.Model):

    class Status(models.TextChoices):
        IN_PROGRESS = "in_progress", "In Progress"
        SUBMITTED = "submitted", "Submitted"
        NEEDS_INFO = "needs_info", "Additional Information Required"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    account = models.OneToOneField(
        Account,
        on_delete=models.CASCADE,
        related_name="delivery_partner_onboarding",
        limit_choices_to={"role": Account.Role.DELIVERY_PARTNER},
    )

    # Store only non-sensitive application information here.
    # Never put PAN or bank account numbers in this JSON field.
    application_data = models.JSONField(
        default=dict,
        blank=True,
    )

    access_token_hash = models.CharField(
        max_length=64,
        unique=True,
    )

    current_step = models.CharField(
        max_length=50,
        default="personal_details",
    )

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.IN_PROGRESS,
    )

    admin_notes = models.TextField(blank=True)

    submitted_at = models.DateTimeField(
        null=True,
        blank=True,
    )

    expires_at = models.DateTimeField()

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["status"]),
            models.Index(fields=["expires_at"]),
        ]

    def __str__(self):
        return f"Delivery onboarding - {self.account.email}"


class DeliveryPartnerProfile(models.Model):

    account = models.OneToOneField(
        Account,
        on_delete=models.CASCADE,
        related_name="delivery_partner_profile",
        limit_choices_to={"role": Account.Role.DELIVERY_PARTNER},
    )

    # Personal details
    date_of_birth = models.DateField(
        null=True,
        blank=True,
    )

    gender = models.CharField(
        max_length=20,
        blank=True,
    )

    emergency_contact = models.CharField(
        max_length=15,
        blank=True,
    )

    # Address details
    address_line = models.CharField(
        max_length=255,
        blank=True,
    )

    landmark = models.CharField(
        max_length=255,
        blank=True,
    )

    city = models.CharField(
        max_length=100,
        blank=True,
    )

    state = models.CharField(
        max_length=100,
        blank=True,
    )

    postal_code = models.CharField(
        max_length=10,
        blank=True,
    )

    # PAN is encrypted before saving.
    pan_encrypted = models.TextField(
        blank=True,
    )

    # Bank details
    account_holder_name = models.CharField(
        max_length=150,
        blank=True,
    )

    bank_name = models.CharField(
        max_length=150,
        blank=True,
    )

    bank_account_number_encrypted = models.TextField(
        blank=True,
    )

    ifsc_code = models.CharField(
        max_length=11,
        blank=True,
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def set_pan(self, value):
        self.pan_encrypted = encrypt_sensitive_value(value)

    def get_pan(self):
        return decrypt_sensitive_value(self.pan_encrypted)

    def get_masked_pan(self):
        return mask_sensitive_value(self.get_pan())

    def set_bank_account_number(self, value):
        self.bank_account_number_encrypted = encrypt_sensitive_value(value)

    def get_bank_account_number(self):
        return decrypt_sensitive_value(
            self.bank_account_number_encrypted
        )

    def get_masked_bank_account_number(self):
        return mask_sensitive_value(
            self.get_bank_account_number()
        )

    def __str__(self):
        return f"Delivery profile - {self.account.email}"
