import re
from django.utils.dateparse import parse_date
import hashlib
import secrets
from datetime import timedelta
import uuid
from apps.restaurants.models import RestaurantOnboardingDraft
from django.conf import settings
from django.contrib.auth import (
    get_user_model,
    update_session_auth_hash,
)
from django.db.models import Q
from django.contrib.auth.hashers import check_password
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.db import transaction, IntegrityError
from django.utils import timezone
from django.utils.encoding import force_bytes, force_str
from django.utils.http import (
    urlsafe_base64_encode,
    urlsafe_base64_decode,
)

from google.oauth2 import id_token
from google.auth.transport import requests as google_requests

from rest_framework import generics, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.exceptions import TokenError

from .models import (
    SavedAddress,
    Department,
    Designation,
    StaffProfile,
    RegistrationDraft,
    DeliveryPartnerOnboardingDraft,
    DeliveryPartnerProfile,
)

from .serializers import (
    RegistrationStartSerializer,
    EmailOTPVerifySerializer,
    LoginSerializer,
    ProfileSerializer,
    ChangePasswordSerializer,
    SavedAddressSerializer,
    StaffCreateSerializer,
    StaffDetailsSerializer,
    DepartmentSerializer,
    DesignationSerializer,
    StaffUpdateSerializer,
)

from .utils import (
    send_welcome_email,
    create_email_otp,
    verify_email_otp,
)

from .permissions import (
    IsSuperAdmin,
    IsSuperAdminOrSupportManager,
    IsSuperAdminOrStaffModulePermission,
)

Account = get_user_model()


# ==========================================
# DELIVERY PARTNER ONBOARDING HELPERS
# ==========================================

DELIVERY_PROFILE_FIELDS = {
    "date_of_birth",
    "gender",
    "emergency_contact",
    "address_line",
    "landmark",
    "city",
    "state",
    "postal_code",
    "account_holder_name",
    "bank_name",
    "ifsc_code",
}

SENSITIVE_APPLICATION_KEYS = {
    "pan",
    "pannumber",
    "panencrypted",
    "accountnumber",
    "bankaccountnumber",
    "bankaccountnumberencrypted",
}

