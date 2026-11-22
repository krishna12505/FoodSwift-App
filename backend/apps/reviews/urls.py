
from django.urls import path

from .views import (
    FoodRatingView,
    OrderFeedbackView,
    AdminFoodRatingListView,
    AdminFoodRatingDetailView,
    AdminNotificationListView,
    AdminNotificationReadView,
)


urlpatterns = [

    # Food item ratings
    path(
        "food/<int:food_item_id>/",
        FoodRatingView.as_view(),
        name="food-rating",
    ),

    # Customer order feedback
    path(
        "order/<int:order_id>/feedback/",
        OrderFeedbackView.as_view(),
        name="order-feedback",
    ),

    # Admin food ratings
    path(
        "admin/",
        AdminFoodRatingListView.as_view(),
        name="admin-food-ratings",
    ),

    path(
        "admin/<int:rating_id>/",
        AdminFoodRatingDetailView.as_view(),
        name="admin-food-rating-detail",
    ),

    # Admin notifications
    path(
        "admin/notifications/",
        AdminNotificationListView.as_view(),
        name="admin-notifications",
    ),

    path(
        "admin/notifications/<int:notification_id>/read/",
        AdminNotificationReadView.as_view(),
        name="admin-notification-read",
    ),

]
