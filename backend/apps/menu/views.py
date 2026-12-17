
from django.db.models import Q, Sum

from rest_framework import generics
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.exceptions import PermissionDenied

from .models import MenuItem
from .serializers import MenuItemSerializer


class IsRestaurantOwner(IsAuthenticated):

    def has_permission(self, request, view):
        return (
            super().has_permission(request, view)
            and request.user.role == "restaurant_owner"
        )


class RestaurantMenuListView(generics.ListAPIView):

    serializer_class = MenuItemSerializer
    permission_classes = [AllowAny]

    def get_queryset(self):

        queryset = MenuItem.objects.filter(
            is_available=True,
            restaurant__is_active=True,
        ).select_related("restaurant")

        # Filter by restaurant
        restaurant_id = self.request.query_params.get("restaurant")

        if restaurant_id:
            queryset = queryset.filter(
                restaurant_id=restaurant_id
            )

        # Search food items
        search = self.request.query_params.get("search", "").strip()

        if search:
            queryset = queryset.filter(
                Q(name__icontains=search)
                | Q(description__icontains=search)
                | Q(category__icontains=search)
                | Q(restaurant__name__icontains=search)
            )

        # Filter vegetarian / non-vegetarian
        food_type = self.request.query_params.get("food_type")

        if food_type in ["veg", "non_veg"]:
            queryset = queryset.filter(food_type=food_type)

        return queryset



class OwnerMenuListCreateView(generics.ListCreateAPIView):

    serializer_class = MenuItemSerializer
    permission_classes = [IsRestaurantOwner]

    def get_queryset(self):
        return MenuItem.objects.filter(
            restaurant__owner=self.request.user,
            restaurant__is_active=True,
            restaurant__verification_status="approved",
        ).select_related("restaurant")

    def perform_create(self, serializer):

        restaurant = serializer.validated_data["restaurant"]

        if restaurant.owner_id != self.request.user.id:
            raise PermissionDenied(
                "You can only add menu items to your own restaurant."
            )

        if (
            not restaurant.is_active
            or restaurant.verification_status != "approved"
        ):
            raise PermissionDenied(
                "Your restaurant must be approved before managing menu items."
            )

        serializer.save()




class OwnerMenuDetailView(generics.RetrieveUpdateDestroyAPIView):

    serializer_class = MenuItemSerializer
    permission_classes = [IsRestaurantOwner]

    def get_queryset(self):
        return MenuItem.objects.filter(
            restaurant__owner=self.request.user,
            restaurant__is_active=True,
            restaurant__verification_status="approved",
        ).select_related("restaurant")



class RecommendedMenuItemsView(generics.ListAPIView):
    """
    Return personalized recommendations for customers
    and popular food items for guests.

    Returns up to 10 unique food items.
    """

    serializer_class = MenuItemSerializer
    permission_classes = [AllowAny]

    RECOMMENDATION_LIMIT = 10

    def get_queryset(self):
        from apps.orders.models import OrderItem

        limit = self.RECOMMENDATION_LIMIT

        # Only recommend available food from approved restaurants.
        base_queryset = MenuItem.objects.filter(
            is_available=True,
            restaurant__is_active=True,
            restaurant__verification_status="approved",
        ).select_related("restaurant")

        # Rank food using quantities from delivered orders.
        popular_queryset = (
            base_queryset
            .annotate(
                recommendation_popularity=Sum(
                    "order_items__quantity",
                    filter=Q(
                        order_items__order__status="delivered"
                    ),
                )
            )
            .order_by(
                "-recommendation_popularity",
                "-created_at",
                "id",
            )
        )

        user = self.request.user

        # Guests and non-customer accounts get popular dishes.
        if (
            not user.is_authenticated
            or getattr(user, "role", None) != "customer"
        ):
            return popular_queryset[:limit]

        # Get this customer's delivered order history.
        order_history = OrderItem.objects.filter(
            order__customer=user,
            order__status="delivered",
        )

        # Identify the customer's most frequently ordered categories.
        preferred_categories = list(
            order_history
            .values("menu_item__category")
            .annotate(total_quantity=Sum("quantity"))
            .order_by("-total_quantity")
            .values_list("menu_item__category", flat=True)
        )

        # Customers without order history get popular dishes.
        if not preferred_categories:
            return popular_queryset[:limit]

        # Recommend dishes from preferred categories.
        personalized_items = popular_queryset.filter(
            category__in=preferred_categories
        )

        recommendations = list(
            personalized_items[:limit]
        )

        # Fill remaining positions with other popular dishes.
        if len(recommendations) < limit:
            selected_ids = [
                item.id for item in recommendations
            ]

            remaining_items = popular_queryset.exclude(
                id__in=selected_ids
            )

            recommendations.extend(
                list(
                    remaining_items[:limit - len(recommendations)]
                )
            )

        return recommendations
