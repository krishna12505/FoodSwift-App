import numpy as np
import pandas as pd

from django.contrib.auth import get_user_model
from django.utils import timezone
from django.utils.dateparse import parse_date
from django.db import models

from apps.orders.models import Order , OrderItem
from apps.restaurants.models import Restaurant
from django.db.models import Count, Sum, Avg
from apps.menu.models import MenuItem
from apps.reviews.models import FoodRating, OrderFeedback
User = get_user_model()


def build_admin_report(start_date=None, end_date=None):
    """
    Analyse FoodSwift data using Pandas and NumPy.
    Preserves the existing Admin Reports response structure.
    """

    # 1. Fetch orders from the database
    orders_queryset = Order.objects.all()

    parsed_start = parse_date(start_date) if start_date else None
    parsed_end = parse_date(end_date) if end_date else None

    if parsed_start:
        orders_queryset = orders_queryset.filter(
            created_at__date__gte=parsed_start
        )

    if parsed_end:
        orders_queryset = orders_queryset.filter(
            created_at__date__lte=parsed_end
        )

    order_records = list(
        orders_queryset.values(
            "created_at",
            "status",
            "payment_status",
            "total_amount",
            "subtotal",
        )
    )

    # 2. Convert database records into a Pandas DataFrame
    columns = [
        "created_at",
        "status",
        "payment_status",
        "total_amount",
        "subtotal",
    ]

    df = pd.DataFrame(order_records, columns=columns)

    # All supported order statuses
    all_statuses = [
        choice[0] for choice in Order.Status.choices
    ]

    # Initialize default values
    total_orders = len(df)
    delivered_orders = 0
    cancelled_orders = 0
    average_order_value = 0
    total_revenue = 0
    paid_orders = 0
    paid_order_value = 0
    foodswift_commission = 0
    restaurant_payable = 0
    pending_payments = 0
    failed_payments = 0
    refunded_amount = 0

    status_breakdown = {
        order_status: 0 for order_status in all_statuses
    }

    daily_trend = []

    if not df.empty:

        # 3. Clean and prepare data
        df["total_amount"] = pd.to_numeric(
            df["total_amount"], errors="coerce"
        ).fillna(0)

        df["subtotal"] = pd.to_numeric(
            df["subtotal"], errors="coerce"
        ).fillna(0)

        df["status"] = df["status"].fillna("").astype(str)

        df["payment_status"] = (
            df["payment_status"].fillna("").astype(str)
        )

        # Convert timestamps into local dates
        df["order_date"] = df["created_at"].apply(
            lambda value: (
                timezone.localtime(value).date()
                if timezone.is_aware(value)
                else value.date()
            )
        )

        # 4. Order statistics
        delivered_orders = int(
            (df["status"] == "delivered").sum()
        )

        cancelled_orders = int(
            (df["status"] == "cancelled").sum()
        )

        average_order_value = float(
            np.mean(df["total_amount"].to_numpy())
        )

        paid_df = df[
            df["payment_status"] == "paid"
        ]

        paid_orders = len(paid_df)

        paid_order_value = round(
            float(paid_df["total_amount"].sum()), 2
        )

        # FoodSwift earns 20% of paid food subtotal.
        paid_subtotal = float(
            paid_df["subtotal"].sum()
        )

        foodswift_commission = round(
            paid_subtotal * 0.20, 2
        )

        restaurant_payable = round(
            paid_subtotal * 0.80, 2
        )

        # Existing API defines revenue as FoodSwift commission.
        total_revenue = foodswift_commission

        # Payment statistics
        pending_payments = int(
            (df["payment_status"] == "pending").sum()
        )

        failed_payments = int(
            (df["payment_status"] == "failed").sum()
        )

        refunded_amount = round(
            float(
                df.loc[
                    df["payment_status"] == "refunded",
                    "total_amount"
                ].sum()
            ),
            2
        )

        # 5. Order status distribution
        actual_status_counts = df["status"].value_counts()

        for order_status, count in actual_status_counts.items():
            status_breakdown[order_status] = int(count)

        # 6. Daily order and commission trends
        # Show all available order dates when no date filter is selected.
        trend_df = df.copy()

        # Revenue trend uses only paid food subtotal.
        trend_df["paid_subtotal"] = np.where(
            trend_df["payment_status"] == "paid",
            trend_df["subtotal"],
            0
        )

        daily_df = (
            trend_df.groupby("order_date")
            .agg(
                orders=("status", "count"),
                paid_subtotal=("paid_subtotal", "sum"),
            )
            .reset_index()
            .sort_values("order_date")
        )

        daily_trend = [
            {
                "date": row["order_date"].isoformat(),
                "orders": int(row["orders"]),
                "revenue": round(
                    float(row["paid_subtotal"]) * 0.20, 2
                ),
            }
            for _, row in daily_df.iterrows()
        ]

    # 7. User statistics
    total_customers = User.objects.filter(
        role="customer"
    ).count()

    restaurant_owners = User.objects.filter(
        role="restaurant_owner"
    ).count()

    delivery_partners = User.objects.filter(
        role="delivery_partner"
    ).count()

    total_users = User.objects.count()

    # 8. Restaurant statistics
    total_restaurants = Restaurant.objects.count()

    active_restaurants = Restaurant.objects.filter(
        is_active=True
    ).count()

    #Restaurant-wise Item Sales Analysis
    item_sales_queryset = OrderItem.objects.filter(
        order__payment_status="paid"
    ).exclude(
        order__status="cancelled"
    )

    if parsed_start:
        item_sales_queryset = item_sales_queryset.filter(
            order__created_at__date__gte=parsed_start
        )

    if parsed_end:
        item_sales_queryset = item_sales_queryset.filter(
            order__created_at__date__lte=parsed_end
        )

    restaurant_item_sales = list(
        item_sales_queryset
        .values(
            "order__restaurant_id",
            "order__restaurant__name",
        )
        .annotate(
            total_items_sold=Sum("quantity"),
            total_sales=Sum("line_total"),
            total_orders=Count("order_id", distinct=True),
        )
        .order_by("-total_sales")
    )

    restaurant_item_sales = [
        {
            "restaurant_id": row["order__restaurant_id"],
            "restaurant_name": row["order__restaurant__name"],
            "total_items_sold": int(row["total_items_sold"] or 0),
            "total_sales": round(float(row["total_sales"] or 0), 2),
            "total_orders": int(row["total_orders"] or 0),
        }
        for row in restaurant_item_sales
    ]


    # Food Price Comparison Across Restaurants
    menu_items = MenuItem.objects.filter(
        is_available=True
    ).values(
        "id",
        "name",
        "restaurant_id",
        "restaurant__name",
        "price",
    )

    # Group similarly named food items together
    price_groups = {}

    for item in menu_items:
        food_name = item["name"].strip()
        food_key = food_name.casefold()

        if food_key not in price_groups:
            price_groups[food_key] = {
                "food_name": food_name,
                "restaurants": {},
            }

        restaurant_id = item["restaurant_id"]

        if restaurant_id not in price_groups[food_key]["restaurants"]:
            price_groups[food_key]["restaurants"][restaurant_id] = {
                "restaurant_id": restaurant_id,
                "restaurant_name": item["restaurant__name"],
                "prices": [],
            }

        price_groups[food_key]["restaurants"][restaurant_id]["prices"].append(
            float(item["price"])
        )

    food_price_comparison = []

    for group in price_groups.values():
        restaurant_prices = []

        for restaurant in group["restaurants"].values():
            average_restaurant_price = sum(restaurant["prices"]) / len(
                restaurant["prices"]
            )

            restaurant_prices.append({
                "restaurant_id": restaurant["restaurant_id"],
                "restaurant_name": restaurant["restaurant_name"],
                "price": round(average_restaurant_price, 2),
            })

        # Compare only food items available at multiple restaurants
        if len(restaurant_prices) < 2:
            continue

        prices = [item["price"] for item in restaurant_prices]

        food_price_comparison.append({
            "food_name": group["food_name"],
            "restaurant_count": len(restaurant_prices),
            "average_price": round(sum(prices) / len(prices), 2),
            "lowest_price": round(min(prices), 2),
            "highest_price": round(max(prices), 2),
            "restaurants": sorted(
                restaurant_prices,
                key=lambda item: item["price"],
            ),
        })

    food_price_comparison.sort(
        key=lambda item: item["food_name"].lower()
    )

    # Best-Selling Products in Each Restaurant
    best_selling_queryset = OrderItem.objects.filter(
        order__payment_status="paid"
    ).exclude(
        order__status="cancelled"
    )

    if parsed_start:
        best_selling_queryset = best_selling_queryset.filter(
            order__created_at__date__gte=parsed_start
        )

    if parsed_end:
        best_selling_queryset = best_selling_queryset.filter(
            order__created_at__date__lte=parsed_end
        )

    best_selling_products = list(
        best_selling_queryset
        .values(
            "order__restaurant_id",
            "order__restaurant__name",
            "menu_item_id",
            "item_name",
        )
        .annotate(
            total_quantity_sold=Sum("quantity"),
            total_sales=Sum("line_total"),
            total_orders=Count("order_id", distinct=True),
        )
        .order_by(
            "order__restaurant__name",
            "-total_quantity_sold",
        )
    )

    best_selling_products = [
        {
            "restaurant_id": row["order__restaurant_id"],
            "restaurant_name": row["order__restaurant__name"],
            "menu_item_id": row["menu_item_id"],
            "product_name": row["item_name"],
            "total_quantity_sold": int(row["total_quantity_sold"] or 0),
            "total_sales": round(float(row["total_sales"] or 0), 2),
            "total_orders": int(row["total_orders"] or 0),
        }
        for row in best_selling_products
    ]


    # Restaurant Feedback & Customer Satisfaction

    # 1. Food item ratings grouped by restaurant
    food_ratings_queryset = FoodRating.objects.select_related(
        "food_item__restaurant"
    ).all()

    if parsed_start:
        food_ratings_queryset = food_ratings_queryset.filter(
            created_at__date__gte=parsed_start
        )

    if parsed_end:
        food_ratings_queryset = food_ratings_queryset.filter(
            created_at__date__lte=parsed_end
        )

    restaurant_food_ratings = list(
        food_ratings_queryset
        .values(
            "food_item__restaurant_id",
            "food_item__restaurant__name",
        )
        .annotate(
            average_rating=models.Avg("rating"),
            total_ratings=Count("id"),
        )
        .order_by("-average_rating")
    )

    restaurant_food_ratings = [
        {
            "restaurant_id": row["food_item__restaurant_id"],
            "restaurant_name": row["food_item__restaurant__name"],
            "average_rating": round(float(row["average_rating"] or 0), 2),
            "total_ratings": int(row["total_ratings"]),
        }
        for row in restaurant_food_ratings
    ]

    # 2. Overall order feedback
    order_feedback_queryset = OrderFeedback.objects.select_related(
        "order__restaurant"
    ).all()

    if parsed_start:
        order_feedback_queryset = order_feedback_queryset.filter(
            created_at__date__gte=parsed_start
        )

    if parsed_end:
        order_feedback_queryset = order_feedback_queryset.filter(
            created_at__date__lte=parsed_end
        )

    restaurant_order_feedback = list(
        order_feedback_queryset
        .values(
            "order__restaurant_id",
            "order__restaurant__name",
        )
        .annotate(
            average_rating=models.Avg("rating"),
            total_feedback=Count("id"),
        )
        .order_by("-average_rating")
    )

    restaurant_order_feedback = [
        {
            "restaurant_id": row["order__restaurant_id"],
            "restaurant_name": row["order__restaurant__name"],
            "average_rating": round(float(row["average_rating"] or 0), 2),
            "total_feedback": int(row["total_feedback"]),
        }
        for row in restaurant_order_feedback
    ]

    # Restaurant Performance Ranking

    restaurant_performance_queryset = Order.objects.filter(
        payment_status="paid"
    ).exclude(
        status="cancelled"
    )

    if parsed_start:
        restaurant_performance_queryset = restaurant_performance_queryset.filter(
            created_at__date__gte=parsed_start
        )

    if parsed_end:
        restaurant_performance_queryset = restaurant_performance_queryset.filter(
            created_at__date__lte=parsed_end
        )

    restaurant_performance = list(
        restaurant_performance_queryset
        .values(
            "restaurant_id",
            "restaurant__name",
        )
        .annotate(
            total_orders=Count("id"),
            delivered_orders=Count(
                "id",
                filter=models.Q(status="delivered")
            ),
            total_sales=Sum("subtotal"),
        )
    )

    food_rating_lookup = {
        row["restaurant_id"]: row
        for row in restaurant_food_ratings
    }

    feedback_lookup = {
        row["restaurant_id"]: row
        for row in restaurant_order_feedback
    }

    for restaurant in restaurant_performance:
        restaurant_id = restaurant["restaurant_id"]

        food_rating = food_rating_lookup.get(restaurant_id, {})
        feedback = feedback_lookup.get(restaurant_id, {})

        restaurant["total_sales"] = round(
            float(restaurant["total_sales"] or 0), 2
        )

        restaurant["average_food_rating"] = food_rating.get(
            "average_rating", 0
        )

        restaurant["total_food_ratings"] = food_rating.get(
            "total_ratings", 0
        )

        restaurant["average_customer_feedback"] = feedback.get(
            "average_rating", 0
        )

        restaurant["total_feedback"] = feedback.get(
            "total_feedback", 0
        )

    restaurant_performance.sort(
        key=lambda x: x["total_sales"],
        reverse=True
    )

    for rank, restaurant in enumerate(restaurant_performance, start=1):
        restaurant["rank"] = rank





    # 9. Return the existing Reports API structure
    return {
        "date_range": {
            "start_date": start_date,
            "end_date": end_date,
        },
        "orders": {
            "total_orders": total_orders,
            "delivered_orders": delivered_orders,
            "cancelled_orders": cancelled_orders,
            "average_order_value": round(
                average_order_value, 2
            ),
            "revenue": total_revenue,
            "total_revenue": total_revenue,
            "commission_rate": "20%",
            "paid_orders": paid_orders,
            "paid_order_value": paid_order_value,
            "foodswift_commission": foodswift_commission,
            "restaurant_payable": restaurant_payable,
        },
        "users": {
            "customers": total_customers,
            "total_customers": total_customers,
            "restaurant_owners": restaurant_owners,
            "delivery_partners": delivery_partners,
            "total_users": total_users,
        },
        "payments": {
            "paid_orders": paid_orders,
            "pending_payments": pending_payments,
            "failed_payments": failed_payments,
            "refunded_amount": refunded_amount,
        },
        "restaurants": {
            "total": total_restaurants,
            "active_restaurants": active_restaurants,
            "restaurant_item_sales": restaurant_item_sales,
            "food_price_comparison": food_price_comparison,
            "best_selling_products": best_selling_products,
            "restaurant_food_ratings": restaurant_food_ratings,
            "restaurant_order_feedback": restaurant_order_feedback,
            "restaurant_performance": restaurant_performance,
        },
        "status_breakdown": status_breakdown,
        "daily_trend": daily_trend,
    }
