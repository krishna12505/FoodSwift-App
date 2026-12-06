import json
import logging
import os
import secrets
from datetime import timedelta
from decimal import Decimal
from urllib.request import Request, urlopen

from django.contrib.auth import get_user_model
from django.db import models, transaction
from django.db.models import Count, Sum, Q
from django.db.models.functions import TruncDate
from django.utils import timezone
from django.utils.dateparse import parse_date
from .services.admin_analytics import build_admin_report

from rest_framework import generics, serializers, status
from rest_framework.exceptions import (
    PermissionDenied,
    ValidationError,
    NotFound,
)
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import (
    IsCustomer,
    IsRestaurantOwner,
    IsDeliveryPartner,
    IsSuperAdminOrStaffModulePermission,
)
from apps.restaurants.models import Restaurant
from apps.menu.models import MenuItem
from .models import (
    Order,
    AbandonedCart,
    Coupon,
    DeliveryEarning,
)
from .serializers import OrderSerializer, CouponSerializer
from io import BytesIO
from django.http import HttpResponse
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter

logger = logging.getLogger(__name__)
def send_foodswift_order_webhook(order):
    webhook_url = os.getenv("N8N_WEBHOOK_URL")

    if not webhook_url:
        logger.warning("N8N_WEBHOOK_URL is not configured.")
        return
    payload = {
         "event" : "order.created",
         "order_id": order.id,
         "customer_name": order.customer.name,
         "customer_email": order.customer.email,
         "restaurant":order.restaurant.name,
         "total_amount":str(order.total_amount),
         "payment_method": order.payment_method,
         "status":order.status,
         "items": [
             {
                 "item_name": item.item_name,
                 "quantity":item.quantity,
                 "unit_price":str(item.unit_price),
                 "line_total":str(item.line_total)
             }
             for item in order.items.all()
         ],

     }

    data = json.dumps(payload).encode("utf-8")

    request = Request(webhook_url,
                      data = data,
                      headers={"Content-Type": "application/json"},
                      method = "POST",
                      )
    try:
        with urlopen(request, timeout=20) as response:
            logger.info(
                "FoodSwift webhook sent. Order ID: %s, HTTP status: %s",
                order.id,
                response.status,
            )

    except Exception:
        logger.exception(
            "FoodSwift webhook failed for order ID: %s",order.id,
        )



