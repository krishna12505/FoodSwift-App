
from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured


def get_delivery_partner_cipher():
    key = settings.DELIVERY_PARTNER_ENCRYPTION_KEY

    if not key:
        raise ImproperlyConfigured(
            "DELIVERY_PARTNER_ENCRYPTION_KEY is not configured."
        )

    try:
        return Fernet(key.encode("utf-8"))
    except (TypeError, ValueError) as exc:
        raise ImproperlyConfigured(
            "DELIVERY_PARTNER_ENCRYPTION_KEY is invalid."
        ) from exc


def encrypt_sensitive_value(value):
    if value is None:
        return ""

    value = str(value).strip()

    if not value:
        return ""

    return get_delivery_partner_cipher().encrypt(
        value.encode("utf-8")
    ).decode("utf-8")


def decrypt_sensitive_value(value):
    if not value:
        return ""

    try:
        return get_delivery_partner_cipher().decrypt(
            value.encode("utf-8")
        ).decode("utf-8")
    except (InvalidToken, ValueError, TypeError) as exc:
        raise ValueError(
            "Unable to decrypt delivery partner information."
        ) from exc


def mask_sensitive_value(value, visible_last=4):
    if not value:
        return ""

    value = str(value)

    return (
        "*" * max(0, len(value) - visible_last)
        + value[-visible_last:]
    )
