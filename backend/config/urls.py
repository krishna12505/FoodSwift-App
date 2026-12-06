
"""
URL configuration for config project.
"""

from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static


urlpatterns = [
    path('admin/', admin.site.urls),

    path('api/account/', include("apps.accounts.urls")),
    path("api/restaurants/", include("apps.restaurants.urls")),
    path("api/menu/", include("apps.menu.urls")),
    path("api/reviews/", include("apps.reviews.urls")),
    path("api/orders/", include("apps.orders.urls")),
    path("api/chatbot/", include("apps.chatbot.urls")),
    path("api/support/", include("apps.support.urls")),
]

# Serve uploaded media files during local development
if settings.DEBUG:
    urlpatterns += static(
        settings.MEDIA_URL,
        document_root=settings.MEDIA_ROOT
    )