def send_foodswift_payment_webhook(order):
    webhook_url = os.getenv("N8N_PAYMENT_WEBHOOK_URL")

    if not webhook_url:
        logger.warning(
            "N8N_PAYMENT_WEBHOOK_URL is not configured."
        )
        return

    is_success = order.payment_status == "paid"

    payload = {
        "event": (
            "payment.success" if is_success
            else "payment.failed"
        ),
        "order_id": order.id,
        "payment_reference": f"MOCK-ORDER-{order.id}",
        "customer_name": order.customer.name,
        "customer_email": order.customer.email,
        "restaurant_name": order.restaurant.name,
        "payment_method": order.payment_method,
        "payment_status": (
            "SUCCESS" if is_success
            else "FAILURE"
        ),
        "order_payment_status": order.payment_status,
        "amount": str(order.total_amount),
        "order_status": order.status,
    }

    data = json.dumps(payload).encode("utf-8")

    request = Request(
        webhook_url,
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        with urlopen(request, timeout=20) as response:
            logger.info(
                "Payment webhook sent. Order ID: %s, HTTP status: %s",
                order.id,
                response.status,
            )

    except Exception:
        logger.exception(
            "Payment webhook failed for order ID: %s",
            order.id,
        )


class CartTrackingView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    def post(self, request):
        restaurant_id = request.data.get("restaurant_id")
        items = request.data.get("items", [])

        # Customer cleared the cart
        if not items:
            AbandonedCart.objects.filter(
                customer=request.user,
                is_active=True,
            ).update(is_active=False)

            return Response(
                {"message": "Cart cleared successfully."},
                status=status.HTTP_200_OK,
            )

        if not restaurant_id:
            raise ValidationError({
                "restaurant_id": "Restaurant ID is required."
            })

        if not isinstance(items, list):
            raise ValidationError({
                "items": "Items must be a list."
            })

        try:
            restaurant = Restaurant.objects.get(pk=restaurant_id)
        except Restaurant.DoesNotExist:
            raise NotFound("Restaurant not found.")

        if not restaurant.is_active or not restaurant.is_open:
            raise ValidationError({
                "restaurant": "This restaurant is unavailable."
            })

        seen = set()
        saved_items = []
        subtotal = Decimal("0.00")

        for item in items:
            menu_item_id = item.get("id")
            quantity = item.get("quantity")

            if not menu_item_id or not isinstance(quantity, int):
                raise ValidationError({
                    "items": "Each item needs a valid ID and quantity."
                })

            if quantity < 1:
                raise ValidationError({
                    "items": "Quantity must be at least 1."
                })

            if menu_item_id in seen:
                raise ValidationError({
                    "items": "Duplicate food items are not allowed."
                })

            seen.add(menu_item_id)

            try:
                food = MenuItem.objects.get(
                    pk=menu_item_id,
                    restaurant=restaurant,
                    is_available=True,
                )
            except MenuItem.DoesNotExist:
                raise ValidationError({
                    "items": f"Food item {menu_item_id} is unavailable."
                })

            line_total = food.price * quantity
            subtotal += line_total

            saved_items.append({
                "menu_item_id": food.id,
                "name": food.name,
                "price": str(food.price),
                "quantity": quantity,
                "line_total": str(line_total),
            })

        delivery_fee = Decimal("40.00")
        total_amount = subtotal + delivery_fee

        cart, created = AbandonedCart.objects.update_or_create(
            customer=request.user,
            defaults={
                "restaurant": restaurant,
                "items": saved_items,
                "subtotal": subtotal,
                "delivery_fee": delivery_fee,
                "total_amount": total_amount,
                "is_active": True,
                "reminder_sent_at": None,
            },
        )

        return Response({
            "message": "Cart saved successfully.",
            "cart_id": cart.id,
            "subtotal": str(cart.subtotal),
            "delivery_fee": str(cart.delivery_fee),
            "total_amount": str(cart.total_amount),
            "last_activity": cart.last_activity,
        }, status=status.HTTP_200_OK)


class OrderListCreateView(generics.ListCreateAPIView):
    """
    Customer order history:
    - Defaults to the last 3 months.
    - Supports date, status, restaurant and payment filters.
    - Supports newest, oldest, highest and lowest amount sorting.
    - Customers can access only their own orders.
    - Order creation remains unchanged.
    """

    serializer_class = OrderSerializer
    permission_classes = [IsAuthenticated, IsCustomer]

    def get_queryset(self):
        today = timezone.localdate()
        cutoff_date = today - timedelta(days=90)

        queryset = (
            Order.objects
            .filter(
                customer=self.request.user,
                created_at__date__gte=cutoff_date,
                created_at__date__lte=today,
            )
            .select_related(
                "restaurant",
                "customer",
                "delivery_partner",
            )
            .prefetch_related("items")
        )

        params = self.request.query_params

        # ------------------------------------------
        # 1. DATE PERIOD FILTER
        # ------------------------------------------

        period = params.get("period", "3months").strip().lower()

        period_days = {
            "7days": 7,
            "30days": 30,
            "3months": 90,
        }

        if period not in period_days:
            raise ValidationError({
                "period": (
                    "Choose 7days, 30days or 3months."
                )
            })

        period_start = today - timedelta(
            days=period_days[period]
        )

        # Never return orders older than the three-month history.
        period_start = max(period_start, cutoff_date)

        queryset = queryset.filter(
            created_at__date__gte=period_start
        )

        # ------------------------------------------
        # 2. CUSTOM DATE FILTER
        # ------------------------------------------

        start_value = params.get("start_date")
        end_value = params.get("end_date")

        start_date = (
            parse_date(start_value)
            if start_value else None
        )

        end_date = (
            parse_date(end_value)
            if end_value else None
        )

        if start_value and not start_date:
            raise ValidationError({
                "start_date": "Use YYYY-MM-DD format."
            })

        if end_value and not end_date:
            raise ValidationError({
                "end_date": "Use YYYY-MM-DD format."
            })

        if start_date and end_date and start_date > end_date:
            raise ValidationError({
                "date_range": (
                    "start_date cannot be after end_date."
                )
            })

        if start_date:
            if start_date < cutoff_date or start_date > today:
                raise ValidationError({
                    "start_date": (
                        "Choose a date within the last three months."
                    )
                })

            queryset = queryset.filter(
                created_at__date__gte=start_date
            )

        if end_date:
            if end_date < cutoff_date or end_date > today:
                raise ValidationError({
                    "end_date": (
                        "Choose a date within the last three months."
                    )
                })

            queryset = queryset.filter(
                created_at__date__lte=end_date
            )

        # ------------------------------------------
        # 3. ORDER STATUS FILTER
        # ------------------------------------------

        order_status = params.get("status", "").strip().lower()

        if order_status:
            valid_statuses = {
                value for value, label in Order.Status.choices
            }

            if order_status not in valid_statuses:
                raise ValidationError({
                    "status": (
                        "Invalid order status. Valid options: "
                        + ", ".join(sorted(valid_statuses))
                    )
                })

            queryset = queryset.filter(status=order_status)

        # ------------------------------------------
        # 4. PAYMENT STATUS FILTER
        # ------------------------------------------

        payment_status = (
            params.get("payment_status", "").strip().lower()
        )

        if payment_status:
            payment_field = Order._meta.get_field("payment_status")

            valid_payment_statuses = {
                value
                for value, label in payment_field.choices
            }

            if payment_status not in valid_payment_statuses:
                raise ValidationError({
                    "payment_status": (
                        "Invalid payment status. Valid options: "
                        + ", ".join(sorted(valid_payment_statuses))
                    )
                })

            queryset = queryset.filter(
                payment_status=payment_status
            )

        # ------------------------------------------
        # 5. RESTAURANT FILTER
        # ------------------------------------------

        restaurant_id = params.get("restaurant")

        if restaurant_id:
            if not restaurant_id.isdigit() or int(restaurant_id) < 1:
                raise ValidationError({
                    "restaurant": "Enter a valid restaurant ID."
                })

            queryset = queryset.filter(
                restaurant_id=int(restaurant_id)
            )

        # ------------------------------------------
        # 6. SORTING
        # ------------------------------------------

        sort_by = params.get("sort", "newest").strip().lower()

        sorting_options = {
            "newest": "-created_at",
            "oldest": "created_at",
            "highest_amount": "-total_amount",
            "lowest_amount": "total_amount",
        }

        if sort_by not in sorting_options:
            raise ValidationError({
                "sort": (
                    "Choose newest, oldest, highest_amount "
                    "or lowest_amount."
                )
            })

        return queryset.order_by(
            sorting_options[sort_by],
            "-id",
        )

    def perform_create(self, serializer):
        order = serializer.save()

        # Customer completed checkout.
        # Mark their abandoned cart inactive.
        AbandonedCart.objects.filter(
            customer=self.request.user,
            is_active=True,
        ).update(is_active=False)

        transaction.on_commit(
            lambda: send_foodswift_order_webhook(order)
        )

class OrderDetailView(generics.RetrieveAPIView):
    serializer_class = OrderSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user = self.request.user

        queryset = (
            Order.objects
            .select_related(
                "restaurant", "customer", "delivery_partner"
            )
            .prefetch_related("items")
        )

        # Super Admin
        if user.role == "admin" or user.is_superuser:
            return queryset

        # Staff access has already been checked by get_permissions()
        if user.role in ["staff", "support_manager", "support_agent"]:
            return queryset

        # Customer
        if user.role == "customer":
            return queryset.filter(customer=user)

        # Restaurant owner
        if user.role == "restaurant_owner":
            return queryset.filter(restaurant__owner=user)

        # Delivery partner
        if user.role == "delivery_partner":
            if (
                not user.is_active
                or user.delivery_partner_status != "approved"
            ):
                return Order.objects.none()

            return queryset.filter(delivery_partner=user)

        return Order.objects.none()
    def get_permissions(self):
        user = self.request.user

        if user.is_authenticated and user.role in [
            "staff",
            "support_manager",
            "support_agent",
        ]:
            self.staff_module = "orders"
            self.staff_action = "view"

            return [
                IsAuthenticated(),
                IsSuperAdminOrStaffModulePermission(),
            ]

        return super().get_permissions()


class CustomerCancelOrderView(APIView):
    """
    Allows a customer to cancel their own order
    only while it is placed or confirmed.
    """

    permission_classes = [IsAuthenticated, IsCustomer]

    CANCELLABLE_STATUSES = {
        Order.Status.PLACED,
        Order.Status.CONFIRMED,
    }

    def patch(self, request, pk):
        with transaction.atomic():
            try:
                order = (
                    Order.objects
                    .select_for_update()
                    .select_related(
                        "customer",
                        "restaurant",
                        "delivery_partner",
                    )
                    .get(
                        pk=pk,
                        customer=request.user,
                    )
                )
            except Order.DoesNotExist:
                raise NotFound("Order not found.")

            if order.status == Order.Status.CANCELLED:
                raise ValidationError({
                    "detail": "This order has already been cancelled."
                })

            if order.status not in self.CANCELLABLE_STATUSES:
                raise ValidationError({
                    "detail": (
                        "This order cannot be cancelled because "
                        "the restaurant has already started preparing it."
                    )
                })

            order.status = Order.Status.CANCELLED
            order.save(update_fields=["status", "updated_at"])

        return Response({
            "message": "Your order has been cancelled successfully.",
            "order": OrderSerializer(
                order,
                context={"request": request},
            ).data,
        }, status=status.HTTP_200_OK)


class MockPaymentView(APIView):
    """
    DEMO ONLY: Simulates payment success or failure.
    This endpoint does not process real money.
    """

    permission_classes = [IsAuthenticated, IsCustomer]

    def post(self, request, pk):
        outcome = request.data.get("outcome")

        if outcome not in {"success", "failure"}:
            raise ValidationError({
                "outcome": "Choose 'success' or 'failure'."
            })

        with transaction.atomic():
            try:
                order = (
                    Order.objects
                    .select_for_update()
                    .select_related(
                        "customer",
                        "restaurant",
                    )
                    .get(
                        pk=pk,
                        customer=request.user,
                    )
                )
            except Order.DoesNotExist:
                raise NotFound("Order not found.")

            if order.status == Order.Status.CANCELLED:
                raise ValidationError({
                    "detail": "Cancelled orders cannot be paid."
                })

            if order.payment_status == Order.PaymentStatus.PAID:
                raise ValidationError({
                    "detail": "This order has already been paid."
                })

            if order.payment_status == Order.PaymentStatus.REFUNDED:
                raise ValidationError({
                    "detail": "A refunded order cannot be paid again."
                })

            order.payment_method = "mock"

            if outcome == "success":
                order.payment_status = Order.PaymentStatus.PAID
            else:
                order.payment_status = Order.PaymentStatus.FAILED

            order.save(update_fields=[
                "payment_method",
                "payment_status",
                "updated_at",
            ])

            # Send webhook after either payment outcome.
            transaction.on_commit(
                lambda: send_foodswift_payment_webhook(order)
            )

            result = {
                "order_id": order.id,
                "payment_method": order.payment_method,
                "payment_status": order.payment_status,
                "total_amount": str(order.total_amount),
                "message": (
                    "Demo payment successful."
                    if outcome == "success"
                    else "Demo payment failed."
                ),
                "demo_mode": True,
            }

        return Response(result, status=status.HTTP_200_OK)



class RestaurantOrderListView(generics.ListAPIView):
    serializer_class = OrderSerializer
    permission_classes = [IsAuthenticated, IsRestaurantOwner]

    def get_queryset(self):
        return (
            Order.objects
            .filter(restaurant__owner=self.request.user)
            .select_related("restaurant", "customer", "delivery_partner")
            .prefetch_related("items")
        )


class DeliveryOrderListView(generics.ListAPIView):
    serializer_class = OrderSerializer
    permission_classes = [IsAuthenticated, IsDeliveryPartner]

    def get_queryset(self):
        return (
            Order.objects
            .filter(delivery_partner=self.request.user)
            .select_related("restaurant", "customer", "delivery_partner")
            .prefetch_related("items")
        )


class DeliveryLocationUpdateSerializer(serializers.Serializer):
    order_id = serializers.IntegerField(min_value=1)

    latitude = serializers.DecimalField(
        max_digits=10,
        decimal_places=7,
    )

    longitude = serializers.DecimalField(
        max_digits=11,
        decimal_places=7,
    )

    def validate_latitude(self, value):
        if value < Decimal("-90") or value > Decimal("90"):
            raise serializers.ValidationError(
                "Latitude must be between -90 and 90."
            )
        return value

    def validate_longitude(self, value):
        if value < Decimal("-180") or value > Decimal("180"):
            raise serializers.ValidationError(
                "Longitude must be between -180 and 180."
            )
        return value




class DeliveryLocationUpdateView(APIView):
    """
    Allows an assigned delivery partner to update their GPS location
    while travelling to the restaurant or customer.
    """

    permission_classes = [IsAuthenticated, IsDeliveryPartner]

    ACTIVE_TRACKING_STATUSES = {
        Order.Status.CONFIRMED,
        Order.Status.PREPARING,
        Order.Status.READY,
        Order.Status.OUT_FOR_DELIVERY,
    }

    def post(self, request):
        serializer = DeliveryLocationUpdateSerializer(
            data=request.data
        )
        serializer.is_valid(raise_exception=True)

        order_id = serializer.validated_data["order_id"]
        latitude = serializer.validated_data["latitude"]
        longitude = serializer.validated_data["longitude"]

        with transaction.atomic():
            try:
                order = (
                    Order.objects
                    .select_for_update()
                    .get(
                        pk=order_id,
                        delivery_partner=request.user,
                    )
                )
            except Order.DoesNotExist:
                raise NotFound(
                    "Order not found or not assigned to you."
                )

            if order.status not in self.ACTIVE_TRACKING_STATUSES:
                raise ValidationError({
                    "status": (
                        "GPS updates are allowed only for active "
                        "delivery orders."
                    )
                })

            order.delivery_latitude = latitude
            order.delivery_longitude = longitude
            order.delivery_location_updated_at = timezone.now()

            order.save(update_fields=[
                "delivery_latitude",
                "delivery_longitude",
                "delivery_location_updated_at",
                "updated_at",
            ])

        logger.info(
            "Delivery location updated. Order ID: %s, Partner ID: %s",
            order.id,
            request.user.id,
        )

        return Response({
            "message": "Delivery location updated successfully.",
            "order_id": order.id,
            "latitude": str(order.delivery_latitude),
            "longitude": str(order.delivery_longitude),
            "updated_at": order.delivery_location_updated_at,
        }, status=status.HTTP_200_OK)



class CustomerOrderTrackingView(APIView):
    """
    Allows the customer who owns an order, or an admin,
    to view the delivery partner's live location and route destination.
    """

    permission_classes = [IsAuthenticated]

    ACTIVE_TRACKING_STATUSES = {
        Order.Status.CONFIRMED,
        Order.Status.PREPARING,
        Order.Status.READY,
        Order.Status.OUT_FOR_DELIVERY,
    }

    def get(self, request, pk):
        user = request.user

        if user.role == "customer":
            queryset = Order.objects.filter(
                pk=pk,
                customer=user,
            )

        elif user.role == "admin" or user.is_superuser:
            queryset = Order.objects.filter(pk=pk)

        elif user.role in ["staff", "support_manager", "support_agent"]:
            self.staff_module = "orders"
            self.staff_action = "view"

            permission = IsSuperAdminOrStaffModulePermission()

            if not permission.has_permission(request, self):
                raise PermissionDenied(
                    "You do not have permission to view order tracking."
                )

            queryset = Order.objects.filter(pk=pk)

        else:
            raise PermissionDenied(
                "You are not allowed to view this order's tracking."
            )

        try:
            order = (
                queryset
                .select_related("delivery_partner", "restaurant")
                .get()
            )
        except Order.DoesNotExist:
            raise NotFound("Order not found.")

        # Tracking is available only when a partner is assigned
        # and the order is in an active delivery stage.
        tracking_active = (
            order.delivery_partner_id is not None
            and order.status in self.ACTIVE_TRACKING_STATUSES
        )

        location_available = (
            tracking_active
            and order.delivery_latitude is not None
            and order.delivery_longitude is not None
        )

        delivery_partner = None

        if order.delivery_partner:
            delivery_partner = {
                "id": order.delivery_partner.id,
                "name": (
                    order.delivery_partner.name
                    or order.delivery_partner.get_username()
                ),
            }

        location = None

        if location_available:
            location = {
                "latitude": str(order.delivery_latitude),
                "longitude": str(order.delivery_longitude),
                "updated_at": order.delivery_location_updated_at,
            }

        # Before pickup, the partner travels to the restaurant.
        # After pickup, the partner travels to the customer.
        if order.status == Order.Status.OUT_FOR_DELIVERY:
            tracking_stage = "to_customer"

            destination = {
                "type": "customer",
                "address": order.delivery_address,
            }

        else:
            tracking_stage = "to_restaurant"

            restaurant_address_parts = [
                order.restaurant.address,
                order.restaurant.city,
            ]

            restaurant_address = ", ".join(
                str(part).strip()
                for part in restaurant_address_parts
                if part and str(part).strip()
            )

            destination = {
                "type": "restaurant",
                "name": order.restaurant.name,
                "address": restaurant_address,
            }

        # Do not expose GPS coordinates when tracking is inactive.
        if not tracking_active:
            location = None
            destination = None
            tracking_stage = None

        return Response({
            "order_id": order.id,
            "status": order.status,
            "tracking_active": tracking_active,
            "tracking_stage": tracking_stage,
            "location_available": location_available,
            "delivery_partner": delivery_partner,
            "location": location,
            "destination": destination,
            "message": (
                "Delivery partner location available."
                if location_available
                else (
                    "Waiting for the delivery partner's location."
                    if tracking_active
                    else "Live tracking is not active for this order."
                )
            ),
        }, status=status.HTTP_200_OK)



class DeliveryEarningsView(APIView):
    permission_classes = [IsAuthenticated, IsDeliveryPartner]

    def get(self, request):
        partner = request.user
        today = timezone.localdate()
        month_start = today.replace(day=1)

        earnings = DeliveryEarning.objects.filter(
            delivery_partner=partner
        )

        # Earnings totals
        summary = earnings.aggregate(
            total_earnings=Sum("partner_earning"),
            pending_earnings=Sum(
                "partner_earning",
                filter=models.Q(
                    payout_status=DeliveryEarning.PAYOUT_PENDING
                ),
            ),
            paid_earnings=Sum(
                "partner_earning",
                filter=models.Q(
                    payout_status=DeliveryEarning.PAYOUT_PAID
                ),
            ),
        )

        today_earnings = earnings.filter(
            created_at__date=today
        ).aggregate(
            total=Sum("partner_earning")
        )["total"] or Decimal("0.00")

        monthly_earnings = earnings.filter(
            created_at__date__gte=month_start,
            created_at__date__lte=today,
        ).aggregate(
            total=Sum("partner_earning")
        )["total"] or Decimal("0.00")

        total_earnings = (
            summary["total_earnings"] or Decimal("0.00")
        )

        pending_earnings = (
            summary["pending_earnings"] or Decimal("0.00")
        )

        paid_earnings = (
            summary["paid_earnings"] or Decimal("0.00")
        )

        completed_deliveries = earnings.count()

        # Individual earnings history
        history = earnings.select_related(
            "order",
            "order__restaurant",
        ).order_by("-created_at")

        history_data = []

        for earning in history:
            history_data.append({
                "id": earning.id,
                "order_id": earning.order_id,
                "restaurant_name": earning.order.restaurant.name,
                "delivery_fee": str(earning.delivery_fee),
                "partner_share_percentage": str(
                    earning.partner_share_percentage
                ),
                "partner_earning": str(earning.partner_earning),
                "foodswift_share": str(earning.foodswift_share),
                "payout_status": earning.payout_status,
                "created_at": earning.created_at,
                "paid_at": earning.paid_at,
            })

        return Response({
            "summary": {
                "total_earnings": str(total_earnings),
                "today_earnings": str(today_earnings),
                "monthly_earnings": str(monthly_earnings),
                "pending_earnings": str(pending_earnings),
                "paid_earnings": str(paid_earnings),
                "completed_deliveries": completed_deliveries,
            },
            "history": history_data,
        }, status=status.HTTP_200_OK)


class OrderStatusUpdateSerializer(serializers.Serializer):
    status = serializers.ChoiceField(
        choices=Order.Status.choices
    )



class OrderStatusUpdateView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, pk):
        with transaction.atomic():
            user = request.user

            try:
                order = (
                    Order.objects
                    .select_for_update()
                    .select_related("restaurant", "delivery_partner")
                    .get(pk=pk)
                )
            except Order.DoesNotExist:
                raise NotFound("Order not found.")

            # Role-based permissions
            if user.role == "admin" or user.is_superuser:
                allowed_statuses = {
                    choice[0] for choice in Order.Status.choices
                }

            elif user.role in ["staff", "support_manager", "support_agent"]:
                self.staff_module = "orders"
                self.staff_action = "edit"

                permission = IsSuperAdminOrStaffModulePermission()

                if not permission.has_permission(request, self):
                    raise PermissionDenied(
                        "You do not have permission to update orders."
                    )

                allowed_statuses = {
                    Order.Status.CONFIRMED,
                    Order.Status.PREPARING,
                    Order.Status.READY,
                    Order.Status.CANCELLED,
                }

            elif user.role == "restaurant_owner":
                if order.restaurant.owner_id != user.id:
                    raise PermissionDenied(
                        "You cannot update this restaurant's order."
                    )

                allowed_statuses = {
                    Order.Status.CONFIRMED,
                    Order.Status.PREPARING,
                    Order.Status.READY,
                    Order.Status.CANCELLED,
                }

            elif user.role == "delivery_partner":
                if (
                    not user.is_active
                    or user.delivery_partner_status != "approved"
                ):
                    raise PermissionDenied(
                        "Your delivery partner account is not approved yet. "
                        "Please contact FoodSwift support."
                    )

                if order.delivery_partner_id != user.id:
                    raise PermissionDenied(
                        "This order is not assigned to you."
                    )

                allowed_statuses = {
                    Order.Status.OUT_FOR_DELIVERY,
                    Order.Status.DELIVERED,
                }

            else:
                raise PermissionDenied(
                    "You do not have permission to update order status."
                )
            serializer = OrderStatusUpdateSerializer(
                data=request.data
            )
            serializer.is_valid(raise_exception=True)

            new_status = serializer.validated_data["status"]

            if new_status not in allowed_statuses:
                raise PermissionDenied(
                    "Your role cannot set this order status."
                )

            # Valid order status transitions
            transitions = {
                Order.Status.PLACED: {
                    Order.Status.CONFIRMED,
                    Order.Status.CANCELLED,
                },
                Order.Status.CONFIRMED: {
                    Order.Status.PREPARING,
                    Order.Status.CANCELLED,
                },
                Order.Status.PREPARING: {
                    Order.Status.READY,
                },
                Order.Status.READY: {
                    Order.Status.OUT_FOR_DELIVERY,
                },
                Order.Status.OUT_FOR_DELIVERY: {
                    Order.Status.DELIVERED,
                },
                Order.Status.DELIVERED: set(),
                Order.Status.CANCELLED: set(),
            }

            if new_status not in transitions.get(order.status, set()):
                raise ValidationError({
                    "status": (
                        f"Cannot change order from '{order.status}' "
                        f"to '{new_status}'."
                    )
                })

            previous_status = order.status

            # A delivered order must have an assigned delivery partner.
            if (
                new_status == Order.Status.DELIVERED
                and not order.delivery_partner_id
            ):
                raise ValidationError({
                    "delivery_partner": (
                        "Assign a delivery partner before marking "
                        "this order as delivered."
                    )
                })

            # Update order status
            order.status = new_status
            order.save(update_fields=["status", "updated_at"])

            # Create delivery earnings exactly once.
            if (
                previous_status != Order.Status.DELIVERED
                and new_status == Order.Status.DELIVERED
            ):
                delivery_fee = order.delivery_fee

                partner_share_percentage = Decimal("80.00")

                partner_earning = (
                    delivery_fee
                    * partner_share_percentage
                    / Decimal("100.00")
                ).quantize(Decimal("0.01"))

                # Calculate FoodSwift's share from the remaining fee.
                foodswift_share = (
                    delivery_fee - partner_earning
                ).quantize(Decimal("0.01"))

                DeliveryEarning.objects.get_or_create(
                    order=order,
                    defaults={
                        "delivery_partner": order.delivery_partner,
                        "delivery_fee": delivery_fee,
                        "partner_share_percentage": (
                            partner_share_percentage
                        ),
                        "partner_earning": partner_earning,
                        "foodswift_share": foodswift_share,

                        # Demo mode: automatically mark payout as paid.
                        "payout_status": DeliveryEarning.PAYOUT_PAID,
                        "paid_at": timezone.now(),
                    },
                )

                logger.info(
                    "Delivery earning recorded. Order ID: %s, "
                    "Partner ID: %s, Partner earning: %s, "
                    "FoodSwift share: %s",
                    order.id,
                    order.delivery_partner_id,
                    partner_earning,
                    foodswift_share,
                )

                # Trigger n8n after successful database commit.
                transaction.on_commit(
                    lambda: send_foodswift_delivery_webhook(order)
                )

        return Response(
            OrderSerializer(
                order,
                context={"request": request},
            ).data,
            status=status.HTTP_200_OK,
        )



