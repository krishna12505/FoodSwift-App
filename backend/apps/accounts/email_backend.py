
import base64
import logging

import requests
from django.conf import settings
from django.core.mail.backends.base import BaseEmailBackend

logger = logging.getLogger(__name__)


class BrevoEmailBackend(BaseEmailBackend):
    """
    Django email backend using Brevo's transactional email API.
    Configuration is loaded from production environment variables.
    """

    def send_messages(self, email_messages):
        if not email_messages:
            return 0

        if not settings.BREVO_API_URL:
            raise ValueError("Brevo API URL is not configured.")

        if not settings.BREVO_API_KEY:
            raise ValueError("Brevo API key is not configured.")

        if not settings.BREVO_SENDER_EMAIL:
            raise ValueError("Brevo sender email is not configured.")

        sent_count = 0

        for email_message in email_messages:
            try:
                payload = self._build_payload(email_message)

                recipients = (
                    payload.get("to", [])
                    + payload.get("cc", [])
                    + payload.get("bcc", [])
                )

                if not recipients:
                    raise ValueError(
                        "Email must have at least one recipient."
                    )

                response = requests.post(
                    settings.BREVO_API_URL,
                    headers={
                        "accept": "application/json",
                        "api-key": settings.BREVO_API_KEY,
                        "content-type": "application/json",
                    },
                    json=payload,
                    timeout=settings.BREVO_API_TIMEOUT,
                )

                if not response.ok:
                    logger.error(
                        "Brevo email failed with HTTP status %s.",
                        response.status_code,
                    )
                    response.raise_for_status()

                sent_count += 1

                logger.info(
                    "Email successfully accepted by Brevo."
                )

            except Exception:
                logger.exception(
                    "Unable to send email through Brevo."
                )

                if not self.fail_silently:
                    raise

        return sent_count

    def _build_payload(self, email_message):
        payload = {
            "sender": {
                "name": settings.BREVO_SENDER_NAME,
                "email": settings.BREVO_SENDER_EMAIL,
            },
            "subject": email_message.subject,
        }

        if email_message.to:
            payload["to"] = [
                {"email": address}
                for address in email_message.to
            ]

        if email_message.body:
            if email_message.content_subtype == "html":
                payload["htmlContent"] = email_message.body
            else:
                payload["textContent"] = email_message.body

        for content, mimetype in email_message.alternatives:
            if mimetype == "text/html":
                payload["htmlContent"] = content
            elif mimetype == "text/plain":
                payload["textContent"] = content

        if email_message.cc:
            payload["cc"] = [
                {"email": address}
                for address in email_message.cc
            ]

        if email_message.bcc:
            payload["bcc"] = [
                {"email": address}
                for address in email_message.bcc
            ]

        if email_message.reply_to:
            payload["replyTo"] = {
                "email": email_message.reply_to[0]
            }

        if email_message.attachments:
            attachments = []

            for attachment in email_message.attachments:
                if isinstance(attachment, tuple):
                    filename, content, mimetype = attachment

                    if isinstance(content, str):
                        content = content.encode("utf-8")
                else:
                    filename = attachment.get_filename()
                    content = attachment.get_payload(
                        decode=True
                    )

                if not filename or content is None:
                    raise ValueError(
                        "Invalid email attachment."
                    )

                attachments.append({
                    "name": filename,
                    "content": base64.b64encode(
                        content
                    ).decode("ascii"),
                })

            payload["attachment"] = attachments

        return payload
