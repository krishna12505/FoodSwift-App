import hashlib
from rest_framework.permissions import AllowAny
from apps.restaurants.models import RestaurantOnboardingDraft
from django.db import transaction
from django.conf import settings
from django.core.mail import send_mail
from django.db.models import Q
from django.utils import timezone

from rest_framework import generics, status
from rest_framework.parsers import (
    JSONParser,
    FormParser,
    MultiPartParser,
)
from rest_framework.permissions import IsAuthenticated

from apps.accounts.permissions import (
    IsSuperAdminOrStaffModulePermission,
)
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Restaurant
from .serializers import (
    RestaurantSerializer,
    AdminRestaurantCreateSerializer,
)
from .permissions import (
    IsRestaurantOwner,
    IsRestaurantOwnerOrReadOnly,
)


def get_onboarding_draft(request):
    token = request.headers.get("X-Onboarding-Token", "").strip()

    if not token:
        return None, Response(
            {"detail": "Onboarding access token is required."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    token_hash = hashlib.sha256(
        token.encode("utf-8")
    ).hexdigest()

    try:
        draft = RestaurantOnboardingDraft.objects.get(
            access_token_hash=token_hash
        )
    except RestaurantOnboardingDraft.DoesNotExist:
        return None, Response(
            {"detail": "Invalid onboarding access token."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    if draft.expires_at <= timezone.now():
        return None, Response(
            {"detail": "Your onboarding session has expired. Please contact FoodSwift support."},
            status=status.HTTP_410_GONE,
        )

    if draft.status not in [
        RestaurantOnboardingDraft.Status.IN_PROGRESS,
        RestaurantOnboardingDraft.Status.NEEDS_INFO,
    ]:
        return None, Response(
            {"detail": "This onboarding application can no longer be edited."},
            status=status.HTTP_403_FORBIDDEN,
        )

    return draft, None


class RestaurantOnboardingDraftView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    parser_classes = [JSONParser]

    def get(self, request):
        draft, error_response = get_onboarding_draft(request)

        if error_response:
            return error_response

        return Response({
            "application_data": draft.application_data,
            "current_step": draft.current_step,
            "status": draft.status,
            "expires_at": draft.expires_at,
        })

    def patch(self, request):
        draft, error_response = get_onboarding_draft(request)

        if error_response:
            return error_response

        application_data = request.data.get("application_data")
        current_step = request.data.get("current_step")

        if not isinstance(application_data, dict):
            return Response(
                {"application_data": "Must be a JSON object."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if current_step is not None:
            if (
                not isinstance(current_step, str)
                or not current_step.strip()
                or len(current_step) > 50
            ):
                return Response(
                    {"current_step": "Provide a valid step name."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        # Merge the submitted step data without deleting earlier steps.
        updated_data = draft.application_data.copy()
        updated_data.update(application_data)

        draft.application_data = updated_data

        if current_step is not None:
            draft.current_step = current_step.strip()

        draft.save(
            update_fields=[
                "application_data",
                "current_step",
                "updated_at",
            ]
        )

        return Response({
            "message": "Onboarding progress saved successfully.",
            "application_data": draft.application_data,
            "current_step": draft.current_step,
            "status": draft.status,
        })


class RestaurantOnboardingSubmitView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    parser_classes = [JSONParser]

    def post(self, request):
        draft, error_response = get_onboarding_draft(request)

        if error_response:
            return error_response

        try:
            with transaction.atomic():
                draft = (
                    RestaurantOnboardingDraft.objects
                    .select_for_update()
                    .get(pk=draft.pk)
                )

                if draft.status not in [
                    RestaurantOnboardingDraft.Status.IN_PROGRESS,
                    RestaurantOnboardingDraft.Status.NEEDS_INFO,
                ]:
                    return Response(
                        {"detail": "This application has already been submitted."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                application_data = draft.application_data

                # These fields create the official Restaurant record.
                restaurant_data = {
                    "name": application_data.get("name"),
                    "description": application_data.get("description", ""),
                    "cuisine": application_data.get("cuisine"),
                    "address": application_data.get("address"),
                    "city": application_data.get("city", "Hyderabad"),
                    "image": application_data.get("image", ""),
                    "phone": application_data.get("phone"),
                    "opening_time": application_data.get("opening_time"),
                    "closing_time": application_data.get("closing_time"),
                    "is_open": application_data.get("is_open", True),
                }

                
                existing_restaurant = Restaurant.objects.filter(
                    onboarding_draft=draft
                ).first()

                serializer = RestaurantSerializer(
                    instance=existing_restaurant,
                    data=restaurant_data,
                    partial=existing_restaurant is not None,
                )

                if not serializer.is_valid():
                    return Response(
                        {
                            "message": "Please correct the restaurant details.",
                            "errors": serializer.errors,
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                restaurant = serializer.save(
                    owner=draft.owner,
                    onboarding_draft=draft,
                    is_active=False,
                    verification_status=(
                        Restaurant.VerificationStatus.PENDING
                    ),
                    verification_notes="",
                    verified_at=None,
                )


                draft.status = (
                    RestaurantOnboardingDraft.Status.SUBMITTED
                )
                draft.submitted_at = timezone.now()

                draft.save(
                    update_fields=[
                        "status",
                        "submitted_at",
                        "updated_at",
                    ]
                )

            return Response(
                {
                    "message": (
                        "Restaurant application submitted successfully. "
                        "Your application is awaiting Super Admin review."
                    ),
                    "restaurant_id": restaurant.id,
                    "restaurant_name": restaurant.name,
                    "verification_status": restaurant.verification_status,
                    "application_status": draft.status,
                },
                status=(
                    status.HTTP_200_OK
                    if existing_restaurant
                    else status.HTTP_201_CREATED
                ),
            )

        except RestaurantOnboardingDraft.DoesNotExist:
            return Response(
                {"detail": "Onboarding application not found."},
                status=status.HTTP_404_NOT_FOUND,
            )


# Public restaurant listing and owner restaurant creation
class RestaurantListCreateView(generics.ListCreateAPIView):
    serializer_class = RestaurantSerializer
    permission_classes = [IsRestaurantOwnerOrReadOnly]
    parser_classes = [JSONParser, FormParser, MultiPartParser]

    def get_queryset(self):
        return Restaurant.objects.filter(
            is_active=True,
            verification_status=Restaurant.VerificationStatus.APPROVED,
        ).order_by("-created_at")

    def perform_create(self, serializer):
        serializer.save(
            owner=self.request.user,
            is_active=False,
            verification_status=Restaurant.VerificationStatus.PENDING,
            verification_notes="",
            verified_at=None,
        )


# Owner: send restaurant details to admin by email
class RestaurantRegistrationEmailView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        user = request.user

        if getattr(user, "role", None) != "restaurant_owner":
            return Response(
                {"detail": "Only restaurant owners can submit restaurant details."},
                status=status.HTTP_403_FORBIDDEN,
            )

        required_fields = [
            "name",
            "cuisine",
            "address",
            "city",
            "phone",
        ]

        for field in required_fields:
            value = request.data.get(field, "")
            if not isinstance(value, str) or not value.strip():
                return Response(
                    {"detail": f"{field} is required."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        name = request.data["name"].strip()
        cuisine = request.data["cuisine"].strip()
        address = request.data["address"].strip()
        city = request.data["city"].strip()
        phone = request.data["phone"].strip()
        description = request.data.get("description", "")
        image = request.data.get("image", "")
        opening_time = request.data.get("opening_time", "")
        closing_time = request.data.get("closing_time", "")

        # Only accept text fields to avoid malformed email content.
        optional_fields = {
            "description": description,
            "image": image,
            "opening_time": opening_time,
            "closing_time": closing_time,
        }
        for field, value in optional_fields.items():
            if not isinstance(value, str):
                return Response(
                    {"detail": f"{field} must be text."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        admin_email = getattr(
            settings, "RESTAURANT_REQUEST_EMAIL", ""
        )

        if not admin_email:
            return Response(
                {
                    "detail": (
                        "Restaurant request email is not configured. "
                        "Set RESTAURANT_REQUEST_EMAIL in settings."
                    )
                },
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        subject = f"FoodSwift Restaurant Registration Request: {name}"

        message = f"""
A restaurant registration request has been submitted through FoodSwift.

RESTAURANT OWNER
Name: {user.name}
Email: {user.email}
Account ID: {user.id}

RESTAURANT DETAILS
Restaurant name: {name}
Cuisine: {cuisine}
Address: {address}
City: {city}
Phone: {phone}
Description: {description.strip() or "Not provided"}
Image URL: {image.strip() or "Not provided"}
Opening time: {opening_time.strip() or "Not provided"}
Closing time: {closing_time.strip() or "Not provided"}

NEXT STEP
Please review the details. If approved, create the official restaurant
record and complete verification through the FoodSwift Admin Dashboard.
"""

        try:
            send_mail(
                subject=subject,
                message=message,
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[admin_email],
                fail_silently=False,
            )
        except Exception:
            # Avoid exposing SMTP credentials or internal error details.
            return Response(
                {
                    "detail": (
                        "The email could not be sent. "
                        "Please check the email configuration and try again."
                    )
                },
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        return Response(
            {"message": "Restaurant details emailed to the admin successfully."},
            status=status.HTTP_200_OK,
        )


# List restaurants belonging to the logged-in owner
class MyRestaurantsView(generics.ListAPIView):
    serializer_class = RestaurantSerializer
    permission_classes = [IsAuthenticated, IsRestaurantOwner]

    def get_queryset(self):
        return Restaurant.objects.filter(
            owner=self.request.user
        ).order_by("-created_at")


# Retrieve, update, or delete a restaurant
class RestaurantDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = RestaurantSerializer
    permission_classes = [IsRestaurantOwnerOrReadOnly]
    parser_classes = [JSONParser, FormParser, MultiPartParser]

    def get_queryset(self):
        user = self.request.user

        approved = Q(
            is_active=True,
            verification_status=Restaurant.VerificationStatus.APPROVED,
        )

        if user.is_authenticated and user.is_staff:
            return Restaurant.objects.all()

        if user.is_authenticated:
            return Restaurant.objects.filter(
                approved | Q(owner=user)
            ).distinct()

        return Restaurant.objects.filter(approved)


# Admin: list all restaurants and create official restaurant records
# Admin: list all restaurants and create official restaurant records
class AdminRestaurantListView(APIView):
    permission_classes = [IsSuperAdminOrStaffModulePermission]
    staff_module = "restaurants"

    def get(self, request):
        restaurants = (
            Restaurant.objects.select_related("owner")
            .all()
            .order_by("-created_at")
        )

        restaurant_data = [
            {
                "id": restaurant.id,
                "name": restaurant.name,
                "description": restaurant.description,
                "cuisine": restaurant.cuisine,
                "address": restaurant.address,
                "city": restaurant.city,
                "image": restaurant.image,
                "phone": restaurant.phone,
                "opening_time": (
                    restaurant.opening_time.strftime("%H:%M")
                    if restaurant.opening_time else None
                ),
                "closing_time": (
                    restaurant.closing_time.strftime("%H:%M")
                    if restaurant.closing_time else None
                ),
                "is_open": restaurant.is_open,
                "is_active": restaurant.is_active,
                "verification_status": restaurant.verification_status,
                "verification_notes": restaurant.verification_notes,
                "verified_at": restaurant.verified_at,
                "created_at": restaurant.created_at,
                "owner": {
                    "id": restaurant.owner.id,
                    "name": restaurant.owner.name,
                    "email": restaurant.owner.email,
                },
            }
            for restaurant in restaurants
        ]

        return Response(restaurant_data)

    def post(self, request):
        serializer = AdminRestaurantCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        restaurant = serializer.save()

        return Response(
            AdminRestaurantCreateSerializer(restaurant).data,
            status=status.HTTP_201_CREATED,
        )

# Admin: retrieve the complete restaurant onboarding application
class AdminRestaurantApplicationDetailView(APIView):
    permission_classes = [IsSuperAdminOrStaffModulePermission]
    staff_module = "restaurants"

    def get(self, request, pk):
        try:
            restaurant = (
                Restaurant.objects
                .select_related("owner", "onboarding_draft")
                .get(pk=pk)
            )
        except Restaurant.DoesNotExist:
            return Response(
                {"detail": "Restaurant not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        draft = restaurant.onboarding_draft

        if draft is None:
            return Response(
                {
                    "detail": (
                        "No onboarding application is linked "
                        "to this restaurant."
                    )
                },
                status=status.HTTP_404_NOT_FOUND,
            )

        return Response({
            "restaurant": {
                "id": restaurant.id,
                "name": restaurant.name,
                "verification_status": restaurant.verification_status,
                "verification_notes": restaurant.verification_notes,
                "is_active": restaurant.is_active,
            },
            "owner": {
                "id": restaurant.owner.id,
                "name": restaurant.owner.name,
                "email": restaurant.owner.email,
                "phone": restaurant.owner.phone,
            },
            "application": {
                "application_data": draft.application_data,
                "status": draft.status,
                "current_step": draft.current_step,
                "submitted_at": draft.submitted_at,
                "created_at": draft.created_at,
                "updated_at": draft.updated_at,
            },
        })


# Admin: approve, reject, or request more information
class AdminRestaurantVerificationView(APIView):
    permission_classes = [IsSuperAdminOrStaffModulePermission]
    staff_module = "restaurants"
    staff_action = "edit"

    def post(self, request, pk):
        new_status = request.data.get("verification_status")
        notes = request.data.get("verification_notes", "")

        allowed_statuses = [
            Restaurant.VerificationStatus.APPROVED,
            Restaurant.VerificationStatus.REJECTED,
            Restaurant.VerificationStatus.NEEDS_INFO,
        ]

        if new_status not in allowed_statuses:
            return Response(
                {
                    "verification_status": [
                        "Choose approved, rejected, or needs_info."
                    ]
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not isinstance(notes, str):
            return Response(
                {"verification_notes": ["Must be text."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        notes = notes.strip()

        if (
            new_status in [
                Restaurant.VerificationStatus.REJECTED,
                Restaurant.VerificationStatus.NEEDS_INFO,
            ]
            and not notes
        ):
            return Response(
                {
                    "verification_notes": [
                        "Provide a reason or instructions."
                    ]
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            with transaction.atomic():
                # Lock the restaurant to prevent simultaneous decisions.
                restaurant = (
                    Restaurant.objects
                    .select_for_update()
                    .get(pk=pk)
                )

                # Lock the owner account before changing its activation.
                owner = (
                    restaurant.owner.__class__.objects
                    .select_for_update()
                    .get(pk=restaurant.owner_id)
                )

                # Update restaurant verification.
                restaurant.verification_status = new_status
                restaurant.verification_notes = notes

                if new_status == Restaurant.VerificationStatus.APPROVED:
                    restaurant.verified_at = timezone.now()
                    restaurant.is_active = True

                    # Activate the owner only after approval.
                    if not owner.is_active:
                        owner.is_active = True
                        owner.save(update_fields=["is_active"])

                else:
                    restaurant.verified_at = None
                    restaurant.is_active = False

                    # Do not deactivate the owner here.
                    # They may have another approved restaurant.

                restaurant.save(
                    update_fields=[
                        "verification_status",
                        "verification_notes",
                        "verified_at",
                        "is_active",
                        "updated_at",
                    ]
                )

                # Synchronize the onboarding application, if one exists.
                draft = (
                    RestaurantOnboardingDraft.objects
                    .select_for_update()
                    .filter(pk=restaurant.onboarding_draft_id)
                    .first()
                    if restaurant.onboarding_draft_id
                    else None
                )

                if draft:
                    draft_status_map = {
                        Restaurant.VerificationStatus.APPROVED:
                            RestaurantOnboardingDraft.Status.APPROVED,

                        Restaurant.VerificationStatus.REJECTED:
                            RestaurantOnboardingDraft.Status.REJECTED,

                        Restaurant.VerificationStatus.NEEDS_INFO:
                            RestaurantOnboardingDraft.Status.NEEDS_INFO,
                    }

                    draft.status = draft_status_map[new_status]

                    draft.save(
                        update_fields=[
                            "status",
                            "updated_at",
                        ]
                    )

            # Send the email after the database transaction commits.
            # Email failure must not undo the Super Admin's decision.
            email_sent = False
            email_error = None

            if owner.email:
                restaurant_name = restaurant.name

                if new_status == Restaurant.VerificationStatus.APPROVED:
                    subject = (
                        f"FoodSwift: {restaurant_name} has been approved"
                    )

                    message = f"""
Hello {owner.name},

Congratulations!

Your restaurant application for "{restaurant_name}" has been approved
by the FoodSwift Super Admin.

Your restaurant is now active on FoodSwift.

You can now sign in using your registered email address and password
to access your restaurant owner dashboard and manage your restaurant.

Thank you for joining FoodSwift!

Regards,
FoodSwift Team
"""

                elif new_status == Restaurant.VerificationStatus.REJECTED:
                    subject = (
                        f"FoodSwift: Update on {restaurant_name} application"
                    )

                    message = f"""
Hello {owner.name},

Your restaurant application for "{restaurant_name}" has been rejected
by the FoodSwift Super Admin.

Reason:
{notes}

If you need clarification, please contact FoodSwift support.

Regards,
FoodSwift Team
"""

                else:
                    subject = (
                        f"FoodSwift: More information required for {restaurant_name}"
                    )

                    message = f"""
Hello {owner.name},

The FoodSwift Super Admin has reviewed your restaurant application
for "{restaurant_name}".

Additional information or corrections are required before your
application can be approved.

Instructions:
{notes}

Please follow the instructions and contact FoodSwift support if
you need assistance with your application.

Regards,
FoodSwift Team
"""

                try:
                    send_mail(
                        subject=subject,
                        message=message.strip(),
                        from_email=settings.DEFAULT_FROM_EMAIL,
                        recipient_list=[owner.email],
                        fail_silently=False,
                    )
                    email_sent = True

                except Exception:
                    # Keep the saved admin decision even if email fails.
                    email_error = (
                        "The decision was saved, but the notification "
                        "email could not be sent."
                    )

            else:
                email_error = (
                    "The decision was saved, but the owner has no email address."
                )

            response_data = {
                "message": "Restaurant verification updated successfully.",
                "restaurant_id": restaurant.id,
                "name": restaurant.name,
                "verification_status": restaurant.verification_status,
                "verification_notes": restaurant.verification_notes,
                "verified_at": restaurant.verified_at,
                "is_active": restaurant.is_active,
                "owner_is_active": owner.is_active,
                "application_status": (
                    draft.status if draft else None
                ),
                "email_sent": email_sent,
            }

            if email_error:
                response_data["email_warning"] = email_error

            return Response(
                response_data,
                status=status.HTTP_200_OK,
            )

        except Restaurant.DoesNotExist:
            return Response(
                {"detail": "Restaurant not found."},
                status=status.HTTP_404_NOT_FOUND,
            )


# Backward-compatible admin creation endpoint
class AdminRestaurantCreateView(APIView):
    permission_classes = [IsSuperAdminOrStaffModulePermission]
    staff_module = "restaurants"
    staff_action = "create"

    def post(self, request):
        serializer = AdminRestaurantCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        restaurant = serializer.save()

        return Response(
            AdminRestaurantCreateSerializer(restaurant).data,
            status=status.HTTP_201_CREATED,
        )
