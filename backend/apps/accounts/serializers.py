
from datetime import timedelta

from django.contrib.auth import get_user_model, authenticate
from django.contrib.auth.hashers import make_password
from django.contrib.auth.password_validation import validate_password
from django.db import transaction
from django.utils import timezone

from rest_framework import serializers

from .models import (
    SavedAddress,
    Department,
    Designation,
    StaffProfile,
    RegistrationDraft,
)

Account = get_user_model()


# =========================================
# STAFF PERMISSION CONFIGURATION
# =========================================

STAFF_MODULE_PERMISSIONS = {
    "dashboard": ["view"],
    "users": ["view", "create", "edit", "delete", "manage"],
    "orders": ["view", "create", "edit", "delete", "manage"],
    "restaurants": ["view", "create", "edit", "delete", "manage"],
    "menu": ["view", "create", "edit", "delete", "manage"],
    "reviews": ["view", "edit", "delete", "manage"],
    "reports": ["view", "manage"],
    "support": ["view", "create", "edit", "delete", "manage"],
    "staff_management": ["view", "create", "edit", "delete", "manage"],
    "notifications": ["view", "manage"],
    "delivery_partners": ["view", "create", "edit", "delete", "manage"],
    "coupons": ["view", "create", "edit", "delete", "manage"],

}

def validate_staff_permissions(value):
    """
    Validate module-based permissions assigned to an employee.

    Example:
    {
        "dashboard": ["view"],
        "orders": ["view", "edit"],
        "restaurants": [],
        "reviews": ["view"]
    }
    """

    if not isinstance(value, dict):
        raise serializers.ValidationError(
            "Permissions must be a valid object."
        )

    validated_permissions = {}

    for module, actions in value.items():

        if module not in STAFF_MODULE_PERMISSIONS:
            raise serializers.ValidationError({
                module: "Invalid FoodSwift module."
            })

        if not isinstance(actions, list):
            raise serializers.ValidationError({
                module: "Permissions must be a list of actions."
            })

        # Reject non-string actions before checking allowed values
        # or checking for duplicates.
        if not all(isinstance(action, str) for action in actions):
            raise serializers.ValidationError({
                module: "Every permission action must be a string."
            })

        allowed_actions = STAFF_MODULE_PERMISSIONS[module]

        invalid_actions = [
            action
            for action in actions
            if action not in allowed_actions
        ]

        if invalid_actions:
            raise serializers.ValidationError({
                module: (
                    f"Invalid actions: {', '.join(invalid_actions)}. "
                    f"Allowed actions: {', '.join(allowed_actions)}."
                )
            })

        if len(actions) != len(set(actions)):
            raise serializers.ValidationError({
                module: "Duplicate permission actions are not allowed."
            })

        validated_permissions[module] = list(actions)

    return validated_permissions


# =========================================
# OLD REGISTRATION SERIALIZER
# =========================================

class RegisterSerializer(serializers.ModelSerializer):

    password = serializers.CharField(
        write_only=True,
        min_length=8,
    )

    class Meta:
        model = Account
        fields = [
            "id",
            "name",
            "email",
            "password",
            "role",
        ]
        read_only_fields = ["id"]

    def validate_role(self, value):

        allowed_roles = [
            Account.Role.CUSTOMER,
            Account.Role.RESTAURANT_OWNER,
            Account.Role.DELIVERY_PARTNER,
        ]

        if value not in allowed_roles:
            raise serializers.ValidationError(
                "Invalid registration role."
            )

        return value

    def create(self, validated_data):

        password = validated_data.pop("password")

        account = Account(**validated_data)
        account.username = account.email
        account.set_password(password)
        account.save()

        return account


# =========================================
# EMAIL OTP REGISTRATION SERIALIZERS
# =========================================

