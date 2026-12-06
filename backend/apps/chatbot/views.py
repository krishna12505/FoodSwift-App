
import os
import json
import re
import logging

from decimal import Decimal, InvalidOperation

from groq import Groq

from django.core.cache import cache

from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import AllowAny
from rest_framework.throttling import SimpleRateThrottle
from rest_framework import status

from apps.menu.models import MenuItem


logger = logging.getLogger(__name__)


# =========================================
# CHATBOT CONFIGURATION
# =========================================

MAX_MENU_ITEMS = 30
MAX_MESSAGE_LENGTH = 2000
MAX_RECOMMENDATIONS = 10
MAX_QUANTITY = 20


ALLOWED_INTENTS = {
    "greeting",
    "food_search",
    "add_to_cart",
    "remove_from_cart",
    "show_cart",
    "update_quantity",
    "clear_cart",
    "order",
    "tracking",
    "address",
    "payment",
    "other",
}


# =========================================
# REQUEST THROTTLING
# =========================================

class FoodSwiftChatbotThrottle(SimpleRateThrottle):
    """
    Limit chatbot requests to 20 per minute
    per authenticated user or anonymous IP.
    """

    scope = "foodswift_chatbot"

    def get_rate(self):
        return "20/minute"

    def get_cache_key(self, request, view):

        if request.user and request.user.is_authenticated:
            ident = f"user_{request.user.pk}"
        else:
            ident = f"ip_{self.get_ident(request)}"

        return self.cache_format % {
            "scope": self.scope,
            "ident": ident,
        }


# =========================================
# SIMPLE RESPONSES - ZERO GROQ REQUESTS
# =========================================

def get_simple_response(message):
    """
    Handle basic greetings and acknowledgements
    without using Groq.
    """

    normalized = re.sub(
        r"[^\w\s]",
        "",
        message.lower()
    ).strip()

    greeting_patterns = [
        r"^(hi|hello|hey)$",
        r"^(hi|hello|hey)\s+(there|foodswift)$",
        r"^good morning$",
        r"^good afternoon$",
        r"^good evening$",
        r"^good night$",
    ]

    for pattern in greeting_patterns:
        if re.fullmatch(pattern, normalized):
            return {
                "reply": (
                    "Hello! Welcome to FoodSwift. "
                    "What delicious food would you like today? "
                    "I can help you discover dishes, find food "
                    "within your budget and manage your cart."
                ),
                "intent": "greeting",
                "quantity": 1,
                "menu_items": [],
            }

    thanks_patterns = [
        r"^(thanks|thank you|thankyou)$",
        r"^(thanks|thank you) so much$",
        r"^many thanks$",
    ]

    for pattern in thanks_patterns:
        if re.fullmatch(pattern, normalized):
            return {
                "reply": (
                    "You're welcome! Happy to help. "
                    "Enjoy ordering with FoodSwift!"
                ),
                "intent": "other",
                "quantity": 1,
                "menu_items": [],
            }

    goodbye_patterns = [
        r"^(bye|goodbye|see you)$",
        r"^see you later$",
    ]

    for pattern in goodbye_patterns:
        if re.fullmatch(pattern, normalized):
            return {
                "reply": (
                    "Goodbye! Thank you for choosing FoodSwift. "
                    "Have a delicious day!"
                ),
                "intent": "other",
                "quantity": 1,
                "menu_items": [],
            }

    return None


# =========================================
# BUDGET FILTER
# =========================================

def get_budget_limit(message):
    """Extract maximum food budget from customer message."""

    patterns = [
        r"(?:under|below|less than|up to|upto|within)"
        r"\s*₹?\s*(\d+(?:\.\d+)?)",

        r"budget\s*(?:of|is)?\s*₹?\s*(\d+(?:\.\d+)?)",

        r"₹\s*(\d+(?:\.\d+)?)",
    ]

    for pattern in patterns:

        match = re.search(
            pattern,
            message.lower()
        )

        if match:
            try:
                amount = Decimal(match.group(1))

                if amount > 0:
                    return amount

            except InvalidOperation:
                return None

    return None


