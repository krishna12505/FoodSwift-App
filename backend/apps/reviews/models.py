
from django.conf import settings
from django.db import models


# ==========================================
# FOOD ITEM RATING
# ==========================================

class FoodRating(models.Model):

    food_item = models.ForeignKey(
        "menu.MenuItem",
        on_delete=models.CASCADE,
        related_name="ratings",
    )

    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="food_ratings",
    )

    rating = models.PositiveSmallIntegerField()
    review = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["food_item", "customer"],
                name="unique_customer_food_rating",
            ),
            models.CheckConstraint(
                condition=models.Q(
                    rating__gte=1,
                    rating__lte=5,
                ),
                name="food_rating_between_1_and_5",
            ),
        ]

        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.food_item.name}: {self.rating}/5"


# ==========================================
# ORDER FEEDBACK
# ==========================================

class OrderFeedback(models.Model):

    order = models.OneToOneField(
        "orders.Order",
        on_delete=models.CASCADE,
        related_name="feedback",
    )

    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="order_feedbacks",
    )

    rating = models.PositiveSmallIntegerField()

    review = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(
                    rating__gte=1,
                    rating__lte=5,
                ),
                name="order_feedback_rating_1_to_5",
            ),
        ]

        ordering = ["-created_at"]

    def __str__(self):
        return f"Order #{self.order_id}: {self.rating}/5"



class AdminNotification(models.Model):
    title = models.CharField(max_length=200)
    message = models.TextField()

    notification_type = models.CharField(
        max_length=50,
        default="low_rating"
    )

    order = models.ForeignKey(
        "orders.Order",
        on_delete=models.CASCADE,
        related_name="admin_notifications",
        null=True,
        blank=True
    )

    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="admin_notifications"
    )

    rating = models.PositiveSmallIntegerField(
        null=True,
        blank=True
    )

    is_read = models.BooleanField(default=False)

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.title