class DeliveryAssignmentSerializer(serializers.Serializer):
    delivery_partner_id = serializers.IntegerField(min_value=1)

    def validate_delivery_partner_id(self, value):
        User = get_user_model()

        try:
            partner = User.objects.get(
                pk=value,
                role="delivery_partner",
                is_active=True,
                delivery_partner_status="approved",
            )
        except User.DoesNotExist:
            raise ValidationError(
                "An active, approved delivery partner "
                "with this ID was not found."
            )

        return partner


class DeliveryAssignmentView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, pk):
        user = request.user

        try:
            order = Order.objects.select_related(
                "restaurant", "delivery_partner"
            ).get(pk=pk)
        except Order.DoesNotExist:
            raise NotFound("Order not found.")

        is_admin = (
            user.role == "admin"
            or user.is_superuser
        )

        is_staff_allowed = False

        if user.role in ["staff", "support_manager", "support_agent"]:
            self.staff_module = "orders"
            self.staff_action = "edit"

            permission = IsSuperAdminOrStaffModulePermission()

            is_staff_allowed = permission.has_permission(
                request,
                self,
            )

        is_owner = (
            user.role == "restaurant_owner"
            and order.restaurant.owner_id == user.id
        )

        if not (is_admin or is_staff_allowed or is_owner):
            raise PermissionDenied(
                "Only the restaurant owner or admin can assign "
                "a delivery partner."
            )

        if order.status not in {
            Order.Status.CONFIRMED,
            Order.Status.PREPARING,
            Order.Status.READY,
        }:
            raise ValidationError({
                "status": (
                    "A delivery partner can only be assigned "
                    "to an active order."
                )
            })

        serializer = DeliveryAssignmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        new_partner = serializer.validated_data["delivery_partner_id"]

        # Clear old GPS data if the assigned partner changes.
        if order.delivery_partner_id != new_partner.id:
            order.delivery_latitude = None
            order.delivery_longitude = None
            order.delivery_location_updated_at = None

        order.delivery_partner = new_partner

        order.save(update_fields=[
            "delivery_partner",
            "delivery_latitude",
            "delivery_longitude",
            "delivery_location_updated_at",
            "updated_at",
        ])

        return Response(
            OrderSerializer(
                order,
                context={"request": request},
            ).data,
            status=status.HTTP_200_OK,
        )