# =========================================
# FOOD TYPE FILTER
# =========================================

def get_food_type_filter(message):
    """Identify vegetarian or non-vegetarian preference."""

    message = message.lower()

    non_veg_patterns = [
        r"\bnon[\s-]?veg\b",
        r"\bnon[\s-]?vegetarian\b",
        r"\bnonveg\b",
    ]

    for pattern in non_veg_patterns:
        if re.search(pattern, message):
            return "nonveg"

    veg_patterns = [
        r"\bveg\b",
        r"\bvegetarian\b",
    ]

    for pattern in veg_patterns:
        if re.search(pattern, message):
            return "veg"

    return None


def normalize_food_type(value):
    """Normalize database food type values."""

    value = str(value or "").lower().strip()

    if (
        "non" in value
        or value in {"nonveg", "non-veg"}
    ):
        return "nonveg"

    if (
        value in {"veg", "vegetarian"}
        or "vegetarian" in value
    ):
        return "veg"

    return ""


# =========================================
# FOOD FILTERING
# =========================================

def filter_menu_items(menu_data, message):
    """Apply budget and food preference filters."""

    budget = get_budget_limit(message)
    food_type = get_food_type_filter(message)

    filtered_items = []

    for item in menu_data:

        try:
            price = Decimal(str(item["price"]))
        except (InvalidOperation, TypeError, ValueError):
            continue

        if budget is not None and price > budget:
            continue

        item_type = normalize_food_type(
            item.get("food_type")
        )

        if food_type == "veg" and item_type != "veg":
            continue

        if food_type == "nonveg" and item_type != "nonveg":
            continue

        filtered_items.append(item)

    return filtered_items


# =========================================
# MENU RELEVANCE RANKING
# =========================================

STOP_WORDS = {
    "the", "and", "for", "with", "from",
    "best", "good", "suggest", "show",
    "find", "give", "want", "need",
    "please", "some", "food", "item",
    "items", "available", "recommend",
    "me", "under", "below", "within",
    "price", "budget", "rupees",
    "what", "can", "you", "your",
    "is", "are", "a", "an", "to",
    "of", "in", "on", "my",
}


def rank_menu_items(menu_data, message):
    """
    Rank relevant menu items and send only
    a limited selection to Groq.
    """

    words = set(
        re.findall(r"[a-zA-Z0-9]+", message.lower())
    )

    keywords = {
        word
        for word in words
        if len(word) > 2 and word not in STOP_WORDS
    }

    if not keywords:
        return menu_data[:MAX_MENU_ITEMS]

    ranked_items = []

    for item in menu_data:

        searchable_text = " ".join([
            str(item.get("name", "")),
            str(item.get("description", "")),
            str(item.get("category", "")),
            str(item.get("restaurant", "")),
        ]).lower()

        score = 0

        for keyword in keywords:

            if keyword in str(item.get("name", "")).lower():
                score += 4

            elif keyword in str(item.get("category", "")).lower():
                score += 3

            elif keyword in str(item.get("restaurant", "")).lower():
                score += 3

            elif keyword in searchable_text:
                score += 1

        if score > 0:
            ranked_items.append((score, item))

    if not ranked_items:
        return menu_data[:MAX_MENU_ITEMS]

    ranked_items.sort(
        key=lambda entry: entry[0],
        reverse=True
    )

    return [
        item
        for score, item in ranked_items[:MAX_MENU_ITEMS]
    ]


# =========================================
# DATABASE MENU
# =========================================

def get_available_menu():
    """Fetch real available dishes from FoodSwift database."""

    items = MenuItem.objects.filter(
        is_available=True,
        restaurant__is_active=True,
        restaurant__verification_status="approved"
    ).select_related(
        "restaurant"
    ).order_by("name")[:300]

    menu_data = []

    for item in items:

        menu_data.append({
            "id": item.id,
            "restaurant_id": item.restaurant_id,
            "name": item.name,
            "description": item.description or "",
            "category": item.category or "",
            "price": str(item.price),
            "food_type": item.food_type or "",
            "restaurant": item.restaurant.name,
        })

    return menu_data


