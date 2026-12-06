
from django.contrib.auth import get_user_model
from django.db.models import Avg, Count
from rest_framework import serializers

from .models import Restaurant

User = get_user_model()


class RestaurantSerializer(serializers.ModelSerializer):
    """
    Used for restaurant-owner and public restaurant APIs.
    Owners cannot modify admin-controlled verification fields.
    """

    # Dining rating: sample data for demonstration.
    dining_rating = serializers.SerializerMethodField()
    dining_rating_count = serializers.SerializerMethodField()

    # Delivery rating: calculated from actual order feedback.
    delivery_rating = serializers.SerializerMethodField()
    delivery_rating_count = serializers.SerializerMethodField()

    def get_dining_rating(self, obj):
        return 4.5

    def get_dining_rating_count(self, obj):
        return 128

    def get_delivery_rating_summary(self, obj):
        # Reuse the aggregate if both rating fields are requested.
        if not hasattr(obj, "_delivery_rating_summary"):
            obj._delivery_rating_summary = obj.orders.filter(
                status="delivered"
            ).aggregate(
                average_rating=Avg("feedback__rating"),
                rating_count=Count("feedback__id"),
            )

        return obj._delivery_rating_summary

    def get_delivery_rating(self, obj):
        average = self.get_delivery_rating_summary(
            obj
        )["average_rating"]

        return round(float(average), 1) if average is not None else None

    def get_delivery_rating_count(self, obj):
        return self.get_delivery_rating_summary(
            obj
        )["rating_count"]

    class Meta:
        model = Restaurant

        fields = [
            "id",
            "owner",
            "name",
            "description",
            "cuisine",
            "address",
            "city",
            "image",
            "phone",
            "opening_time",
            "closing_time",
            "is_open",
            "is_active",
            "verification_status",
            "verification_notes",
            "verified_at",
            "created_at",
            "updated_at",

            # Restaurant ratings
            "dining_rating",
            "dining_rating_count",
            "delivery_rating",
            "delivery_rating_count",
        ]

        read_only_fields = [
            "id",
            "owner",
            "is_active",
            "verification_status",
            "verification_notes",
            "verified_at",
            "created_at",
            "updated_at",
            "dining_rating",
            "dining_rating_count",
            "delivery_rating",
            "delivery_rating_count",
        ]

    def validate_name(self, value):
        value = value.strip()

        if not value:
            raise serializers.ValidationError(
                "Restaurant name cannot be empty."
            )

        return value

    def validate_phone(self, value):
        value = value.strip()

        if not value:
            raise serializers.ValidationError(
                "Phone number is required."
            )

        return value

    def validate(self, data):
        opening_time = data.get("opening_time")
        closing_time = data.get("closing_time")

        if (
            opening_time is not None
            and closing_time is not None
            and opening_time == closing_time
        ):
            raise serializers.ValidationError({
                "closing_time": (
                    "Opening and closing times cannot be identical."
                )
            })

        return data


class AdminRestaurantCreateSerializer(
    serializers.ModelSerializer
):

    owner = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.filter(
            role="restaurant_owner"
        )
    )

    class Meta:
        model = Restaurant

        fields = [
            "id",
            "owner",
            "name",
            "description",
            "cuisine",
            "address",
            "city",
            "image",
            "phone",
            "opening_time",
            "closing_time",
            "is_open",
            "is_active",
            "created_at",
            "updated_at",
        ]

        read_only_fields = [
            "id",
            "is_active",
            "created_at",
            "updated_at",
        ]

    def validate_name(self, value):
        value = value.strip()

        if not value:
            raise serializers.ValidationError(
                "Restaurant name cannot be empty."
            )

        return value

    def validate_phone(self, value):
        value = value.strip()

        if not value:
            raise serializers.ValidationError(
                "Phone number is required."
            )

        return value

    def validate(self, data):
        opening_time = data.get("opening_time")
        closing_time = data.get("closing_time")

        if (
            opening_time is not None
            and closing_time is not None
            and opening_time == closing_time
        ):
            raise serializers.ValidationError({
                "closing_time": (
                    "Opening and closing times cannot be identical."
                )
            })

        return data

    def create(self, validated_data):
        return Restaurant.objects.create(
            **validated_data,
            is_active=False,
            verification_status=(
                Restaurant.VerificationStatus.PENDING
            ),
            verification_notes="",
            verified_at=None,
        )