def get_delivery_onboarding_draft(request):
    """
    Authenticate an onboarding request using the raw token
    supplied in X-Onboarding-Token.

    Only the SHA-256 hash is stored in the database.
    """

    token = request.headers.get("X-Onboarding-Token", "").strip()

    if not token:
        return None, Response(
            {"message": "Onboarding access token is required."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    token_hash = hashlib.sha256(
        token.encode("utf-8")
    ).hexdigest()

    try:
        draft = DeliveryPartnerOnboardingDraft.objects.select_related(
            "account"
        ).get(access_token_hash=token_hash)

    except DeliveryPartnerOnboardingDraft.DoesNotExist:
        return None, Response(
            {"message": "Invalid onboarding access token."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    if draft.expires_at <= timezone.now():
        return None, Response(
            {"message": "Your onboarding session has expired. Please contact support."},
            status=status.HTTP_410_GONE,
        )

    if draft.status not in [
        DeliveryPartnerOnboardingDraft.Status.IN_PROGRESS,
        DeliveryPartnerOnboardingDraft.Status.NEEDS_INFO,
    ]:
        return None, Response(
            {"message": "This application can no longer be edited."},
            status=status.HTTP_403_FORBIDDEN,
        )

    return draft, None


def contains_sensitive_application_key(data):
    """
    Detect sensitive fields regardless of capitalization,
    underscores, hyphens, or spaces, including nested data.
    """

    if isinstance(data, dict):
        for key, value in data.items():
            normalized_key = re.sub(
                r"[^a-z0-9]",
                "",
                str(key).lower(),
            )

            if normalized_key in SENSITIVE_APPLICATION_KEYS:
                return True

            if contains_sensitive_application_key(value):
                return True

    elif isinstance(data, list):
        return any(
            contains_sensitive_application_key(item)
            for item in data
        )

    return False

def serialize_delivery_partner_profile(profile):
    """
    Return safe profile information.
    Never return decrypted PAN or bank account numbers.
    """

    return {
        "date_of_birth": (
            profile.date_of_birth.isoformat()
            if profile.date_of_birth else None
        ),
        "gender": profile.gender,
        "emergency_contact": profile.emergency_contact,
        "address_line": profile.address_line,
        "landmark": profile.landmark,
        "city": profile.city,
        "state": profile.state,
        "postal_code": profile.postal_code,
        "pan_masked": (
            profile.get_masked_pan()
            if profile.pan_encrypted else ""
        ),
        "account_holder_name": profile.account_holder_name,
        "bank_name": profile.bank_name,
        "bank_account_number_masked": (
            profile.get_masked_bank_account_number()
            if profile.bank_account_number_encrypted else ""
        ),
        "ifsc_code": profile.ifsc_code,
    }


class DeliveryPartnerProfileView(APIView):
    """
    Authenticated profile API for approved delivery partners.

    Partners can update personal and address information.
    Sensitive identity, banking, email, and approval information
    cannot be changed through this endpoint.
    """

    permission_classes = [IsAuthenticated]

    ACCOUNT_FIELDS = {
        "name": 100,
        "phone": 15,
    }

    PROFILE_FIELDS = {
        "date_of_birth": None,
        "gender": 20,
        "emergency_contact": 15,
        "address_line": 255,
        "landmark": 255,
        "city": 100,
        "state": 100,
        "postal_code": 10,
    }

    def check_delivery_partner(self, request):
        user = request.user

        if user.role != Account.Role.DELIVERY_PARTNER:
            return Response(
                {"error": "Only delivery partners can access this profile."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if (
            not user.is_active
            or user.delivery_partner_status
            != Account.DeliveryPartnerStatus.APPROVED
        ):
            return Response(
                {"error": "Your delivery partner account is not approved or active."},
                status=status.HTTP_403_FORBIDDEN,
            )

        return None

    def get_profile_response(self, user):
        profile, _ = DeliveryPartnerProfile.objects.get_or_create(
            account=user
        )

        try:
            draft = user.delivery_partner_onboarding
        except DeliveryPartnerOnboardingDraft.DoesNotExist:
            draft = None

        return {
            "account": {
                "id": user.id,
                "name": user.name,
                "email": user.email,
                "phone": user.phone,
                "is_active": user.is_active,
                "delivery_partner_status": user.delivery_partner_status,
            },
            "profile": serialize_delivery_partner_profile(profile),
            "application": {
                "status": draft.status if draft else None,
                "current_step": draft.current_step if draft else None,
                "submitted_at": (
                    draft.submitted_at.isoformat()
                    if draft and draft.submitted_at
                    else None
                ),
            },
        }

    def get(self, request):
        access_error = self.check_delivery_partner(request)

        if access_error:
            return access_error

        return Response(
            self.get_profile_response(request.user),
            status=status.HTTP_200_OK,
        )

    def patch(self, request):
        access_error = self.check_delivery_partner(request)

        if access_error:
            return access_error

        if not hasattr(request.data, "keys"):
            return Response(
                {"error": "Invalid profile data."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        allowed_fields = (
            set(self.ACCOUNT_FIELDS)
            | set(self.PROFILE_FIELDS)
        )

        submitted_fields = set(request.data.keys())
        invalid_fields = submitted_fields - allowed_fields

        if invalid_fields:
            return Response(
                {
                    "error": "Some fields cannot be updated.",
                    "fields": sorted(invalid_fields),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = request.user

        profile, _ = DeliveryPartnerProfile.objects.get_or_create(
            account=user
        )

        account_changed = False
        profile_changed = False

        # Update permitted Account fields.
        for field, max_length in self.ACCOUNT_FIELDS.items():
            if field not in request.data:
                continue

            value = request.data[field]

            if value is None:
                value = ""

            if not isinstance(value, str):
                return Response(
                    {"error": f"{field} must be a string."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            value = value.strip()

            if len(value) > max_length:
                return Response(
                    {"error": f"{field} cannot exceed {max_length} characters."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if field == "name" and not value:
                return Response(
                    {"error": "Name cannot be empty."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            setattr(user, field, value)
            account_changed = True

        # Update permitted DeliveryPartnerProfile fields.
        for field, max_length in self.PROFILE_FIELDS.items():
            if field not in request.data:
                continue

            value = request.data[field]

            if field == "date_of_birth":
                if value in ("", None):
                    parsed_date = None
                elif isinstance(value, str):
                    parsed_date = parse_date(value.strip())

                    if parsed_date is None:
                        return Response(
                            {
                                "error": (
                                    "Date of birth must use YYYY-MM-DD format."
                                )
                            },
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                else:
                    return Response(
                        {"error": "Invalid date of birth."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                if parsed_date and parsed_date > timezone.localdate():
                    return Response(
                        {"error": "Date of birth cannot be in the future."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                value = parsed_date

            else:
                if value is None:
                    value = ""

                if not isinstance(value, str):
                    return Response(
                        {"error": f"{field} must be a string."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                value = value.strip()

                if max_length and len(value) > max_length:
                    return Response(
                        {
                            "error": (
                                f"{field} cannot exceed "
                                f"{max_length} characters."
                            )
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

            setattr(profile, field, value)
            profile_changed = True

        with transaction.atomic():

            if account_changed:
                user.save(
                    update_fields=[
                        field
                        for field in self.ACCOUNT_FIELDS
                        if field in request.data
                    ]
                )

            if profile_changed:
                profile.save()

        return Response(
            {
                "message": "Delivery partner profile updated successfully.",
                **self.get_profile_response(user),
            },
            status=status.HTTP_200_OK,
        )


# ==========================================
# DELIVERY PARTNER ONBOARDING DRAFT API
# ==========================================

class DeliveryPartnerOnboardingDraftView(APIView):

    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):

        draft, error_response = get_delivery_onboarding_draft(request)

        if error_response:
            return error_response

        profile, _ = DeliveryPartnerProfile.objects.get_or_create(
            account=draft.account
        )

        return Response(
            {
                "message": "Onboarding draft retrieved successfully.",
                "status": draft.status,
                "current_step": draft.current_step,
                "application_data": draft.application_data or {},
                "profile": serialize_delivery_partner_profile(profile),
                "expires_at": draft.expires_at,
            },
            status=status.HTTP_200_OK,
        )

    def patch(self, request):

        draft, error_response = get_delivery_onboarding_draft(request)

        if error_response:
            return error_response

        application_data = request.data.get("application_data", {})
        profile_data = request.data.get("profile", {})
        current_step = request.data.get("current_step")

        if not isinstance(application_data, dict):
            return Response(
                {"message": "application_data must be an object."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not isinstance(profile_data, dict):
            return Response(
                {"message": "profile must be an object."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if contains_sensitive_application_key(application_data):
            return Response(
                {
                    "message": (
                        "PAN and bank account information must be "
                        "sent through the profile object."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        allowed_profile_fields = DELIVERY_PROFILE_FIELDS | {
            "pan",
            "bank_account_number",
        }

        unknown_fields = set(profile_data.keys()) - allowed_profile_fields

        if unknown_fields:
            return Response(
                {
                    "message": "Unknown profile fields.",
                    "fields": sorted(unknown_fields),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if current_step is not None:
            if not isinstance(current_step, str) or not current_step.strip():
                return Response(
                    {"message": "current_step must be a non-empty string."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if len(current_step) > 50:
                return Response(
                    {"message": "current_step cannot exceed 50 characters."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        pan = profile_data.get("pan")
        bank_account_number = profile_data.get("bank_account_number")
        ifsc_code = profile_data.get("ifsc_code")

        if pan is not None and str(pan).strip():
            pan = str(pan).strip().upper()

            if not re.fullmatch(r"[A-Z]{5}[0-9]{4}[A-Z]", pan):
                return Response(
                    {"message": "Enter a valid 10-character Indian PAN."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if bank_account_number is not None and str(bank_account_number).strip():
            bank_account_number = str(bank_account_number).strip()

            if not re.fullmatch(r"[0-9]{9,18}", bank_account_number):
                return Response(
                    {
                        "message": (
                            "Bank account number must contain "
                            "9 to 18 digits."
                        )
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if ifsc_code is not None and str(ifsc_code).strip():
            ifsc_code = str(ifsc_code).strip().upper()

            if not re.fullmatch(r"[A-Z]{4}0[A-Z0-9]{6}", ifsc_code):
                return Response(
                    {"message": "Enter a valid 11-character IFSC code."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        try:
            with transaction.atomic():

                draft = (
                    DeliveryPartnerOnboardingDraft.objects
                    .select_for_update()
                    .get(pk=draft.pk)
                )

                # Recheck status and expiry after acquiring the lock.
                if draft.expires_at <= timezone.now():
                    return Response(
                        {"message": "Your onboarding session has expired."},
                        status=status.HTTP_410_GONE,
                    )

                if draft.status not in [
                    DeliveryPartnerOnboardingDraft.Status.IN_PROGRESS,
                    DeliveryPartnerOnboardingDraft.Status.NEEDS_INFO,
                ]:
                    return Response(
                        {"message": "This application can no longer be edited."},
                        status=status.HTTP_403_FORBIDDEN,
                    )

                profile, _ = DeliveryPartnerProfile.objects.get_or_create(
                    account=draft.account
                )

                # Update non-sensitive application data.
                updated_application_data = dict(
                    draft.application_data or {}
                )

                updated_application_data.update(application_data)

                draft.application_data = updated_application_data

                # Update ordinary profile fields.
                for field in DELIVERY_PROFILE_FIELDS:
                    if field in profile_data:
                        value = profile_data[field]

                        if field == "date_of_birth":
                            if value:
                                parsed_date = parse_date(str(value))

                                if not parsed_date:
                                    return Response(
                                        {
                                            "message": (
                                                "Enter date_of_birth "
                                                "in YYYY-MM-DD format."
                                            )
                                        },
                                        status=status.HTTP_400_BAD_REQUEST,
                                    )

                                if parsed_date > timezone.localdate():
                                    return Response(
                                        {
                                            "message": "Date of birth cannot be in the future."
                                        },
                                        status=status.HTTP_400_BAD_REQUEST,
                                    )

                                value = parsed_date
                            else:
                                value = None

                        elif isinstance(value, str):
                            value = value.strip()

                        setattr(profile, field, value)

                # Encrypt sensitive values before saving.
                if pan:
                    profile.set_pan(pan)

                if bank_account_number:
                    profile.set_bank_account_number(
                        bank_account_number
                    )

                if ifsc_code:
                    profile.ifsc_code = ifsc_code

                profile.save()

                if current_step is not None:
                    draft.current_step = current_step.strip()

                draft.save(
                    update_fields=[
                        "application_data",
                        "current_step",
                        "updated_at",
                    ]
                )

        except (TypeError, ValueError) as error:
            return Response(
                {"message": str(error)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(
            {
                "message": "Onboarding progress saved successfully.",
                "status": draft.status,
                "current_step": draft.current_step,
                "application_data": draft.application_data,
                "profile": serialize_delivery_partner_profile(profile),
            },
            status=status.HTTP_200_OK,
        )


# ==========================================
# DELIVERY PARTNER APPLICATION SUBMISSION
# ==========================================

class DeliveryPartnerOnboardingSubmitView(APIView):

    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):

        draft, error_response = get_delivery_onboarding_draft(request)

        if error_response:
            return error_response

        try:
            with transaction.atomic():

                draft = (
                    DeliveryPartnerOnboardingDraft.objects
                    .select_for_update()
                    .get(pk=draft.pk)
                )

                if draft.expires_at <= timezone.now():
                    return Response(
                        {"message": "Your onboarding session has expired."},
                        status=status.HTTP_410_GONE,
                    )

                if draft.status not in [
                    DeliveryPartnerOnboardingDraft.Status.IN_PROGRESS,
                    DeliveryPartnerOnboardingDraft.Status.NEEDS_INFO,
                ]:
                    return Response(
                        {"message": "This application cannot be submitted."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                try:
                    profile = draft.account.delivery_partner_profile

                except DeliveryPartnerProfile.DoesNotExist:
                    return Response(
                        {
                            "message": (
                                "Please complete your delivery partner profile."
                            )
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                required_fields = {
                    "address_line": profile.address_line,
                    "city": profile.city,
                    "state": profile.state,
                    "postal_code": profile.postal_code,
                    "PAN": profile.pan_encrypted,
                    "account_holder_name": profile.account_holder_name,
                    "bank_name": profile.bank_name,
                    "bank account number": (
                        profile.bank_account_number_encrypted
                    ),
                    "IFSC code": profile.ifsc_code,
                }

                missing_fields = [
                    field
                    for field, value in required_fields.items()
                    if not value or not str(value).strip()
                ]

                if missing_fields:
                    return Response(
                        {
                            "message": (
                                "Please complete all required details "
                                "before submitting."
                            ),
                            "missing_fields": missing_fields,
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                # Revalidate stored PAN and IFSC formats.
                try:
                    pan = profile.get_pan()
                    bank_account_number = (
                        profile.get_bank_account_number()
                    )

                except ValueError:
                    return Response(
                        {
                            "message": (
                                "Unable to verify your encrypted details. "
                                "Please contact support."
                            )
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                if not re.fullmatch(
                    r"[A-Z]{5}[0-9]{4}[A-Z]",
                    pan,
                ):
                    return Response(
                        {"message": "Stored PAN details are invalid."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                if not re.fullmatch(
                    r"[0-9]{9,18}",
                    bank_account_number,
                ):
                    return Response(
                        {
                            "message": (
                                "Stored bank account details are invalid."
                            )
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                if not re.fullmatch(
                    r"[A-Z]{4}0[A-Z0-9]{6}",
                    profile.ifsc_code,
                ):
                    return Response(
                        {"message": "Stored IFSC details are invalid."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                draft.status = (
                    DeliveryPartnerOnboardingDraft.Status.SUBMITTED
                )
                draft.submitted_at = timezone.now()
                draft.current_step = "submitted"

                draft.save(
                    update_fields=[
                        "status",
                        "submitted_at",
                        "current_step",
                        "updated_at",
                    ]
                )

        except DeliveryPartnerOnboardingDraft.DoesNotExist:
            return Response(
                {"message": "Onboarding application not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        return Response(
            {
                "message": (
                    "Your delivery partner application has been submitted "
                    "successfully. It is awaiting Super Admin review."
                ),
                "status": draft.status,
                "submitted_at": draft.submitted_at,
            },
            status=status.HTTP_200_OK,
        )


# ==========================================
# OLD PUBLIC REGISTRATION ENDPOINT
# ==========================================

class RegisterView(APIView):
    """
    Disable direct public registration.

    All public registrations must use email OTP verification.
    """

    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        return Response(
            {
                "message": (
                    "Direct registration is disabled. "
                    "Please use the email verification registration process."
                )
            },
            status=status.HTTP_410_GONE,
        )


# ==========================================
# ROLE-SPECIFIC REGISTRATION START
# ==========================================

class StartRegistrationView(APIView):

    permission_classes = [AllowAny]
    authentication_classes = []

    registration_role = None

    def post(self, request):

        serializer = RegistrationStartSerializer(
            data=request.data,
            context={
                "registration_role": self.registration_role,
            },
        )

        serializer.is_valid(raise_exception=True)

        email = serializer.validated_data["email"]

        # Find an existing registration draft.
        previous_draft = RegistrationDraft.objects.filter(
            email__iexact=email,
            role=self.registration_role,
        ).order_by("-created_at").first()

        # Enforce OTP resend cooldown before creating a new draft.
        if previous_draft:

            latest_otp = previous_draft.email_otps.order_by(
                "-created_at"
            ).first()

            if latest_otp:

                elapsed = (
                    timezone.now() - latest_otp.last_sent_at
                ).total_seconds()

                if elapsed < 60:

                    remaining = int(60 - elapsed) + 1

                    return Response(
                        {
                            "message": (
                                f"Please wait {remaining} seconds "
                                "before requesting another OTP."
                            )
                        },
                        status=status.HTTP_429_TOO_MANY_REQUESTS,
                    )

        # Create registration draft.
        registration = serializer.save()

        try:

            result = create_email_otp(registration)

        except Exception as error:

            print("Registration OTP email error:", str(error))

            registration.delete()

            return Response(
                {
                    "message": (
                        "Unable to send verification email. "
                        "Please try again later."
                    )
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        if not result["success"]:

            registration.delete()

            return Response(
                {
                    "message": result["message"]
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        return Response(
            {
                "message": (
                    "Registration started. "
                    "Please check your email for the verification OTP."
                ),
                "registration_id": registration.id,
                "email": registration.email,
                "role": registration.role,
                "expires_in_minutes": 30,
                "otp_expires_in_minutes": 5,
            },
            status=status.HTTP_200_OK,
        )


class CustomerRegistrationView(StartRegistrationView):

    registration_role = Account.Role.CUSTOMER


class RestaurantOwnerRegistrationView(StartRegistrationView):

    registration_role = Account.Role.RESTAURANT_OWNER


class DeliveryPartnerRegistrationView(StartRegistrationView):

    registration_role = Account.Role.DELIVERY_PARTNER


# ==========================================
# RESEND EMAIL OTP
# ==========================================

class EmailOTPResendView(APIView):

    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):

        registration_id = request.data.get("registration_id")

        if not registration_id:

            return Response(
                {
                    "message": "Registration ID is required."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:

            with transaction.atomic():

                registration = (
                    RegistrationDraft.objects
                    .select_for_update()
                    .get(id=registration_id)
                )

                if registration.expires_at <= timezone.now():

                    registration.delete()

                    return Response(
                        {
                            "message": (
                                "Registration session expired. "
                                "Please register again."
                            )
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                if registration.email_verified:

                    return Response(
                        {
                            "message": "Email has already been verified."
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                result = create_email_otp(registration)

                if not result["success"]:

                    return Response(
                        {
                            "message": result["message"]
                        },
                        status=status.HTTP_429_TOO_MANY_REQUESTS,
                    )

        except RegistrationDraft.DoesNotExist:

            return Response(
                {
                    "message": "Registration request not found."
                },
                status=status.HTTP_404_NOT_FOUND,
            )

        except Exception as error:

            print("OTP resend error:", str(error))

            return Response(
                {
                    "message": (
                        "Unable to send OTP email. "
                        "Please try again later."
                    )
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        return Response(
            {
                "message": result["message"],
                "email": registration.email,
                "otp_expires_in_minutes": 5,
            },
            status=status.HTTP_200_OK,
        )


# ==========================================
# VERIFY EMAIL OTP AND CREATE ACCOUNT
# ==========================================



class EmailOTPVerifyView(APIView):

    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):

        serializer = EmailOTPVerifySerializer(
            data=request.data,
        )

        serializer.is_valid(raise_exception=True)

        registration_id = serializer.context["registration"].id
        submitted_otp = serializer.validated_data["otp"]

        onboarding_token = None
        account = None

        try:

            with transaction.atomic():

                registration = (
                    RegistrationDraft.objects
                    .select_for_update()
                    .get(id=registration_id)
                )

                if registration.expires_at <= timezone.now():

                    registration.delete()

                    return Response(
                        {
                            "message": (
                                "Registration session expired. "
                                "Please register again."
                            )
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                if registration.email_verified:

                    return Response(
                        {
                            "message": "Email has already been verified."
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                if Account.objects.filter(
                    email__iexact=registration.email
                ).exists():

                    registration.delete()

                    return Response(
                        {
                            "message": (
                                "An account with this email already exists."
                            )
                        },
                        status=status.HTTP_409_CONFLICT,
                    )

                result = verify_email_otp(
                    registration,
                    submitted_otp,
                )

                if not result["success"]:

                    return Response(
                        {
                            "message": result["message"]
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                is_restaurant_owner = (
                    registration.role == Account.Role.RESTAURANT_OWNER
                )

                is_delivery_partner = (
                    registration.role == Account.Role.DELIVERY_PARTNER
                )

                # Both restaurant owners and new delivery partners
                # remain inactive until Super Admin approval.
                account = Account(
                    username=registration.email,
                    name=registration.name,
                    email=registration.email,
                    phone=registration.phone,
                    role=registration.role,
                    password=registration.password_hash,
                    is_active=not (
                        is_restaurant_owner or is_delivery_partner
                    ),
                )

                if is_delivery_partner:
                    account.delivery_partner_status = (
                        Account.DeliveryPartnerStatus.PENDING
                    )

                account.save()

                # Existing restaurant-owner onboarding remains unchanged.
                if is_restaurant_owner:

                    onboarding_token = secrets.token_urlsafe(32)

                    token_hash = hashlib.sha256(
                        onboarding_token.encode("utf-8")
                    ).hexdigest()

                    RestaurantOnboardingDraft.objects.create(
                        owner=account,
                        application_data={},
                        access_token_hash=token_hash,
                        current_step="basic_info",
                        status=RestaurantOnboardingDraft.Status.IN_PROGRESS,
                        expires_at=timezone.now() + timedelta(days=30),
                    )

                # Create delivery-partner onboarding access.
                if is_delivery_partner:

                    onboarding_token = secrets.token_urlsafe(32)

                    token_hash = hashlib.sha256(
                        onboarding_token.encode("utf-8")
                    ).hexdigest()

                    DeliveryPartnerOnboardingDraft.objects.create(
                        account=account,
                        application_data={},
                        access_token_hash=token_hash,
                        current_step="personal_details",
                        status=(
                            DeliveryPartnerOnboardingDraft.Status.IN_PROGRESS
                        ),
                        expires_at=timezone.now() + timedelta(days=30),
                    )

                registration.delete()

        except RegistrationDraft.DoesNotExist:

            return Response(
                {
                    "message": "Registration request not found."
                },
                status=status.HTTP_404_NOT_FOUND,
            )

        except IntegrityError:

            return Response(
                {
                    "message": (
                        "Unable to create the account. "
                        "This email or username may already be registered."
                    )
                },
                status=status.HTTP_409_CONFLICT,
            )

        # Preserve the existing customer welcome email.
        # Restaurant owners and delivery partners receive
        # their respective onboarding messages in their workflows.
        if account.role == Account.Role.CUSTOMER:

            try:
                send_welcome_email(account)

            except Exception as error:
                print("Welcome email failed:", str(error))

        if account.role == Account.Role.RESTAURANT_OWNER:

            return Response(
                {
                    "message": (
                        "Email verified successfully. "
                        "Please complete your restaurant application. "
                        "Your account will become active after Super Admin approval."
                    ),
                    "user": {
                        "id": account.id,
                        "name": account.name,
                        "email": account.email,
                        "role": account.role,
                    },
                    "onboarding": {
                        "token": onboarding_token,
                        "status": "in_progress",
                        "expires_in_days": 30,
                    },
                },
                status=status.HTTP_201_CREATED,
            )

        if account.role == Account.Role.DELIVERY_PARTNER:

            return Response(
                {
                    "message": (
                        "Email verified successfully. "
                        "Please complete your delivery partner application. "
                        "Your account will become active after Super Admin approval."
                    ),
                    "user": {
                        "id": account.id,
                        "name": account.name,
                        "email": account.email,
                        "role": account.role,
                    },
                    "onboarding": {
                        "token": onboarding_token,
                        "status": "in_progress",
                        "expires_in_days": 30,
                    },
                },
                status=status.HTTP_201_CREATED,
            )

        return Response(
            {
                "message": (
                    "Email verified and account created successfully."
                ),
                "user": {
                    "id": account.id,
                    "name": account.name,
                    "email": account.email,
                    "role": account.role,
                },
            },
            status=status.HTTP_201_CREATED,
        )



# ==========================================
# LOGIN VIEW
# ==========================================

class LoginView(APIView):

    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):

        serializer = LoginSerializer(data=request.data)

        serializer.is_valid(raise_exception=True)

        account = serializer.validated_data["user"]

        refresh = RefreshToken.for_user(account)

        user_data = {
            "id": account.id,
            "name": account.name,
            "email": account.email,
            "role": account.role,
        }

        # Include module permissions for FoodSwift staff.
        staff_roles = [
            Account.Role.STAFF,
            Account.Role.SUPPORT_MANAGER,
            Account.Role.SUPPORT_AGENT,
        ]

        if account.role in staff_roles:

            try:
                profile = account.staff_profile
                user_data["permissions"] = profile.permissions or {}

            except StaffProfile.DoesNotExist:
                user_data["permissions"] = {}

        return Response(
            {
                "message": "Login successful",
                "user": user_data,
                "tokens": {
                    "refresh": str(refresh),
                    "access": str(refresh.access_token),
                },
            },
            status=status.HTTP_200_OK,
        )


# ==========================================
# PROFILE VIEW
# ==========================================

class ProfileView(APIView):

    permission_classes = [IsAuthenticated]

    def get(self, request):

        serializer = ProfileSerializer(request.user)

        return Response(serializer.data)

    def patch(self, request):

        serializer = ProfileSerializer(
            request.user,
            data=request.data,
            partial=True,
        )

        serializer.is_valid(raise_exception=True)

        serializer.save()

        return Response(serializer.data)


# ==========================================
# CHANGE PASSWORD VIEW
# ==========================================

class ChangePasswordView(APIView):

    permission_classes = [IsAuthenticated]

    def post(self, request):

        serializer = ChangePasswordSerializer(
            data=request.data,
            context={"request": request},
        )

        serializer.is_valid(raise_exception=True)

        request.user.set_password(
            serializer.validated_data["new_password"]
        )

        request.user.save()

        update_session_auth_hash(
            request,
            request.user,
        )

        return Response(
            {
                "message": "Password changed successfully."
            },
            status=status.HTTP_200_OK,
        )


# ==========================================
# DELETE ACCOUNT VIEW
# ==========================================

class DeleteAccountView(APIView):

    permission_classes = [IsAuthenticated]

    def post(self, request):

        user = request.user

        password = request.data.get("password", "")

        if not password or not check_password(
            password,
            user.password,
        ):

            return Response(
                {
                    "message": "Incorrect password."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        has_orders = user.customer_orders.exists()

        has_delivery_earnings = user.delivery_earnings.exists()

        has_restaurants = user.restaurants.exists()

        if (
            has_orders
            or has_delivery_earnings
            or has_restaurants
        ):

            user.is_active = False

            user.save(update_fields=["is_active"])

            return Response(
                {
                    "message": (
                        "Your account has been deactivated. "
                        "Your order and business records have been preserved."
                    ),
                    "deactivated": True,
                },
                status=status.HTTP_200_OK,
            )

        user.delete()

        return Response(
            {
                "message": "Your account has been permanently deleted.",
                "deactivated": False,
            },
            status=status.HTTP_200_OK,
        )


# ==========================================
# LOGOUT VIEW
# ==========================================

class LogoutView(APIView):

    permission_classes = [IsAuthenticated]

    def post(self, request):

        refresh_token = request.data.get("refresh")

        if not refresh_token:

            return Response(
                {
                    "error": "Refresh token is required."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:

            token = RefreshToken(refresh_token)

            token.blacklist()

            return Response(
                {
                    "message": "Logged out successfully."
                },
                status=status.HTTP_200_OK,
            )

        except TokenError as error:

            print("JWT logout error:", str(error))

            return Response(
                {
                    "error": str(error)
                },
                status=status.HTTP_400_BAD_REQUEST,
            )


# ==========================================
# ADMIN DASHBOARD STATS
# ==========================================

class AdminDashboardStatsView(APIView):
    permission_classes = [
        IsAuthenticated,
        IsSuperAdminOrStaffModulePermission,
    ]
    staff_module = "dashboard"

    def get(self, request):

        return Response({
            "total_users": Account.objects.count(),

            "total_customers": Account.objects.filter(
                role=Account.Role.CUSTOMER
            ).count(),

            "total_restaurant_owners": Account.objects.filter(
                role=Account.Role.RESTAURANT_OWNER
            ).count(),

            "total_delivery_partners": Account.objects.filter(
                role=Account.Role.DELIVERY_PARTNER
            ).count(),

            "total_staff": Account.objects.filter(
                role=Account.Role.STAFF
            ).count(),

            "total_support_managers": Account.objects.filter(
                role=Account.Role.SUPPORT_MANAGER
            ).count(),

            "total_support_agents": Account.objects.filter(
                role=Account.Role.SUPPORT_AGENT
            ).count(),
        })

# ==========================================
# ADMIN USERS LIST
# ==========================================


class AdminUsersListView(APIView):

    permission_classes = [
        IsAuthenticated,
        IsSuperAdminOrStaffModulePermission,
    ]

    staff_module = "users"

    def get(self, request):

        users = Account.objects.all().order_by("-id")

        user_data = [
            {
                "id": user.id,
                "name": user.name,
                "email": user.email,
                "role": user.role,
                "is_active": user.is_active,
            }
            for user in users
        ]

        return Response(user_data)



# ==========================================
# ADMIN DELIVERY PARTNER APPROVAL
# ==========================================

class AdminDeliveryPartnersView(APIView):

    permission_classes = [IsAuthenticated, IsSuperAdmin]

    def get(self, request):

        partners = Account.objects.filter(
            role=Account.Role.DELIVERY_PARTNER,
        ).order_by("-id")

        partner_data = []

        for partner in partners:

            try:
                draft = partner.delivery_partner_onboarding
            except DeliveryPartnerOnboardingDraft.DoesNotExist:
                draft = None

            try:
                profile = partner.delivery_partner_profile
            except DeliveryPartnerProfile.DoesNotExist:
                profile = None

            partner_data.append({
                # Existing fields - preserve frontend compatibility.
                "id": partner.id,
                "name": partner.name,
                "email": partner.email,
                "phone": partner.phone,
                "is_active": partner.is_active,
                "delivery_partner_status": partner.delivery_partner_status,
                "date_joined": partner.date_joined,

                # Application review information.
                "application_status": (
                    draft.status if draft else "not_submitted"
                ),
                "current_step": (
                    draft.current_step if draft else None
                ),
                "application_data": (
                    draft.application_data or {} if draft else {}
                ),
                "profile": (
                    serialize_delivery_partner_profile(profile)
                    if profile else None
                ),
                "admin_notes": (
                    draft.admin_notes if draft else ""
                ),
                "submitted_at": (
                    draft.submitted_at if draft else None
                ),
                "application_expires_at": (
                    draft.expires_at if draft else None
                ),
            })

        return Response(partner_data)

    def patch(self, request, pk):

        new_status = request.data.get(
            "delivery_partner_status"
        )

        admin_notes = request.data.get(
            "admin_notes", ""
        )

        allowed_statuses = [
            Account.DeliveryPartnerStatus.PENDING,
            Account.DeliveryPartnerStatus.APPROVED,
            Account.DeliveryPartnerStatus.REJECTED,
            "needs_info",
        ]

        if new_status not in allowed_statuses:

            return Response(
                {
                    "message": (
                        "Invalid status. Choose pending, approved, "
                        "rejected, or needs_info."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not isinstance(admin_notes, str):

            return Response(
                {
                    "message": "admin_notes must be a string."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if new_status == "needs_info" and not admin_notes.strip():

            return Response(
                {
                    "message": (
                        "Please provide details about the additional "
                        "information required."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:

            with transaction.atomic():

                try:
                    partner = (
                        Account.objects
                        .select_for_update()
                        .get(
                            pk=pk,
                            role=Account.Role.DELIVERY_PARTNER,
                        )
                    )

                except Account.DoesNotExist:

                    return Response(
                        {
                            "message": "Delivery partner not found."
                        },
                        status=status.HTTP_404_NOT_FOUND,
                    )

                draft = (
                    DeliveryPartnerOnboardingDraft.objects
                    .select_for_update()
                    .filter(account=partner)
                    .first()
                )

                # New applicants must submit their application
                # before approval or rejection.
                #
                # Legacy delivery partner accounts without an
                # onboarding draft remain manageable.
                if (
                    draft
                    and new_status in [
                        Account.DeliveryPartnerStatus.APPROVED,
                        Account.DeliveryPartnerStatus.REJECTED,
                    ]
                    and draft.status !=
                    DeliveryPartnerOnboardingDraft.Status.SUBMITTED
                ):

                    return Response(
                        {
                            "message": (
                                "This application must be submitted "
                                "before it can be approved or rejected."
                            ),
                            "application_status": draft.status,
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                if new_status == "needs_info" and not draft:

                    return Response(
                        {
                            "message": (
                                "No onboarding application was found "
                                "for this delivery partner."
                            )
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                # Update account and application states.
                if new_status == Account.DeliveryPartnerStatus.APPROVED:

                    partner.delivery_partner_status = (
                        Account.DeliveryPartnerStatus.APPROVED
                    )
                    partner.is_active = True

                    if draft:
                        draft.status = (
                            DeliveryPartnerOnboardingDraft.Status.APPROVED
                        )
                        draft.admin_notes = admin_notes.strip()

                elif new_status == Account.DeliveryPartnerStatus.REJECTED:

                    partner.delivery_partner_status = (
                        Account.DeliveryPartnerStatus.REJECTED
                    )
                    partner.is_active = False

                    if draft:
                        draft.status = (
                            DeliveryPartnerOnboardingDraft.Status.REJECTED
                        )
                        draft.admin_notes = admin_notes.strip()

                else:

                    # Both pending and needs_info keep the account
                    # inactive until the application is approved.
                    partner.delivery_partner_status = (
                        Account.DeliveryPartnerStatus.PENDING
                    )
                    partner.is_active = False

                    if draft:
                        draft.status = (
                            DeliveryPartnerOnboardingDraft.Status.NEEDS_INFO
                        )
                        draft.admin_notes = admin_notes.strip()

                partner.save(
                    update_fields=[
                        "delivery_partner_status",
                        "is_active",
                    ]
                )

                if draft:
                    draft.save(
                        update_fields=[
                            "status",
                            "admin_notes",
                            "updated_at",
                        ]
                    )

                partner_data = {
                    "id": partner.id,
                    "name": partner.name,
                    "email": partner.email,
                    "is_active": partner.is_active,
                    "delivery_partner_status": (
                        partner.delivery_partner_status
                    ),
                    "application_status": (
                        draft.status if draft else "not_submitted"
                    ),
                }

        except Exception:
            # Unexpected database errors should not be reported
            # as successful status changes.
            raise

        # Send notification after the database transaction succeeds.
        email_subject = "FoodSwift Delivery Partner Application Update"

        if new_status == Account.DeliveryPartnerStatus.APPROVED:

            email_message = (
                f"Hello {partner.name or partner.email},\n\n"
                "Your FoodSwift delivery partner application has "
                "been approved.\n\n"
                "You can now log in to your delivery partner account.\n\n"
                "Thank you,\nFoodSwift Team"
            )

        elif new_status == Account.DeliveryPartnerStatus.REJECTED:

            email_message = (
                f"Hello {partner.name or partner.email},\n\n"
                "Unfortunately, your FoodSwift delivery partner "
                "application has not been approved.\n\n"
                f"Admin remarks: {admin_notes.strip() or 'Please contact support for more information.'}\n\n"
                "Regards,\nFoodSwift Team"
            )

        elif new_status == "needs_info":

            email_message = (
                f"Hello {partner.name or partner.email},\n\n"
                "Your FoodSwift delivery partner application requires "
                "additional information.\n\n"
                f"Required information:\n{admin_notes.strip()}\n\n"
                "Please use your onboarding access to update and "
                "resubmit your application.\n\n"
                "FoodSwift Team"
            )

        else:

            email_message = (
                f"Hello {partner.name or partner.email},\n\n"
                "Your FoodSwift delivery partner application has "
                "been returned for further review.\n\n"
                f"Admin remarks: {admin_notes.strip() or 'Please review your application.'}\n\n"
                "FoodSwift Team"
            )

        notification_sent = True

        try:

            send_mail(
                subject=email_subject,
                message=email_message,
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[partner.email],
                fail_silently=False,
            )

        except Exception as error:

            notification_sent = False
            print(
                "Delivery partner notification email failed:",
                str(error),
            )

        return Response(
            {
                "message": (
                    f"Delivery partner status updated to {new_status}."
                    if notification_sent
                    else (
                        "Delivery partner status was updated, "
                        "but the notification email could not be sent."
                    )
                ),
                "notification_sent": notification_sent,
                "partner": partner_data,
            },
            status=status.HTTP_200_OK,
        )


# ==========================================
# FORGOT PASSWORD VIEW
# ==========================================

class ForgotPasswordView(APIView):

    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):

        email = request.data.get("email", "").strip().lower()

        if not email:

            return Response(
                {
                    "message": "Please enter your email address."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        users = Account.objects.filter(
            email__iexact=email,
            is_active=True,
        )

        if users.exists():

            for user in users:

                uid = urlsafe_base64_encode(
                    force_bytes(user.pk)
                )

                token = default_token_generator.make_token(user)

                reset_link = (
                    f"{settings.FRONTEND_URL.rstrip('/')}"
                    f"/reset-password/{uid}/{token}"
                )

                subject = "Reset Your FoodSwift Password"

                message = (
                    f"Hello {user.name or user.email},\n\n"
                    "We received a request to reset your FoodSwift password.\n\n"
                    f"Reset your password using this link:\n{reset_link}\n\n"
                    "If you did not request this, you can ignore this email.\n\n"
                    "FoodSwift Team"
                )

                send_mail(
                    subject=subject,
                    message=message,
                    from_email=settings.DEFAULT_FROM_EMAIL,
                    recipient_list=[user.email],
                    fail_silently=False,
                )

        return Response(
            {
                "message": (
                    "If an account exists with that email, "
                    "a password reset link has been sent."
                )
            },
            status=status.HTTP_200_OK,
        )


# ==========================================
# RESET PASSWORD VIEW
# ==========================================

class ResetPasswordView(APIView):

    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):

        uid = request.data.get("uid")

        token = request.data.get("token")

        new_password = request.data.get("new_password")

        confirm_password = request.data.get("confirm_password")

        if not all([
            uid,
            token,
            new_password,
            confirm_password,
        ]):

            return Response(
                {
                    "message": "All fields are required."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if new_password != confirm_password:

            return Response(
                {
                    "message": "Passwords do not match."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:

            user_id = force_str(
                urlsafe_base64_decode(uid)
            )

            user = Account.objects.get(
                pk=user_id,
                is_active=True,
            )

        except (
            TypeError,
            ValueError,
            OverflowError,
            ValidationError,
            Account.DoesNotExist,
        ):

            return Response(
                {
                    "message": "Invalid or expired reset link."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not default_token_generator.check_token(user, token):

            return Response(
                {
                    "message": "Invalid or expired reset link."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:

            validate_password(
                new_password,
                user=user,
            )

        except ValidationError as error:

            return Response(
                {
                    "message": error.messages
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        user.set_password(new_password)

        user.save(update_fields=["password"])

        return Response(
            {
                "message": (
                    "Password reset successfully. Please log in."
                )
            },
            status=status.HTTP_200_OK,
        )


# ==========================================
# SAVED ADDRESSES API
# ==========================================

class SavedAddressListCreateView(generics.ListCreateAPIView):

    serializer_class = SavedAddressSerializer

    permission_classes = [IsAuthenticated]

    def get_queryset(self):

        if self.request.user.role != Account.Role.CUSTOMER:

            raise PermissionDenied(
                "Only customers can manage saved addresses."
            )

        return SavedAddress.objects.filter(
            customer=self.request.user
        ).order_by(
            "-is_default",
            "-created_at",
        )

    def perform_create(self, serializer):

        user = self.request.user

        if user.role != Account.Role.CUSTOMER:

            raise PermissionDenied(
                "Only customers can manage saved addresses."
            )

        make_default = serializer.validated_data.get(
            "is_default",
            False,
        )

        has_addresses = SavedAddress.objects.filter(
            customer=user
        ).exists()

        if not has_addresses:

            make_default = True

        with transaction.atomic():

            if make_default:

                SavedAddress.objects.filter(
                    customer=user,
                    is_default=True,
                ).update(is_default=False)

            serializer.save(
                customer=user,
                is_default=make_default,
            )


class SavedAddressDetailView(generics.RetrieveUpdateDestroyAPIView):

    serializer_class = SavedAddressSerializer

    permission_classes = [IsAuthenticated]

    def get_queryset(self):

        if self.request.user.role != Account.Role.CUSTOMER:

            raise PermissionDenied(
                "Only customers can manage saved addresses."
            )

        return SavedAddress.objects.filter(
            customer=self.request.user
        )

    def perform_update(self, serializer):

        user = self.request.user

        make_default = serializer.validated_data.get(
            "is_default",
            serializer.instance.is_default,
        )

        with transaction.atomic():

            if make_default:

                SavedAddress.objects.filter(
                    customer=user,
                    is_default=True,
                ).exclude(
                    pk=serializer.instance.pk
                ).update(is_default=False)

            serializer.save(customer=user)

    def perform_destroy(self, instance):

        instance.delete()


# ==========================================
# GOOGLE LOGIN VIEW
# ==========================================

class GoogleLoginView(APIView):

    permission_classes = [AllowAny]

    authentication_classes = []

    def post(self, request):

        google_token = request.data.get("credential")

        if not google_token:

            return Response(
                {
                    "message": "Google credential is required."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:

            google_data = id_token.verify_oauth2_token(
                google_token,
                google_requests.Request(),
                settings.GOOGLE_CLIENT_ID,
            )

        except ValueError:

            return Response(
                {
                    "message": "Invalid Google authentication token."
                },
                status=status.HTTP_401_UNAUTHORIZED,
            )

        email = google_data.get("email", "").strip().lower()

        name = google_data.get("name", "").strip()

        email_verified = google_data.get("email_verified", False)

        if not email or not email_verified:

            return Response(
                {
                    "message": "Google email is not verified."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        account = Account.objects.filter(
            email__iexact=email
        ).first()

        if account:

            if not account.is_active:

                return Response(
                    {
                        "message": "Your account is inactive."
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )

            if account.role != Account.Role.CUSTOMER:

                return Response(
                    {
                        "message": (
                            "Google login is available "
                            "for customer accounts only."
                        )
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )

        else:

            username = f"google_{uuid.uuid4().hex}"

            account = Account.objects.create_user(
                username=username,
                name=name or email.split("@")[0],
                email=email,
                role=Account.Role.CUSTOMER,
            )

            account.set_unusable_password()

            account.save()

        refresh = RefreshToken.for_user(account)

        return Response(
            {
                "message": "Google login successful",

                "user": {
                    "id": account.id,
                    "name": account.name,
                    "email": account.email,
                    "role": account.role,
                },

                "tokens": {
                    "refresh": str(refresh),
                    "access": str(refresh.access_token),
                },
            },
            status=status.HTTP_200_OK,
        )


# ==========================================
# SUPPORT AGENTS LIST
# ==========================================

class SupportAgentsListView(APIView):

    permission_classes = [IsSuperAdminOrSupportManager]

    def get(self, request):

        agents = Account.objects.filter(
            role=Account.Role.SUPPORT_AGENT,
            is_active=True,
        ).order_by(
            "name",
            "id",
        )

        agent_data = [
            {
                "id": agent.id,
                "name": agent.name,
                "email": agent.email,
            }
            for agent in agents
        ]

        return Response(agent_data)

# ==========================================
# FOODSWIFT STAFF MANAGEMENT API
# ==========================================

class StaffListCreateView(generics.ListCreateAPIView):

    permission_classes = [IsAuthenticated, IsSuperAdmin]

    def get_queryset(self):

        queryset = Account.objects.filter(
            role__in=[
                Account.Role.STAFF,
                Account.Role.SUPPORT_MANAGER,
                Account.Role.SUPPORT_AGENT,
            ],
            staff_profile__isnull=False,
        ).select_related(
            "staff_profile",
            "staff_profile__department",
            "staff_profile__designation",
        ).order_by("-date_joined")

        # Search employees
        search = self.request.query_params.get("search")

        if search:

            queryset = queryset.filter(
                Q(name__icontains=search)
                | Q(email__icontains=search)
                | Q(phone__icontains=search)
                | Q(staff_profile__employee_id__icontains=search)
                | Q(staff_profile__department__name__icontains=search)
                | Q(staff_profile__designation__name__icontains=search)
            )

        # Filter by role
        role = self.request.query_params.get("role")

        allowed_roles = [
            Account.Role.STAFF,
            Account.Role.SUPPORT_MANAGER,
            Account.Role.SUPPORT_AGENT,
        ]

        if role in allowed_roles:
            queryset = queryset.filter(role=role)

        # Filter by active/inactive status
        active_status = self.request.query_params.get("is_active")

        if active_status == "true":
            queryset = queryset.filter(is_active=True)

        elif active_status == "false":
            queryset = queryset.filter(is_active=False)

        # Filter by department
        department = self.request.query_params.get("department")

        if department:
            queryset = queryset.filter(
                staff_profile__department_id=department
            )

        # Filter by employment type
        employment_type = self.request.query_params.get(
            "employment_type"
        )

        if employment_type in [
            value
            for value, label in StaffProfile.EmploymentType.choices
        ]:
            queryset = queryset.filter(
                staff_profile__employment_type=employment_type
            )

        return queryset

    def get_serializer_class(self):

        if self.request.method == "POST":
            return StaffCreateSerializer

        return StaffDetailsSerializer


class StaffDetailView(generics.RetrieveUpdateAPIView):

    permission_classes = [IsAuthenticated, IsSuperAdmin]

    def get_serializer_class(self):

        if self.request.method in ["PUT", "PATCH"]:
            return StaffUpdateSerializer

        return StaffDetailsSerializer

    def get_queryset(self):

        return Account.objects.filter(
            role__in=[
                Account.Role.STAFF,
                Account.Role.SUPPORT_MANAGER,
                Account.Role.SUPPORT_AGENT,
            ],
            staff_profile__isnull=False,
        ).select_related(
            "staff_profile",
            "staff_profile__department",
            "staff_profile__designation",
        )

# ==========================================
# LOGGED-IN STAFF PERMISSIONS
# ==========================================

class MyStaffPermissionsView(APIView):

    permission_classes = [IsAuthenticated]

    def get(self, request):

        user = request.user

        allowed_roles = [
            Account.Role.STAFF,
            Account.Role.SUPPORT_MANAGER,
            Account.Role.SUPPORT_AGENT,
        ]

        if user.role not in allowed_roles:

            raise PermissionDenied(
                "This endpoint is only available to FoodSwift staff."
            )

        try:
            profile = user.staff_profile

        except StaffProfile.DoesNotExist:

            return Response(
                {
                    "message": "Staff profile not found.",
                    "permissions": {},
                },
                status=status.HTTP_404_NOT_FOUND,
            )

        return Response({
            "employee_id": profile.employee_id,
            "name": user.name,
            "role": user.role,
            "permissions": profile.permissions or {},
        })

# ==========================================
# DEPARTMENT API
# ==========================================

class DepartmentListCreateView(generics.ListCreateAPIView):

    permission_classes = [IsAuthenticated, IsSuperAdmin]

    serializer_class = DepartmentSerializer

    queryset = Department.objects.all()


class DepartmentDetailView(generics.RetrieveUpdateAPIView):

    permission_classes = [IsAuthenticated, IsSuperAdmin]

    serializer_class = DepartmentSerializer

    queryset = Department.objects.all()


# ==========================================
# DESIGNATION API
# ==========================================

class DesignationListCreateView(generics.ListCreateAPIView):

    permission_classes = [IsAuthenticated, IsSuperAdmin]

    serializer_class = DesignationSerializer

    queryset = Designation.objects.select_related(
        "department"
    ).all()


class DesignationDetailView(generics.RetrieveUpdateAPIView):

    permission_classes = [IsAuthenticated, IsSuperAdmin]

    serializer_class = DesignationSerializer

    queryset = Designation.objects.select_related(
        "department"
    ).all()
