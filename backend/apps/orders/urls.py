from django.urls import path

from .views import (
    OrderListCreateView,
    OrderDetailView,
    CustomerCancelOrderView,
    RestaurantOrderListView,
    DeliveryOrderListView,
    DeliveryLocationUpdateView,
    OrderStatusUpdateView,
    DeliveryAssignmentView,
    AvailableDeliveryPartnersView,
    AdminOrderListView,
    AdminReportsView,
    MockPaymentView,
    CartTrackingView,
    N8nAbandonedCartListView,
    N8nMarkCartReminderSentView,
    AdminCouponListCreateView,
    AdminCouponDetailView,
    CouponValidationView,
    AvailableCouponsView,
    DeliveryEarningsView,
    CustomerOrderTrackingView,
    AdminOrderExportExcelView,
)

urlpatterns = [
    # Customer orders
    path("", OrderListCreateView.as_view(), name="order-list-create"),
    path("<int:pk>/", OrderDetailView.as_view(), name="order-detail"),
    path(
        "<int:pk>/cancel/",
        CustomerCancelOrderView.as_view(),
        name="customer-cancel-order",
    ),

    # Restaurant orders
    path("restaurant/", RestaurantOrderListView.as_view(), name="restaurant-orders"),

    # Delivery partner
    path("delivery/", DeliveryOrderListView.as_view(), name="delivery-orders"),
    path(
        "delivery/location/",
        DeliveryLocationUpdateView.as_view(),
        name="delivery-location-update",
    ),
    path(
        "delivery/earnings/",
        DeliveryEarningsView.as_view(),
        name="delivery-earnings",
    ),
    path(
        "delivery-partners/",
        AvailableDeliveryPartnersView.as_view(),
        name="available-delivery-partners",
    ),
    path(
        "<int:pk>/assign-delivery/",
        DeliveryAssignmentView.as_view(),
        name="assign-delivery",
    ),

    # Order status and payment
    path("<int:pk>/status/", OrderStatusUpdateView.as_view(), name="order-status-update"),
    path("<int:pk>/mock-payment/", MockPaymentView.as_view(), name="mock-payment"),

    # Cart tracking
    path("cart/", CartTrackingView.as_view(), name="cart-tracking"),

    # Admin orders and reports
    path("admin/orders/", AdminOrderListView.as_view(), name="admin-orders"),
    path("admin/reports/", AdminReportsView.as_view(), name="admin-reports"),

    # n8n abandoned cart automation
    path(
        "n8n/abandoned-carts/",
        N8nAbandonedCartListView.as_view(),
        name="n8n-abandoned-carts",
    ),
    path(
        "n8n/mark-reminder-sent/",
        N8nMarkCartReminderSentView.as_view(),
        name="n8n-mark-reminder-sent",
    ),

    # Admin coupon management
    path(
        "admin/coupons/",
        AdminCouponListCreateView.as_view(),
        name="admin-coupon-list-create",
    ),
    path(
        "admin/coupons/<int:pk>/",
        AdminCouponDetailView.as_view(),
        name="admin-coupon-detail",
    ),

    # Customer coupon APIs
    path("coupons/validate/", CouponValidationView.as_view(), name="coupon-validation"),
    path("coupons/", AvailableCouponsView.as_view(), name="available-coupons"),

    # Customer order tracking
    path(
        "<int:pk>/tracking/",
        CustomerOrderTrackingView.as_view(),
        name="customer-order-tracking",
    ),

    # Admin order export
    path(
        "admin/orders/export-excel/",
        AdminOrderExportExcelView.as_view(),
        name="admin-orders-export-excel",
    ),
]