class AvailableDeliveryPartnersView(APIView):
    permission_classes = [IsAuthenticated, IsRestaurantOwner]

    def get(self, request):
        User = get_user_model()

        partners = User.objects.filter(
            role="delivery_partner",
            is_active=True,
            delivery_partner_status="approved",
        ).order_by("name", "email")

        data = [
            {
                "id": partner.id,
                "name": partner.name or partner.get_username(),
                "email": partner.email,
            }
            for partner in partners
        ]

        return Response(data, status=status.HTTP_200_OK)


class AdminOrderListView(APIView):

    permission_classes = [
        IsAuthenticated,
        IsSuperAdminOrStaffModulePermission,
    ]

    staff_module = "orders"
    staff_action = "view"

    def get(self, request):
        orders = (
            Order.objects
            .select_related(
                "customer",
                "restaurant",
                "delivery_partner",
            )
            .prefetch_related("items")
        )

        order_data = []

        for order in orders:
            order_data.append({
                "id": order.id,
                "customer": {
                    "id": order.customer.id,
                    "name": order.customer.name,
                    "email": order.customer.email,
                },
                "restaurant": {
                    "id": order.restaurant.id,
                    "name": order.restaurant.name,
                },
                "delivery_partner": (
                    {
                        "id": order.delivery_partner.id,
                        "name": order.delivery_partner.name,
                        "email": order.delivery_partner.email,
                    }
                    if order.delivery_partner else None
                ),
                "delivery_address": order.delivery_address,
                "customer_phone": order.customer_phone,
                "subtotal": str(order.subtotal),
                "delivery_fee": str(order.delivery_fee),
                "total_amount": str(order.total_amount),
                "status": order.status,
                "payment_status": order.payment_status,
                "payment_method": order.payment_method,
                "notes": order.notes,
                "created_at": order.created_at,
                "updated_at": order.updated_at,
                "items": [
                    {
                        "id": item.id,
                        "menu_item_id": item.menu_item_id,
                        "item_name": item.item_name,
                        "unit_price": str(item.unit_price),
                        "quantity": item.quantity,
                        "line_total": str(item.line_total),
                    }
                    for item in order.items.all()
                ],
            })

        return Response(order_data)


