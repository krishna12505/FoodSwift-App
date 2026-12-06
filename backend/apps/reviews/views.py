
import json
import logging
import os

from urllib.request import Request, urlopen

from django.shortcuts import get_object_or_404
from django.db import transaction
from django.db.models import Avg, Count, Q

from rest_framework import status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import (
    AllowAny,
    IsAuthenticated,
)

from apps.accounts.permissions import (
    IsSuperAdminOrStaffModulePermission,
)

from .models import (
    AdminNotification,
    FoodRating,
    OrderFeedback,
)

from apps.menu.models import MenuItem
from apps.orders.models import Order

from .serializers import (
    FoodRatingSerializer,
    OrderFeedbackSerializer,
)


logger = logging.getLogger(__name__)


# ==========================================
# N8N FEEDBACK WEBHOOK
# ==========================================

def send_foodswift_feedback_webhook(feedback):

    webhook_url = os.getenv("N8N_FEEDBACK_WEBHOOK_URL")
    webhook_secret = os.getenv("N8N_DELIVERY_WEBHOOK_SECRET")

    if not webhook_url or not webhook_secret:
        logger.warning(
            "Feedback webhook URL or secret is not configured."
        )
        return

    payload = {
        "event": "order.feedback_submitted",
        "feedback_id": feedback.id,
        "order_id": feedback.order_id,
        "customer_name": feedback.customer.name,
        "customer_email": feedback.customer.email,
        "restaurant_name": feedback.order.restaurant.name,
        "rating": feedback.rating,
        "review": feedback.review or "",
        "created_at": feedback.created_at.isoformat(),
    }

    data = json.dumps(payload).encode("utf-8")

    request = Request(
        webhook_url,
        data=data,
        headers={
            "Content-Type": "application/json",
            "X-FOODSWIFT-WEBHOOK-SECRET": webhook_secret,
        },
        method="POST",
    )

    try:
        with urlopen(request, timeout=5) as response:
            logger.info(
                "Feedback webhook sent for order %s. HTTP status: %s",
                feedback.order_id,
                response.status,
            )

    except Exception:
        logger.exception(
            "Feedback webhook failed for order %s",
            feedback.order_id,
        )


# ==========================================
# CUSTOMER FOOD ITEM RATING
# ==========================================

class FoodRatingView(APIView):

    def get_permissions(self):
        if self.request.method == "GET":
            return [AllowAny()]

        return [IsAuthenticated()]

    def get(self, request, food_item_id):

        food_item = get_object_or_404(
            MenuItem,
            id=food_item_id,
        )

        ratings = FoodRating.objects.filter(
            food_item=food_item
        ).select_related("customer")

        summary = ratings.aggregate(
            average_rating=Avg("rating"),
            rating_count=Count("id"),
        )

        serializer = FoodRatingSerializer(
            ratings,
            many=True,
        )

        return Response({
            "food_item_id": food_item.id,
            "food_item_name": food_item.name,
            "average_rating": round(
                summary["average_rating"] or 0, 1
            ),
            "rating_count": summary["rating_count"],
            "reviews": serializer.data,
        })

    def post(self, request, food_item_id):

        if getattr(request.user, "role", None) != "customer":
            return Response(
                {"detail": "Only customers can rate food items."},
                status=status.HTTP_403_FORBIDDEN,
            )

        food_item = get_object_or_404(
            MenuItem,
            id=food_item_id,
        )

        serializer = FoodRatingSerializer(
            data={
                **request.data,
                "food_item": food_item.id,
            }
        )

        serializer.is_valid(raise_exception=True)

        rating, created = FoodRating.objects.update_or_create(
            food_item=food_item,
            customer=request.user,
            defaults={
                "rating": serializer.validated_data["rating"],
                "review": serializer.validated_data.get(
                    "review", ""
                ),
            },
        )

        response_serializer = FoodRatingSerializer(rating)

        return Response(
            {
                "message": (
                    "Rating submitted successfully."
                    if created
                    else "Rating updated successfully."
                ),
                "rating": response_serializer.data,
            },
            status=(
                status.HTTP_201_CREATED
                if created
                else status.HTTP_200_OK
            ),
        )


# ==========================================
# CUSTOMER ORDER FEEDBACK
# ==========================================

