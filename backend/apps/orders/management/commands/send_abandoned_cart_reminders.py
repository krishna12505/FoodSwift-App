import os
import requests

from datetime import timedelta
from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.orders.models import AbandonedCart


class Command(BaseCommand):
    help = "Send abandoned cart reminders to n8n"

    def handle(self, *args, **options):
        webhook_url = os.getenv("N8N_ABANDONED_CART_WEBHOOK_URL")

        if not webhook_url:
            self.stdout.write(
                self.style.ERROR(
                    "N8N_ABANDONED_CART_WEBHOOK_URL is missing from .env"
                )
            )
            return

        inactive_time = timezone.now() - timedelta(minutes=30)

        carts = AbandonedCart.objects.filter(
            is_active=True,
            reminder_sent_at__isnull=True,
            last_activity__lte=inactive_time,
        ).select_related("customer", "restaurant")

        self.stdout.write(f"Found {carts.count()} abandoned carts.")

        for cart in carts:
            payload = {
                "cart_id": cart.id,
                "customer_name": cart.customer.name,
                "customer_email": cart.customer.email,
                "restaurant_name": (
                    cart.restaurant.name if cart.restaurant else "FoodSwift"
                ),
                "items": cart.items,
                "total_amount": str(cart.total_amount),
            }

            try:
                response = requests.post(
                    webhook_url,
                    json=payload,
                    timeout=30,
                )

                response.raise_for_status()

                cart.reminder_sent_at = timezone.now()
                cart.save(update_fields=["reminder_sent_at"])

                self.stdout.write(
                    self.style.SUCCESS(
                        f"Reminder sent to {cart.customer.email}"
                    )
                )

            except requests.RequestException as error:
                self.stdout.write(
                    self.style.ERROR(
                        f"Failed for cart {cart.id}: {error}"
                    )
                )

        self.stdout.write(
            self.style.SUCCESS("Abandoned cart check completed.")
        )