class RegistrationStartSerializer(serializers.Serializer):

    name = serializers.CharField(max_length=100)

    email = serializers.EmailField()

    phone = serializers.CharField(
        max_length=15,
        required=False,
        allow_blank=True,
    )

    password = serializers.CharField(
        write_only=True,
        min_length=8,
    )

    confirm_password = serializers.CharField(
        write_only=True,
    )

    def validate_name(self, value):

        value = value.strip()

        if not value:
            raise serializers.ValidationError(
                "Name is required."
            )

        return value

    def validate_email(self, value):

        value = value.strip().lower()

        if Account.objects.filter(
            email__iexact=value
        ).exists():
            raise serializers.ValidationError(
                "An account with this email already exists."
            )

        return value

    def validate_phone(self, value):

        value = value.strip()

        if value and not value.isdigit():
            raise serializers.ValidationError(
                "Enter a valid phone number using digits only."
            )

        if value and len(value) != 10:
            raise serializers.ValidationError(
                "Enter a valid 10-digit phone number."
            )

        return value

    def validate_password(self, value):

        validate_password(value)
        return value

    def validate(self, attrs):

        if attrs["password"] != attrs["confirm_password"]:
            raise serializers.ValidationError({
                "confirm_password": "Passwords do not match."
            })

        role = self.context.get("registration_role")

        allowed_roles = [
            Account.Role.CUSTOMER,
            Account.Role.RESTAURANT_OWNER,
            Account.Role.DELIVERY_PARTNER,
        ]

        if role not in allowed_roles:
            raise serializers.ValidationError(
                "Invalid registration type."
            )

        return attrs

    @transaction.atomic
    def create(self, validated_data):

        validated_data.pop("confirm_password")
        password = validated_data.pop("password")

        role = self.context["registration_role"]
        email = validated_data["email"]

        existing_draft = RegistrationDraft.objects.filter(
            email__iexact=email,
            role=role,
            email_verified=False,
            expires_at__gt=timezone.now(),
        ).first()

        if existing_draft:
            raise serializers.ValidationError({
                "email": (
                    "A registration request already exists. "
                    "Please verify the OTP or wait for it to expire."
                )
            })

        RegistrationDraft.objects.filter(
            email__iexact=email,
            role=role,
            email_verified=False,
        ).delete()

        registration = RegistrationDraft.objects.create(
            name=validated_data["name"],
            email=email,
            phone=validated_data.get("phone", ""),
            password_hash=make_password(password),
            role=role,
            expires_at=(
                timezone.now() + timedelta(minutes=30)
            ),
        )

        return registration


class EmailOTPVerifySerializer(serializers.Serializer):

    registration_id = serializers.IntegerField()

    otp = serializers.RegexField(
        regex=r"^\d{6}$",
        error_messages={
            "invalid": "Enter a valid 6-digit OTP."
        },
    )

    def validate_registration_id(self, value):

        try:
            registration = RegistrationDraft.objects.get(
                id=value,
            )

        except RegistrationDraft.DoesNotExist:
            raise serializers.ValidationError(
                "Registration request not found."
            )

        if registration.expires_at <= timezone.now():
            raise serializers.ValidationError(
                "Registration session expired. Please register again."
            )

        if registration.email_verified:
            raise serializers.ValidationError(
                "This email has already been verified."
            )

        self.context["registration"] = registration

        return value


# =========================================
# LOGIN SERIALIZER
# =========================================


class LoginSerializer(serializers.Serializer):

    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)

    def validate(self, data):

        email = data["email"].strip().lower()
        password = data["password"]

        try:
            account = Account.objects.get(
                email__iexact=email
            )

        except Account.DoesNotExist:
            raise serializers.ValidationError({
                "email": "No account found with this email."
            })

        # Delivery partners must be explicitly approved.
        if account.role == Account.Role.DELIVERY_PARTNER:

            if (
                account.delivery_partner_status
                != Account.DeliveryPartnerStatus.APPROVED
            ):
                raise serializers.ValidationError({
                    "email": (
                        "Your delivery partner application is "
                        "not approved yet. Please wait for Super Admin approval."
                    )
                })

        if not account.is_active:
            raise serializers.ValidationError({
                "email": "This account is inactive."
            })

        user = authenticate(
            username=account.username,
            password=password,
        )

        if user is None:
            raise serializers.ValidationError({
                "password": "Incorrect password."
            })

        data["user"] = user

        return data


# =========================================
# PROFILE SERIALIZER
# =========================================

class ProfileSerializer(serializers.ModelSerializer):

    class Meta:
        model = Account

        fields = [
            "id",
            "name",
            "email",
            "phone",
            "role",
        ]

        read_only_fields = [
            "id",
            "email",
            "role",
        ]


# =========================================
# CHANGE PASSWORD SERIALIZER
# =========================================

class ChangePasswordSerializer(serializers.Serializer):

    current_password = serializers.CharField(
        write_only=True,
        required=True,
    )

    new_password = serializers.CharField(
        write_only=True,
        required=True,
        min_length=8,
    )

    def validate_current_password(self, value):

        user = self.context["request"].user

        if not user.check_password(value):
            raise serializers.ValidationError(
                "Current password is incorrect."
            )

        return value

    def validate_new_password(self, value):

        validate_password(
            value,
            self.context["request"].user,
        )

        return value


# =========================================
# SAVED ADDRESS SERIALIZER
# =========================================