class OrderFeedbackView(APIView):

    permission_classes = [IsAuthenticated]

    def get_order(self, request, order_id):

        if getattr(request.user, "role", None) != "customer":
            return None

        return get_object_or_404(
            Order,
            id=order_id,
            customer=request.user,
        )

    def get(self, request, order_id):

        order = self.get_order(request, order_id)

        if order is None:
            return Response(
                {
                    "detail": "Only customers can access order feedback."
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        if order.status != "delivered":
            return Response(
                {
                    "detail": "Feedback is available only after delivery."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        feedback = OrderFeedback.objects.filter(
            order=order
        ).select_related("customer").first()

        if feedback is None:
            return Response({
                "has_rated": False,
                "feedback": None,
                "message": "You can now rate your delivered order.",
            })

        return Response({
            "has_rated": True,
            "feedback": OrderFeedbackSerializer(feedback).data,
        })

    def post(self, request, order_id):

        order = self.get_order(request, order_id)

        if order is None:
            return Response(
                {
                    "detail": "Only customers can submit order feedback."
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        if order.status != "delivered":
            return Response(
                {
                    "detail": "You can rate an order only after delivery."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if OrderFeedback.objects.filter(order=order).exists():
            return Response(
                {
                    "detail": "You have already rated this order."
                },
                status=status.HTTP_409_CONFLICT,
            )

        serializer = OrderFeedbackSerializer(
            data=request.data
        )

        serializer.is_valid(raise_exception=True)

        feedback = serializer.save(
            order=order,
            customer=request.user,
        )

        # Create an in-app admin notification for ratings below 3.
        if feedback.rating < 3:
            AdminNotification.objects.create(
                title="Low Customer Rating",
                message=(
                    f"{feedback.customer.name} submitted a "
                    f"{feedback.rating}/5 rating for Order "
                    f"#{feedback.order_id}."
                ),
                notification_type="low_rating",
                order=feedback.order,
                customer=feedback.customer,
                rating=feedback.rating,
            )

        # Trigger n8n only after feedback is committed.
        transaction.on_commit(
            lambda: send_foodswift_feedback_webhook(feedback)
        )

        return Response(
            {
                "message": "Order feedback submitted successfully.",
                "feedback": OrderFeedbackSerializer(feedback).data,
            },
            status=status.HTTP_201_CREATED,
        )


# ==========================================
# ADMIN FOOD RATINGS
# ==========================================

class AdminFoodRatingListView(APIView):

    permission_classes = [IsSuperAdminOrStaffModulePermission]
    staff_module = "reviews"

    def get(self, request):

        ratings = FoodRating.objects.select_related(
            "customer",
            "food_item",
        ).all()

        search = request.query_params.get(
            "search", ""
        ).strip()

        if search:
            ratings = ratings.filter(
                Q(customer__name__icontains=search)
                | Q(customer__email__icontains=search)
                | Q(food_item__name__icontains=search)
                | Q(review__icontains=search)
            )

        rating_value = request.query_params.get(
            "rating", ""
        ).strip()

        if rating_value:

            if rating_value not in {"1", "2", "3", "4", "5"}:
                return Response(
                    {
                        "detail": "Rating must be between 1 and 5."
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            ratings = ratings.filter(
                rating=int(rating_value)
            )

        summary = ratings.aggregate(
            average_rating=Avg("rating"),
            total_reviews=Count("id"),
        )

        serializer = FoodRatingSerializer(
            ratings,
            many=True,
        )

        return Response({
            "total_reviews": summary["total_reviews"],
            "average_rating": round(
                summary["average_rating"] or 0, 1
            ),
            "reviews": serializer.data,
        })


class AdminFoodRatingDetailView(APIView):

    permission_classes = [IsSuperAdminOrStaffModulePermission]
    staff_module = "reviews"

    def delete(self, request, rating_id):

        rating = get_object_or_404(
            FoodRating,
            id=rating_id,
        )

        rating.delete()

        return Response(
            {"message": "Review deleted successfully."},
            status=status.HTTP_200_OK,
        )


# ==========================================
# ADMIN NOTIFICATIONS
# ==========================================

class AdminNotificationListView(APIView):

    permission_classes = [IsSuperAdminOrStaffModulePermission]
    staff_module = "reviews"
    staff_action = "view"

    def get(self, request):

        notifications = AdminNotification.objects.select_related(
            "customer",
            "order",
        ).all()

        unread_count = notifications.filter(
            is_read=False
        ).count()

        notification_data = []

        for notification in notifications:

            notification_data.append({
                "id": notification.id,
                "title": notification.title,
                "message": notification.message,
                "notification_type": notification.notification_type,
                "order_id": notification.order_id,
                "customer_id": notification.customer_id,
                "customer_name": (
                    notification.customer.name
                    if notification.customer else None
                ),
                "rating": notification.rating,
                "is_read": notification.is_read,
                "created_at": notification.created_at,
            })

        return Response({
            "unread_count": unread_count,
            "total_notifications": notifications.count(),
            "notifications": notification_data,
        })


class AdminNotificationReadView(APIView):

    permission_classes = [IsSuperAdminOrStaffModulePermission]
    staff_module = "notifications"
    staff_action = "manage"

    def post(self, request, notification_id):

        notification = get_object_or_404(
            AdminNotification,
            id=notification_id,
        )

        notification.is_read = True
        notification.save(update_fields=["is_read"])

        return Response({
            "message": "Notification marked as read.",
            "notification_id": notification.id,
            "is_read": notification.is_read,
        })
