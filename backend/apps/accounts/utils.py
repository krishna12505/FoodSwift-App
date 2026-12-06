
import secrets
import requests
from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from django.contrib.auth.hashers import make_password, check_password
from django.db import transaction

from .models import EmailOTPVerification


OTP_EXPIRY_MINUTES = 5
OTP_RESEND_COOLDOWN_SECONDS = 60
OTP_MAX_ATTEMPTS = 5


# =========================================
# BREVO EMAIL SENDING FUNCTION
# =========================================

def send_brevo_email(subject, message, recipient_email):

    if not settings.BREVO_API_KEY:
        raise ValueError(
            "BREVO_API_KEY is not configured."
        )

    payload = {
        "sender": {
            "name": settings.BREVO_SENDER_NAME,
            "email": settings.BREVO_SENDER_EMAIL,
        },
        "to": [
            {
                "email": recipient_email,
            }
        ],
        "subject": subject,
        "textContent": message,
    }

    headers = {
        "accept": "application/json",
        "api-key": settings.BREVO_API_KEY,
        "content-type": "application/json",
    }

    response = requests.post(
        settings.BREVO_API_URL,
        json=payload,
        headers=headers,
        timeout=settings.BREVO_API_TIMEOUT,
    )

    if not response.ok:
        raise RuntimeError(
            f"Brevo email delivery failed: "
            f"HTTP {response.status_code} - "
            f"{response.text[:500]}"
        )

    return 1


# =========================================
# WELCOME EMAIL
# =========================================

def send_welcome_email(account):

    subject = "Welcome to FoodSwift!"

    message = (
        f"Hi {account.name},\n\n"
        "Welcome to FoodSwift!\n"
        "Your account has been created successfully.\n\n"
        "Explore restaurants and enjoy ordering your favourite food.\n\n"
        "Regards,\n"
        "FoodSwift Team"
    )

    return send_brevo_email(
        subject,
        message,
        account.email,
    )


# =========================================
# GENERATE EMAIL OTP
# =========================================

def generate_email_otp():

    return f"{secrets.randbelow(1000000):06d}"


# =========================================
# CREATE AND SEND EMAIL OTP
# =========================================

@transaction.atomic
def create_email_otp(registration):

    now = timezone.now()

    latest_otp = (
        EmailOTPVerification.objects
        .select_for_update()
        .filter(registration=registration)
        .order_by("-created_at")
        .first()
    )

    # Enforce resend cooldown.
    if latest_otp:

        elapsed = (
            now - latest_otp.last_sent_at
        ).total_seconds()

        if elapsed < OTP_RESEND_COOLDOWN_SECONDS:

            remaining = int(
                OTP_RESEND_COOLDOWN_SECONDS - elapsed
            ) + 1

            return {
                "success": False,
                "message": (
                    f"Please wait {remaining} seconds "
                    "before requesting another OTP."
                ),
            }

    otp = generate_email_otp()

    # Create replacement OTP without deleting
    # the previous OTP yet.
    otp_record = EmailOTPVerification.objects.create(
        registration=registration,
        otp_hash=make_password(otp),
        expires_at=now + timedelta(
            minutes=OTP_EXPIRY_MINUTES
        ),
    )

    subject = "FoodSwift Email Verification OTP"

    message = (
        f"Hi {registration.name},\n\n"
        f"Your FoodSwift verification OTP is: {otp}\n\n"
        f"This OTP expires in {OTP_EXPIRY_MINUTES} minutes.\n"
        "Do not share this OTP with anyone.\n\n"
        "Regards,\n"
        "FoodSwift Team"
    )

    try:

        send_brevo_email(
            subject,
            message,
            registration.email,
        )

    except Exception:

        # Remove only the new OTP.
        # The previous OTP remains available.
        otp_record.delete()

        raise

    # Email was accepted by Brevo.
    # Now invalidate all previous OTP records.
    EmailOTPVerification.objects.filter(
        registration=registration
    ).exclude(
        pk=otp_record.pk
    ).delete()

    return {
        "success": True,
        "message": "OTP sent successfully to your email address.",
    }


# =========================================
# VERIFY EMAIL OTP
# =========================================

@transaction.atomic
def verify_email_otp(registration, submitted_otp):

    otp_record = (
        EmailOTPVerification.objects
        .select_for_update()
        .filter(registration=registration)
        .order_by("-created_at")
        .first()
    )

    if not otp_record:

        return {
            "success": False,
            "message": (
                "No active OTP found. Please request a new OTP."
            ),
        }

    if otp_record.is_verified:

        return {
            "success": False,
            "message": "This OTP has already been used.",
        }

    # Check expiry.
    if timezone.now() >= otp_record.expires_at:

        return {
            "success": False,
            "message": (
                "OTP has expired. Please request a new OTP."
            ),
        }

    # Check maximum attempts.
    if otp_record.attempts >= OTP_MAX_ATTEMPTS:

        return {
            "success": False,
            "message": (
                "Maximum OTP attempts reached. "
                "Please request a new OTP."
            ),
        }

    # Verify hashed OTP.
    if not check_password(
        submitted_otp,
        otp_record.otp_hash,
    ):

        otp_record.attempts += 1

        otp_record.save(
            update_fields=["attempts"]
        )

        remaining = (
            OTP_MAX_ATTEMPTS - otp_record.attempts
        )

        if remaining <= 0:

            return {
                "success": False,
                "message": (
                    "Maximum OTP attempts reached. "
                    "Please request a new OTP."
                ),
            }

        return {
            "success": False,
            "message": (
                f"Incorrect OTP. {remaining} attempts remaining."
            ),
        }

    # Mark OTP as verified.
    otp_record.is_verified = True

    otp_record.save(
        update_fields=["is_verified"]
    )

    # Mark registration email as verified.
    registration.email_verified = True

    registration.save(
        update_fields=[
            "email_verified",
            "updated_at",
        ]
    )

    return {
        "success": True,
        "message": "Email verified successfully.",
    }