class SavedAddressSerializer(serializers.ModelSerializer):

    class Meta:
        model = SavedAddress

        fields = [
            "id",
            "label",
            "recipient_name",
            "phone",
            "address_line",
            "landmark",
            "city",
            "state",
            "postal_code",
            "is_default",
            "created_at",
            "updated_at",
        ]

        read_only_fields = [
            "id",
            "created_at",
            "updated_at",
        ]

    def validate_phone(self, value):

        value = value.strip()

        if not value:
            raise serializers.ValidationError(
                "Phone number is required."
            )

        return value


# =========================================
# FOODSWIFT STAFF MANAGEMENT SERIALIZERS
# =========================================

class StaffCreateSerializer(serializers.ModelSerializer):

    password = serializers.CharField(
        write_only=True,
        min_length=8,
        required=True,
    )

    employee_id = serializers.CharField(max_length=20)

    department = serializers.PrimaryKeyRelatedField(
        queryset=Department.objects.filter(is_active=True)
    )

    designation = serializers.PrimaryKeyRelatedField(
        queryset=Designation.objects.all()
    )

    joining_date = serializers.DateField(
        required=False,
        allow_null=True,
    )

    employment_type = serializers.ChoiceField(
        choices=StaffProfile.EmploymentType.choices,
        required=False,
    )

    emergency_contact = serializers.CharField(
        required=False,
        allow_blank=True,
    )

    permissions = serializers.JSONField(
        required=False,
        default=dict,
    )

    class Meta:
        model = Account

        fields = [
            "id",
            "name",
            "email",
            "phone",
            "role",
            "password",
            "employee_id",
            "department",
            "designation",
            "joining_date",
            "employment_type",
            "emergency_contact",
            "permissions",
        ]

        read_only_fields = ["id"]

    def validate_role(self, value):

        allowed_roles = [
            Account.Role.STAFF,
            Account.Role.SUPPORT_MANAGER,
            Account.Role.SUPPORT_AGENT,
        ]

        if value not in allowed_roles:
            raise serializers.ValidationError(
                "Only Staff, Support Manager or Support Agent "
                "roles are allowed."
            )

        return value

    def validate_email(self, value):

        value = value.strip().lower()

        if Account.objects.filter(
            email__iexact=value
        ).exists():
            raise serializers.ValidationError(
                "An account with this email already exists."
            )

        if Account.objects.filter(
            username__iexact=value
        ).exists():
            raise serializers.ValidationError(
                "This username is already in use."
            )

        return value

    def validate_password(self, value):

        validate_password(value)
        return value

    def validate_employee_id(self, value):

        value = value.strip().upper()

        if StaffProfile.objects.filter(
            employee_id__iexact=value
        ).exists():
            raise serializers.ValidationError(
                "This employee ID already exists."
            )

        return value

    def validate_permissions(self, value):

        return validate_staff_permissions(value)

    def validate(self, attrs):

        department = attrs["department"]
        designation = attrs["designation"]

        if designation.department_id != department.id:
            raise serializers.ValidationError({
                "designation": (
                    "The selected designation does not belong "
                    "to this department."
                )
            })

        return attrs

    @transaction.atomic
    def create(self, validated_data):

        password = validated_data.pop("password")

        employee_id = validated_data.pop("employee_id")
        department = validated_data.pop("department")
        designation = validated_data.pop("designation")

        joining_date = validated_data.pop(
            "joining_date",
            None,
        )

        employment_type = validated_data.pop(
            "employment_type",
            StaffProfile.EmploymentType.FULL_TIME,
        )

        emergency_contact = validated_data.pop(
            "emergency_contact",
            "",
        )

        permissions = validated_data.pop(
            "permissions",
            {},
        )

        account = Account(
            **validated_data,
            username=validated_data["email"],
        )

        account.set_password(password)

        account.is_active = True
        account.is_staff = False
        account.is_superuser = False

        account.save()

        StaffProfile.objects.create(
            account=account,
            employee_id=employee_id,
            department=department,
            designation=designation,
            joining_date=joining_date,
            employment_type=employment_type,
            emergency_contact=emergency_contact,
            permissions=permissions,
            created_by=self.context["request"].user,
        )

        return account

    def to_representation(self, instance):

        return StaffDetailsSerializer(
            instance,
            context=self.context,
        ).data


# =========================================
# STAFF DETAILS SERIALIZER
# =========================================