class AdminOrderExportExcelView(APIView):

    permission_classes = [
        IsAuthenticated,
        IsSuperAdminOrStaffModulePermission,
    ]

    staff_module = "orders"
    staff_action = "view"
    def get(self, request):
        # Get all orders with related database records.
        orders = (
            Order.objects
            .select_related(
                "customer",
                "restaurant",
                "delivery_partner",
            )
            .prefetch_related("items")
            .order_by("-created_at")
        )

        # Optional date filters: ?start_date=2026-12-01&end_date=2026-12-02
        start_value = request.query_params.get("start_date")
        end_value = request.query_params.get("end_date")

        start_date = parse_date(start_value) if start_value else None
        end_date = parse_date(end_value) if end_value else None

        if start_value and not start_date:
            return Response(
                {"detail": "Invalid start_date. Use YYYY-MM-DD."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if end_value and not end_date:
            return Response(
                {"detail": "Invalid end_date. Use YYYY-MM-DD."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if start_date and end_date and start_date > end_date:
            return Response(
                {"detail": "start_date cannot be after end_date."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if start_date:
            orders = orders.filter(created_at__date__gte=start_date)

        if end_date:
            orders = orders.filter(created_at__date__lte=end_date)

        # Create Excel workbook.
        workbook = Workbook()

        # Sheet 1: Order summary.
        sheet = workbook.active
        sheet.title = "Orders"

        headers = [
            "Order ID",
            "Customer",
            "Customer Email",
            "Restaurant",
            "Delivery Partner",
            "Subtotal",
            "Discount",
            "Delivery Fee",
            "Total Amount",
            "Order Status",
            "Payment Status",
            "Payment Method",
            "Order Date",
        ]

        sheet.append(headers)

        for order in orders:
            sheet.append([
                order.id,
                order.customer.name or order.customer.get_username(),
                order.customer.email,
                order.restaurant.name,
                (
                    order.delivery_partner.name
                    if order.delivery_partner else "Not Assigned"
                ),
                float(order.subtotal),
                float(order.discount_amount),
                float(order.delivery_fee),
                float(order.total_amount),
                order.get_status_display(),
                order.get_payment_status_display(),
                order.payment_method,
                timezone.localtime(order.created_at).replace(tzinfo=None),
            ])

        # Sheet 2: Individual food items.
        items_sheet = workbook.create_sheet("Order Items")

        items_sheet.append([
            "Order ID",
            "Food Item",
            "Unit Price",
            "Quantity",
            "Line Total",
        ])

        for order in orders:
            for item in order.items.all():
                items_sheet.append([
                    order.id,
                    item.item_name,
                    float(item.unit_price),
                    item.quantity,
                    float(item.line_total),
                ])

        # Format both sheets.
        for ws in workbook.worksheets:
            ws.freeze_panes = "A2"
            ws.auto_filter.ref = ws.dimensions

            for cell in ws[1]:
                cell.font = Font(bold=True, color="FFFFFF")
                cell.fill = PatternFill(
                    fill_type="solid",
                    fgColor="F97316",
                )
                cell.alignment = Alignment(horizontal="center")

            for column_cells in ws.columns:
                column_letter = get_column_letter(
                    column_cells[0].column
                )

                max_length = max(
                    len(str(cell.value or ""))
                    for cell in column_cells
                )

                ws.column_dimensions[column_letter].width = min(
                    max_length + 3,
                    35,
                )

        # Format monetary columns.
        for row in sheet.iter_rows(min_row=2):
            for cell in row[5:9]:
                cell.number_format = '"₹"#,##0.00'

        for row in items_sheet.iter_rows(min_row=2):
            for cell in (row[2], row[4]):
                cell.number_format = '"₹"#,##0.00'

        # Save workbook in memory.
        output = BytesIO()
        workbook.save(output)
        output.seek(0)

        # Return downloadable Excel file.
        response = HttpResponse(
            output.getvalue(),
            content_type=(
                "application/vnd.openxmlformats-officedocument."
                "spreadsheetml.sheet"
            ),
        )

        response["Content-Disposition"] = (
            'attachment; filename="FoodSwift_Orders.xlsx"'
        )

        return response



class AdminReportsView(APIView):

    permission_classes = [
        IsAuthenticated,
        IsSuperAdminOrStaffModulePermission,
    ]

    staff_module = "reports"
    staff_action = "view"

    def get(self, request):
        start_value = request.query_params.get("start_date")
        end_value = request.query_params.get("end_date")

        start_date = parse_date(start_value) if start_value else None
        end_date = parse_date(end_value) if end_value else None

        if start_value and not start_date:
            return Response(
                {"detail": "Invalid start_date. Use YYYY-MM-DD."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if end_value and not end_date:
            return Response(
                {"detail": "Invalid end_date. Use YYYY-MM-DD."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if start_date and end_date and start_date > end_date:
            return Response(
                {"detail": "start_date cannot be after end_date."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        report = build_admin_report(
            start_date=start_date.isoformat() if start_date else None,
            end_date=end_date.isoformat() if end_date else None,
        )

        return Response(
            report,
            status=status.HTTP_200_OK,
        )



class N8nAbandonedCartListView(APIView):
    authentication_classes = []
    permission_classes = []

    def get(self, request):
        expected_secret = os.getenv("N8N_CART_SECRET")
        provided_secret = request.headers.get("X-N8N-CART-SECRET", "")

        if not expected_secret or not secrets.compare_digest(
            expected_secret, provided_secret
        ):
            return Response(
                {"error": "Unauthorized"},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        inactive_time = timezone.now() - timedelta(minutes=30)

        carts = AbandonedCart.objects.filter(
            is_active=True,
            reminder_sent_at__isnull=True,
            last_activity__lte=inactive_time,
        ).select_related("customer", "restaurant")

        results = []

        for cart in carts:
            results.append({
                "cart_id": cart.id,
                "customer_name": cart.customer.name,
                "customer_email": cart.customer.email,
                "restaurant_name": (
                    cart.restaurant.name if cart.restaurant else "FoodSwift"
                ),
                "items": cart.items,
                "total_amount": str(cart.total_amount),
                "last_activity": cart.last_activity,
            })

        return Response({
            "count": len(results),
            "carts": results,
        })


class N8nMarkCartReminderSentView(APIView):
    authentication_classes = []
    permission_classes = []

    def post(self, request):
        expected_secret = os.getenv("N8N_CART_SECRET")
        provided_secret = request.headers.get("X-N8N-CART-SECRET", "")

        if not expected_secret or not secrets.compare_digest(
            expected_secret, provided_secret
        ):
            return Response(
                {"error": "Unauthorized"},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        cart_id = request.data.get("cart_id")

        if not cart_id:
            return Response(
                {"error": "cart_id is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        updated = AbandonedCart.objects.filter(
            id=cart_id,
            is_active=True,
            reminder_sent_at__isnull=True,
        ).update(reminder_sent_at=timezone.now())

        if not updated:
            return Response(
                {"error": "Cart not found or reminder already sent"},
                status=status.HTTP_404_NOT_FOUND,
            )

        return Response({
            "message": "Reminder marked as sent successfully."
        })



def send_foodswift_delivery_webhook(order):
    webhook_url = os.getenv("N8N_DELIVERY_WEBHOOK_URL")
    webhook_secret = os.getenv("N8N_DELIVERY_WEBHOOK_SECRET")

    if not webhook_url or not webhook_secret:
        logger.warning(
            "Delivery webhook URL or secret is not configured."
        )
        return
    frontend_url = os.getenv(
            "FRONTEND_URL",
            "http://localhost:5173"
        ).rstrip("/")
    payload = {
        "event": "order.delivered",
        "order_id": order.id,
        "rating_url": f"{frontend_url}/rate-order/{order.id}",
        "customer_name": order.customer.name,
        "customer_email": order.customer.email,
        "restaurant_name": order.restaurant.name,
        "total_amount": str(order.total_amount),
        "payment_status": order.payment_status,
        "status": order.status,
        "delivered_at": timezone.now().isoformat(),
        "items": [
            {
                "item_name": item.item_name,
                "quantity": item.quantity,
                "unit_price": str(item.unit_price),
                "line_total": str(item.line_total),
            }
            for item in order.items.all()
        ],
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
        with urlopen(request, timeout=20) as response:
            logger.info(
                "Delivery webhook sent. Order ID: %s, HTTP status: %s",
                order.id,
                response.status,
            )

    except Exception:
        logger.exception(
            "Delivery webhook failed for order ID: %s",
            order.id,
        )


class AdminCouponListCreateView(generics.ListCreateAPIView):

    queryset = Coupon.objects.all().order_by("-created_at")
    serializer_class = CouponSerializer

    permission_classes = [
        IsAuthenticated,
        IsSuperAdminOrStaffModulePermission,
    ]

    # Check the dedicated Coupons module permissions.
    staff_module = "coupons"

    def get_permissions(self):
        self.staff_action = (
            "create" if self.request.method == "POST"
            else "view"
        )

        return super().get_permissions()


class AdminCouponDetailView(generics.RetrieveUpdateDestroyAPIView):

    queryset = Coupon.objects.all()
    serializer_class = CouponSerializer

    permission_classes = [
        IsAuthenticated,
        IsSuperAdminOrStaffModulePermission,
    ]

    # Check the dedicated Coupons module permissions.
    staff_module = "coupons"

    def get_permissions(self):
        action_map = {
            "GET": "view",
            "HEAD": "view",
            "OPTIONS": "view",
            "PUT": "edit",
            "PATCH": "edit",
            "DELETE": "delete",
        }

        self.staff_action = action_map.get(
            self.request.method,
            "view",
        )

        return super().get_permissions()




class CouponValidationView(APIView):
    """
    Validates a coupon against the customer's cart.
    Does not create an order or increment coupon usage.
    """

    permission_classes = [IsAuthenticated, IsCustomer]

    def post(self, request):
        coupon_code = str(
            request.data.get("coupon_code", "")
        ).strip().upper()

        if not coupon_code:
            raise ValidationError({
                "coupon_code": "Please enter a coupon code."
            })

        restaurant_id = request.data.get("restaurant")
        items_data = request.data.get("items", [])

        if not restaurant_id:
            raise ValidationError({
                "restaurant": "Restaurant ID is required."
            })

        if not isinstance(items_data, list) or not items_data:
            raise ValidationError({
                "items": "Add at least one food item."
            })

        try:
            restaurant = Restaurant.objects.get(pk=restaurant_id)
        except (Restaurant.DoesNotExist, ValueError, TypeError):
            raise ValidationError({
                "restaurant": "Invalid restaurant ID."
            })

        if not restaurant.is_active or not restaurant.is_open:
            raise ValidationError({
                "restaurant": "This restaurant is currently unavailable."
            })

        # Convert cart items into the format expected by
        # OrderSerializer's existing validation methods.
        normalized_items = []

        for item in items_data:
            if not isinstance(item, dict):
                raise ValidationError({
                    "items": "Invalid cart item."
                })

            menu_item_id = item.get("menu_item")
            quantity = item.get("quantity")

            if (
                not isinstance(quantity, int)
                or isinstance(quantity, bool)
                or quantity < 1
            ):
                raise ValidationError({
                    "items": "Each item must have a valid quantity."
                })

            try:
                food = MenuItem.objects.get(
                    pk=menu_item_id,
                    restaurant=restaurant,
                    is_available=True,
                )
            except (MenuItem.DoesNotExist, ValueError, TypeError):
                raise ValidationError({
                    "items": f"Food item {menu_item_id} is unavailable."
                })

            normalized_items.append({
                "menu_item": food,
                "quantity": quantity,
            })

        # Reuse the existing subtotal and coupon validation logic.
        order_serializer = OrderSerializer(
            context={"request": request}
        )

        order_serializer.validate_items(normalized_items)

        subtotal = order_serializer.calculate_subtotal(
            normalized_items
        )

        coupon = Coupon.objects.filter(
            code__iexact=coupon_code
        ).first()

        if not coupon:
            raise ValidationError({
                "coupon_code": "Invalid coupon code."
            })

        discount_amount = order_serializer.validate_coupon(
            coupon,
            request.user,
            subtotal,
        )

        delivery_fee = Decimal("40.00")
        total_amount = subtotal - discount_amount + delivery_fee

        return Response({
            "message": "Coupon applied successfully.",
            "coupon_code": coupon.code,
            "discount_type": coupon.discount_type,
            "discount_value": str(coupon.discount_value),
            "subtotal": str(subtotal),
            "discount_amount": str(discount_amount),
            "delivery_fee": str(delivery_fee),
            "total_amount": str(total_amount),
        }, status=status.HTTP_200_OK)

class AvailableCouponsView(APIView):
    """
    Returns active coupons that the authenticated customer
    is still eligible to use.
    """

    permission_classes = [IsAuthenticated, IsCustomer]

    def get(self, request):
        now = timezone.now()

        coupons = Coupon.objects.filter(
            is_active=True,
            start_date__lte=now,
            expiry_date__gte=now,
        ).filter(
            Q(usage_limit__isnull=True)
            | Q(usage_count__lt=models.F("usage_limit"))
        ).order_by("-created_at")

        available_coupons = []

        for coupon in coupons:
            # Check how many times this customer has used this coupon.
            customer_usage = coupon.orders.filter(
                customer=request.user
            ).count()

            if customer_usage >= coupon.per_customer_limit:
                continue

            available_coupons.append({
                "id": coupon.id,
                "code": coupon.code,
                "description": coupon.description,
                "discount_type": coupon.discount_type,
                "discount_value": str(coupon.discount_value),
                "minimum_order_amount": str(
                    coupon.minimum_order_amount
                ),
                "maximum_discount": (
                    str(coupon.maximum_discount)
                    if coupon.maximum_discount is not None
                    else None
                ),
                "expiry_date": coupon.expiry_date.isoformat(),
                "remaining_uses": (
                    coupon.usage_limit - coupon.usage_count
                    if coupon.usage_limit is not None
                    else None
                ),
                "customer_uses_remaining": (
                    coupon.per_customer_limit - customer_usage
                ),
            })

        return Response({
            "count": len(available_coupons),
            "coupons": available_coupons,
        }, status=status.HTTP_200_OK)