# =========================================
# GROQ AI
# =========================================

def generate_groq_response(message, menu_data):
    """Understand customer requests using Groq AI."""

    api_key = os.getenv("GROQ_API_KEY")

    model = os.getenv(
        "GROQ_MODEL",
        "openai/gpt-oss-20b"
    )

    if not api_key:
        raise ValueError("GROQ_API_KEY is missing.")

    client = Groq(
        api_key=api_key,
        timeout=25.0,
        max_retries=1,
    )

    prompt = f"""
You are FoodSwift AI, a professional food ordering assistant.

CUSTOMER MESSAGE:
{message}

AVAILABLE FOOD ITEMS FROM DATABASE:
{json.dumps(menu_data, ensure_ascii=False)}

ALLOWED INTENTS:
greeting
food_search
add_to_cart
remove_from_cart
show_cart
update_quantity
clear_cart
order
tracking
address
payment
other

IMPORTANT RULES:

1. Recommend only items present in the database.
2. Never invent food names, prices, restaurants or IDs.
3. Return only valid database item IDs.
4. Respect the customer's budget.
5. Respect vegetarian and non-vegetarian preferences.
6. For biryani requests, prioritize biryani items.
7. For exact dish requests, prioritize exact matches.
8. For restaurant requests, prioritize that restaurant.
9. Return at most 10 item IDs.
10. For add_to_cart, identify requested food and quantity.
11. For remove_from_cart, identify requested food.
12. For update_quantity, identify food and desired quantity.
13. For show_cart, return an empty item_ids list.
14. For clear_cart, return an empty item_ids list.
15. For order, explain that the customer can proceed to checkout.
16. For tracking, understand the tracking request.
17. For greetings, return no item IDs.
18. If no matching dishes exist, explain politely.
19. Quantity must be an integer between 1 and 20.
20. If quantity is not mentioned, use 1.
21. Never claim a cart or order has actually changed.
22. For non-food actions, return an empty item_ids list.
23. Use a friendly and professional tone.
24. Never recommend an item outside the supplied database list.
25. If the menu list is empty, do not invent recommendations.

Return valid JSON only:

{{
    "reply": "Your conversational response",
    "intent": "food_search",
    "item_ids": [],
    "quantity": 1
}}
"""

    response = client.chat.completions.create(
        model=model,
        messages=[
            {
                "role": "user",
                "content": prompt,
            }
        ],
        response_format={
            "type": "json_object"
        },
        temperature=0.3,
        max_completion_tokens=1000,
    )

    response_text = response.choices[0].message.content

    if not response_text:
        raise ValueError("Groq returned an empty response.")

    result = json.loads(response_text)

    if not isinstance(result, dict):
        raise ValueError("Invalid Groq response.")

    return result


# =========================================
# CHATBOT API
# =========================================

