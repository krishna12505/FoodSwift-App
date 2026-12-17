"""Lightweight request timing for identifying slow API endpoints.

Only logs API requests that exceed the configured threshold. Query strings,
request bodies, credentials, and personal data are deliberately excluded.
"""

import logging
import time

from django.conf import settings


logger = logging.getLogger("foodswift.performance")


class RequestTimingMiddleware:
    """Log the duration of slow API requests without changing responses."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        started_at = time.perf_counter()
        response = self.get_response(request)
        duration_ms = (time.perf_counter() - started_at) * 1000

        if (
            request.path.startswith("/api/")
            and duration_ms >= settings.SLOW_REQUEST_THRESHOLD_MS
        ):
            logger.warning(
                "Slow API request method=%s path=%s status=%s duration_ms=%.1f",
                request.method,
                request.path,
                response.status_code,
                duration_ms,
            )

        return response