class StaffDetailsSerializer(serializers.ModelSerializer):

    employee_id = serializers.CharField(
        source="staff_profile.employee_id",
        read_only=True,
    )

    department = serializers.CharField(
        source="staff_profile.department.name",
        read_only=True,
    )

    designation = serializers.CharField(
        source="staff_profile.designation.name",
        read_only=True,
    )

    joining_date = serializers.DateField(
        source="staff_profile.joining_date",
        read_only=True,
    )

    employment_type = serializers.CharField(
        source="staff_profile.employment_type",
        read_only=True,
    )

    emergency_contact = serializers.CharField(
        source="staff_profile.emergency_contact",
        read_only=True,
    )

    permissions = serializers.JSONField(
        source="staff_profile.permissions",
        read_only=True,
    )

    class Meta:
        model = Account

        fields = [
            "id",
            "name",
            "email",
            "phone",
            "role",
            "is_active",
            "employee_id",
            "department",
            "designation",
            "joining_date",
            "employment_type",
            "emergency_contact",
            "permissions",
        ]


# =========================================
# STAFF UPDATE SERIALIZER
# =========================================

class StaffUpdateSerializer(serializers.ModelSerializer):

    employee_id = serializers.CharField(
        max_length=20,
        required=False,
    )

    department = serializers.PrimaryKeyRelatedField(
        queryset=Department.objects.filter(is_active=True),
        required=False,
    )

    designation = serializers.PrimaryKeyRelatedField(
        queryset=Designation.objects.all(),
        required=False,
    )
    joining_date = serializers.DateField(
        required=False,
        allow_null=True,
    )

    employment_type = serializers.ChoiceField(
        choices=StaffProfile.EmploymentType.choices,
        required=False,
    )

    emergency_contact = serializers.CharField(
        required=False,
        allow_blank=True,
    )

    permissions = serializers.JSONField(
        required=False,
    )

    class Meta:
        model = Account

        fields = [
            "id",
            "name",
            "phone",
            "role",
            "is_active",
            "employee_id",
            "department",
            "designation",
            "joining_date",
            "employment_type",
            "emergency_contact",
            "permissions",
        ]

        read_only_fields = ["id"]

    def validate_role(self, value):

        allowed_roles = [
            Account.Role.STAFF,
            Account.Role.SUPPORT_MANAGER,
            Account.Role.SUPPORT_AGENT,
        ]

        if value not in allowed_roles:
            raise serializers.ValidationError(
                "Only Staff, Support Manager or Support Agent "
                "roles are allowed."
            )

        return value

    def validate_employee_id(self, value):

        value = value.strip().upper()

        existing = StaffProfile.objects.filter(
            employee_id__iexact=value
        ).exclude(
            account=self.instance
        )

        if existing.exists():
            raise serializers.ValidationError(
                "This employee ID already exists."
            )

        return value

    def validate_permissions(self, value):

        return validate_staff_permissions(value)

    def validate(self, attrs):

        try:
            profile = self.instance.staff_profile
        except StaffProfile.DoesNotExist:
            raise serializers.ValidationError(
                "Staff profile does not exist for this account."
            )

        department = attrs.get(
            "department",
            profile.department,
        )

        designation = attrs.get(
            "designation",
            profile.designation,
        )

        if designation.department_id != department.id:
            raise serializers.ValidationError({
                "designation": (
                    "The selected designation does not belong "
                    "to this department."
                )
            })

        return attrs

    @transaction.atomic
    def update(self, instance, validated_data):

        profile = instance.staff_profile

        profile_fields = [
            "employee_id",
            "department",
            "designation",
            "joining_date",
            "employment_type",
            "emergency_contact",
            "permissions",
        ]

        for field in profile_fields:

            if field in validated_data:
                setattr(
                    profile,
                    field,
                    validated_data.pop(field),
                )

        for field, value in validated_data.items():
            setattr(instance, field, value)

        instance.save()
        profile.save()

        return instance

    def to_representation(self, instance):

        return StaffDetailsSerializer(
            instance,
            context=self.context,
        ).data


# =========================================
# DEPARTMENT SERIALIZER
# =========================================

class DepartmentSerializer(serializers.ModelSerializer):

    class Meta:
        model = Department

        fields = [
            "id",
            "name",
            "description",
            "is_active",
            "created_at",
        ]

        read_only_fields = [
            "id",
            "created_at",
        ]


# =========================================
# DESIGNATION SERIALIZER
# =========================================

class DesignationSerializer(serializers.ModelSerializer):

    department_name = serializers.CharField(
        source="department.name",
        read_only=True,
    )

    class Meta:
        model = Designation

        fields = [
            "id",
            "name",
            "description",
            "department",
            "department_name",
        ]

        read_only_fields = ["id"]