class ChatbotMessageView(APIView):

    permission_classes = [AllowAny]

    throttle_classes = [
        FoodSwiftChatbotThrottle
    ]

    def post(self, request):

        message = request.data.get("message", "")

        if not isinstance(message, str):
            return Response(
                {"error": "Message must be text."},
                status=status.HTTP_400_BAD_REQUEST
            )

        message = message.strip()

        if not message:
            return Response(
                {"error": "Please enter a message."},
                status=status.HTTP_400_BAD_REQUEST
            )

        if len(message) > MAX_MESSAGE_LENGTH:
            return Response(
                {
                    "error": (
                        "Message cannot exceed "
                        f"{MAX_MESSAGE_LENGTH} characters."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST
            )

        # -------------------------------------
        # 1. HANDLE SIMPLE MESSAGES WITHOUT GROQ
        # -------------------------------------

        simple_response = get_simple_response(message)

        if simple_response:
            return Response(
                simple_response,
                status=status.HTTP_200_OK
            )

        try:

            # ---------------------------------
            # 2. FETCH REAL DATABASE MENU
            # ---------------------------------

            all_menu_items = get_available_menu()

            # ---------------------------------
            # 3. APPLY CUSTOMER FILTERS
            # ---------------------------------

            filtered_items = filter_menu_items(
                all_menu_items,
                message
            )

            # ---------------------------------
            # 4. RANK RELEVANT MENU ITEMS
            # ---------------------------------

            menu_data = rank_menu_items(
                filtered_items,
                message
            )

            # ---------------------------------
            # 5. CALL GROQ
            # ---------------------------------

            ai_result = generate_groq_response(
                message,
                menu_data
            )

            # ---------------------------------
            # 6. VALIDATE INTENT
            # ---------------------------------

            intent = ai_result.get(
                "intent",
                "other"
            )

            if intent not in ALLOWED_INTENTS:
                intent = "other"

            # ---------------------------------
            # 7. VALIDATE QUANTITY
            # ---------------------------------

            try:
                quantity = int(
                    ai_result.get("quantity", 1)
                )
            except (TypeError, ValueError, OverflowError):
                quantity = 1

            quantity = max(
                1,
                min(quantity, MAX_QUANTITY)
            )

            # ---------------------------------
            # 8. VALIDATE ITEM IDS
            # ---------------------------------

            valid_items = {
                item["id"]: item
                for item in menu_data
            }

            selected_ids = ai_result.get(
                "item_ids",
                []
            )

            if not isinstance(selected_ids, list):
                selected_ids = []

            selected_items = []
            seen_ids = set()

            food_intents = {
                "food_search",
                "add_to_cart",
                "remove_from_cart",
                "update_quantity",
            }

            if intent in food_intents:

                for item_id in selected_ids:

                    try:
                        item_id = int(item_id)
                    except (TypeError, ValueError, OverflowError):
                        continue

                    if item_id in seen_ids:
                        continue

                    if item_id not in valid_items:
                        continue

                    item = valid_items[item_id]

                    selected_items.append({
                        **item,
                        "available": True,
                        "url": (
                            f"/menu?restaurant={item['restaurant_id']}"
                            f"&item={item['id']}"
                        ),
                    })

                    seen_ids.add(item_id)

                    if len(selected_items) >= MAX_RECOMMENDATIONS:
                        break

            # ---------------------------------
            # 9. VALIDATE AI REPLY
            # ---------------------------------

            reply = ai_result.get(
                "reply",
                "How can I help you today?"
            )

            if not isinstance(reply, str) or not reply.strip():
                reply = "How can I help you today?"

            # ---------------------------------
            # 10. RETURN RESPONSE TO REACT
            # ---------------------------------

            return Response(
                {
                    "reply": reply,
                    "intent": intent,
                    "quantity": quantity,
                    "menu_items": selected_items,
                },
                status=status.HTTP_200_OK
            )

        except Exception as error:

            logger.exception(
                "FoodSwift chatbot request failed."
            )

            error_message = str(error).lower()

            # ---------------------------------
            # GROQ RATE LIMIT
            # ---------------------------------

            if (
                "429" in error_message
                or "rate_limit" in error_message
                or "quota" in error_message
            ):

                return Response(
                    {
                        "reply": (
                            "Our AI assistant has temporarily "
                            "reached its usage limit. Please "
                            "try again shortly."
                        ),
                        "menu_items": [],
                        "error": (
                            "Our AI assistant is temporarily "
                            "unavailable due to its usage limit."
                        ),
                        "error_code": "GROQ_RATE_LIMIT_EXCEEDED",
                    },
                    status=status.HTTP_503_SERVICE_UNAVAILABLE
                )

            # ---------------------------------
            # GENERAL ERROR
            # ---------------------------------

            return Response(
                {
                    "reply": (
                        "I'm temporarily unable to connect "
                        "to FoodSwift AI. Please try again."
                    ),
                    "menu_items": [],
                    "error": (
                        "FoodSwift AI is temporarily unavailable."
                    ),
                    "error_code": "GROQ_SERVICE_ERROR",
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE
            )
