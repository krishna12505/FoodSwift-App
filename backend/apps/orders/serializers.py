
from decimal import Decimal, ROUND_HALF_UP

from django.db import transaction
from django.utils import timezone

from rest_framework import serializers

from apps.restaurants.models import Restaurant
from apps.menu.models import MenuItem

from .models import Order, OrderItem, Coupon


class OrderItemSerializer(serializers.ModelSerializer):

    class Meta:
        model = OrderItem
        fields = (
            "id",
            "menu_item",
            "item_name",
            "unit_price",
            "quantity",
            "line_total",
        )

        read_only_fields = (
            "id",
            "item_name",
            "unit_price",
            "line_total",
        )


class OrderSerializer(serializers.ModelSerializer):

    items = OrderItemSerializer(many=True)

    restaurant_name = serializers.CharField(
        source="restaurant.name",
        read_only=True,
    )

    restaurant_address = serializers.SerializerMethodField()

    coupon_code = serializers.CharField(
        required=False,
        allow_blank=True,
        write_only=True,
    )

    applied_coupon_code = serializers.CharField(
        source="coupon.code",
        read_only=True,
        allow_null=True,
    )

    class Meta:
        model = Order
        fields = (
            "id",
            "restaurant",
            "restaurant_name",
            "restaurant_address",
            "items",
            "coupon",
            "coupon_code",
            "applied_coupon_code",
            "delivery_address",
            "customer_phone",
            "subtotal",
            "discount_amount",
            "delivery_fee",
            "total_amount",
            "status",
            "payment_method",
            "payment_status",
            "notes",
            "created_at",
            "updated_at",
        )

        read_only_fields = (
            "id",
            "restaurant_name",
            "restaurant_address",
            "coupon",
            "applied_coupon_code",
            "subtotal",
            "discount_amount",
            "delivery_fee",
            "total_amount",
            "status",
            "payment_status",
            "created_at",
            "updated_at",
        )

    def get_restaurant_address(self, obj):
        restaurant = obj.restaurant

        address_parts = [
            restaurant.address,
            restaurant.city,
        ]

        return ", ".join(
            str(part).strip()
            for part in address_parts
            if part and str(part).strip()
        )

    def validate_items(self, items):

        if not items:
            raise serializers.ValidationError(
                "Add at least one food item to your order."
            )

        seen = set()

        for item in items:
            menu_item_id = item["menu_item"].pk

            if menu_item_id in seen:
                raise serializers.ValidationError(
                    "Each food item should appear only once. "
                    "Increase its quantity instead."
                )

            seen.add(menu_item_id)

            if item["quantity"] < 1:
                raise serializers.ValidationError(
                    "Quantity must be at least 1."
                )

        return items

    def calculate_subtotal(self, items):

        subtotal = Decimal("0.00")

        for item in items:
            food = item["menu_item"]
            quantity = item["quantity"]

            subtotal += food.price * quantity

        return subtotal.quantize(
            Decimal("0.01"),
            rounding=ROUND_HALF_UP,
        )

    def validate_coupon(self, coupon, customer, subtotal):

        now = timezone.now()

        if not coupon.is_active:
            raise serializers.ValidationError({
                "coupon_code": "This coupon is currently inactive."
            })

        if now < coupon.start_date:
            raise serializers.ValidationError({
                "coupon_code": "This coupon is not active yet."
            })

        if now > coupon.expiry_date:
            raise serializers.ValidationError({
                "coupon_code": "This coupon has expired."
            })

        if subtotal < coupon.minimum_order_amount:
            raise serializers.ValidationError({
                "coupon_code": (
                    f"Minimum order amount for this coupon is "
                    f"₹{coupon.minimum_order_amount}."
                )
            })

        if (
            coupon.usage_limit is not None
            and coupon.usage_count >= coupon.usage_limit
        ):
            raise serializers.ValidationError({
                "coupon_code": "This coupon's usage limit has been reached."
            })

        customer_usage = Order.objects.filter(
            customer=customer,
            coupon=coupon,
        ).count()

        if customer_usage >= coupon.per_customer_limit:
            raise serializers.ValidationError({
                "coupon_code": (
                    "You have already used this coupon "
                    "the maximum number of times."
                )
            })

        if coupon.discount_value <= 0:
            raise serializers.ValidationError({
                "coupon_code": "This coupon has an invalid discount value."
            })

        if coupon.discount_type == Coupon.DiscountType.PERCENTAGE:

            if coupon.discount_value > 100:
                raise serializers.ValidationError({
                    "coupon_code": "Percentage discount cannot exceed 100%."
                })

            discount = (
                subtotal * coupon.discount_value / Decimal("100")
            )

        else:
            discount = coupon.discount_value

        if coupon.maximum_discount is not None:
            discount = min(discount, coupon.maximum_discount)

        discount = min(discount, subtotal)

        return discount.quantize(
            Decimal("0.01"),
            rounding=ROUND_HALF_UP,
        )

    def validate(self, attrs):

        restaurant = attrs["restaurant"]
        items = attrs["items"]

        if not restaurant.is_active or not restaurant.is_open:
            raise serializers.ValidationError({
                "restaurant": "This restaurant is currently unavailable."
            })

        for item in items:
            food = item["menu_item"]

            if food.restaurant_id != restaurant.id:
                raise serializers.ValidationError({
                    "items": (
                        f"{food.name} does not belong to "
                        f"{restaurant.name}."
                    )
                })

            if hasattr(food, "is_available") and not food.is_available:
                raise serializers.ValidationError({
                    "items": f"{food.name} is currently unavailable."
                })

        coupon_code = attrs.get("coupon_code", "").strip().upper()

        if coupon_code:

            coupon = Coupon.objects.filter(
                code__iexact=coupon_code
            ).first()

            if not coupon:
                raise serializers.ValidationError({
                    "coupon_code": "Invalid coupon code."
                })

            customer = self.context["request"].user
            subtotal = self.calculate_subtotal(items)

            self.validate_coupon(
                coupon,
                customer,
                subtotal,
            )

        attrs["coupon_code"] = coupon_code

        return attrs

    @transaction.atomic
    def create(self, validated_data):

        items_data = validated_data.pop("items")
        coupon_code = validated_data.pop("coupon_code", "")

        customer = self.context["request"].user

        subtotal = self.calculate_subtotal(items_data)

        coupon = None
        discount_amount = Decimal("0.00")

        if coupon_code:

            coupon = (
                Coupon.objects.select_for_update()
                .filter(code__iexact=coupon_code)
                .first()
            )

            if not coupon:
                raise serializers.ValidationError({
                    "coupon_code": "This coupon is no longer available."
                })

            discount_amount = self.validate_coupon(
                coupon,
                customer,
                subtotal,
            )

            coupon.usage_count += 1

            coupon.save(
                update_fields=["usage_count"]
            )

        delivery_fee = Decimal("40.00")

        total_amount = (
            subtotal - discount_amount + delivery_fee
        )

        order = Order.objects.create(
            customer=customer,
            coupon=coupon,
            subtotal=subtotal,
            discount_amount=discount_amount,
            delivery_fee=delivery_fee,
            total_amount=total_amount,
            **validated_data,
        )

        for item_data in items_data:

            food = item_data["menu_item"]
            quantity = item_data["quantity"]
            unit_price = food.price

            OrderItem.objects.create(
                order=order,
                menu_item=food,
                item_name=food.name,
                unit_price=unit_price,
                quantity=quantity,
                line_total=unit_price * quantity,
            )

        return order


