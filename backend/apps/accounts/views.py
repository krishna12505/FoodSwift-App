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
        account_id = None
        account_name = None
        account_email = None
        account_role = None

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

                # Restaurant owners remain inactive until approval.
                account = Account(
                    username=registration.email,
                    name=registration.name,
                    email=registration.email,
                    phone=registration.phone,
                    role=registration.role,
                    password=registration.password_hash,
                    is_active=not is_restaurant_owner,
                )

                account.save()

                # Create private onboarding access for restaurant owners.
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

                account_id = account.id
                account_name = account.name
                account_email = account.email
                account_role = account.role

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

        # Send the existing welcome email to customers and delivery partners.
        # Restaurant owners receive a separate onboarding message later.
        if account_role != Account.Role.RESTAURANT_OWNER:

            try:
                send_welcome_email(account)

            except Exception as error:
                print("Welcome email failed:", str(error))

        if account_role == Account.Role.RESTAURANT_OWNER:

            return Response(
                {
                    "message": (
                        "Email verified successfully. "
                        "Please complete your restaurant application. "
                        "Your account will become active after Super Admin approval."
                    ),
                    "user": {
                        "id": account_id,
                        "name": account_name,
                        "email": account_email,
                        "role": account_role,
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
                    "id": account_id,
                    "name": account_name,
                    "email": account_email,
                    "role": account_role,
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

        partner_data = [
            {
                "id": partner.id,
                "name": partner.name,
                "email": partner.email,
                "phone": partner.phone,
                "is_active": partner.is_active,
                "delivery_partner_status": partner.delivery_partner_status,
                "date_joined": partner.date_joined,
            }
            for partner in partners
        ]

        return Response(partner_data)

    def patch(self, request, pk):

        new_status = request.data.get("delivery_partner_status")

        allowed_statuses = [
            Account.DeliveryPartnerStatus.PENDING,
            Account.DeliveryPartnerStatus.APPROVED,
            Account.DeliveryPartnerStatus.REJECTED,
        ]

        if new_status not in allowed_statuses:

            return Response(
                {
                    "message": (
                        "Invalid status. Choose pending, approved, or rejected."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:

            partner = Account.objects.get(
                pk=pk,
                role=Account.Role.DELIVERY_PARTNER,
            )

        except Account.DoesNotExist:

            return Response(
                {
                    "message": "Delivery partner not found."
                },
                status=status.HTTP_404_NOT_FOUND,
            )

        partner.delivery_partner_status = new_status

        partner.save(
            update_fields=["delivery_partner_status"]
        )

        return Response(
            {
                "message": (
                    f"Delivery partner status updated to {new_status}."
                ),
                "partner": {
                    "id": partner.id,
                    "name": partner.name,
                    "email": partner.email,
                    "delivery_partner_status": partner.delivery_partner_status,
                },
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