class CouponSerializer(serializers.ModelSerializer):

    class Meta:
        model = Coupon

        fields = (
            "id",
            "code",
            "description",
            "discount_type",
            "discount_value",
            "minimum_order_amount",
            "maximum_discount",
            "start_date",
            "expiry_date",
            "usage_limit",
            "usage_count",
            "per_customer_limit",
            "is_active",
            "created_at",
            "updated_at",
        )

        read_only_fields = (
            "id",
            "usage_count",
            "created_at",
            "updated_at",
        )

    def validate_code(self, value):

        value = value.strip().upper()

        queryset = Coupon.objects.filter(
            code__iexact=value
        )

        if self.instance:
            queryset = queryset.exclude(
                pk=self.instance.pk
            )

        if queryset.exists():
            raise serializers.ValidationError(
                "A coupon with this code already exists."
            )

        return value

    def validate_minimum_order_amount(self, value):

        if value < 0:
            raise serializers.ValidationError(
                "Minimum order amount cannot be negative."
            )

        return value

    def validate_maximum_discount(self, value):

        if value is not None and value <= 0:
            raise serializers.ValidationError(
                "Maximum discount must be greater than zero."
            )

        return value

    def validate_usage_limit(self, value):

        if value is not None and value < 1:
            raise serializers.ValidationError(
                "Usage limit must be at least 1."
            )

        if (
            self.instance
            and value is not None
            and value < self.instance.usage_count
        ):
            raise serializers.ValidationError(
                "Usage limit cannot be less than the number "
                "of times this coupon has already been used."
            )

        return value

    def validate_per_customer_limit(self, value):

        if value < 1:
            raise serializers.ValidationError(
                "Per-customer limit must be at least 1."
            )

        return value

    def validate(self, attrs):

        discount_type = attrs.get(
            "discount_type",
            self.instance.discount_type
            if self.instance
            else Coupon.DiscountType.PERCENTAGE,
        )

        discount_value = attrs.get(
            "discount_value",
            self.instance.discount_value
            if self.instance
            else None,
        )

        if discount_value is not None:

            if discount_value <= 0:
                raise serializers.ValidationError({
                    "discount_value": "Discount must be greater than zero."
                })

            if (
                discount_type == Coupon.DiscountType.PERCENTAGE
                and discount_value > 100
            ):
                raise serializers.ValidationError({
                    "discount_value": "Percentage discount cannot exceed 100%."
                })

        start_date = attrs.get(
            "start_date",
            self.instance.start_date if self.instance else None,
        )

        expiry_date = attrs.get(
            "expiry_date",
            self.instance.expiry_date if self.instance else None,
        )

        if start_date and expiry_date and expiry_date <= start_date:
            raise serializers.ValidationError({
                "expiry_date": "Expiry date must be after the start date."
            })

        return attrs
