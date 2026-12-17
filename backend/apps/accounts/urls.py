
from django.urls import path
from rest_framework_simplejwt.views import TokenRefreshView

from .views import (
    RegisterView,
    CustomerRegistrationView,
    RestaurantOwnerRegistrationView,
    DeliveryPartnerRegistrationView,
    EmailOTPResendView,
    EmailOTPVerifyView,
    LoginView,
    ProfileView,
    ChangePasswordView,
    LogoutView,
    AdminDashboardStatsView,
    AdminUsersListView,
    AdminDeliveryPartnersView,
    ForgotPasswordView,
    ResetPasswordView,
    SavedAddressListCreateView,
    SavedAddressDetailView,
    GoogleLoginView,
    DeleteAccountView,
    SupportAgentsListView,
    StaffListCreateView,
    StaffDetailView,
    DepartmentListCreateView,
    DesignationListCreateView,
    DesignationDetailView,
    MyStaffPermissionsView,
    DepartmentDetailView,
    DeliveryPartnerOnboardingDraftView,
    DeliveryPartnerOnboardingSubmitView,
    DeliveryPartnerProfileView,
)

urlpatterns = [
    # REGISTRATION
    path("register/", RegisterView.as_view(), name="register"),
    path("register/customer/", CustomerRegistrationView.as_view(), name="customer-register"),
    path("register/restaurant-owner/", RestaurantOwnerRegistrationView.as_view(), name="restaurant-owner-register"),
    path("register/delivery-partner/", DeliveryPartnerRegistrationView.as_view(), name="delivery-partner-register"),

    # EMAIL OTP
    path("otp/email/resend/", EmailOTPResendView.as_view(), name="email-otp-resend"),
    path("otp/email/verify/", EmailOTPVerifyView.as_view(), name="email-otp-verify"),

    # DELIVERY PARTNER ONBOARDING
    path(
        "delivery-partner/onboarding/draft/",
        DeliveryPartnerOnboardingDraftView.as_view(),
        name="delivery-partner-onboarding-draft",
    ),
    path(
        "delivery-partner/onboarding/submit/",
        DeliveryPartnerOnboardingSubmitView.as_view(),
        name="delivery-partner-onboarding-submit",
    ),

    path(
        "delivery-partner/profile/",
        DeliveryPartnerProfileView.as_view(),
        name="delivery-partner-profile",
    ),
    
    # LOGIN AND AUTHENTICATION
    path("login/", LoginView.as_view(), name="login"),
    path("profile/", ProfileView.as_view(), name="profile"),
    path("change-password/", ChangePasswordView.as_view(), name="change-password"),
    path("logout/", LogoutView.as_view(), name="logout"),
    path("token/refresh/", TokenRefreshView.as_view(), name="token_refresh"),
    path("google/", GoogleLoginView.as_view(), name="google-login"),
    path("delete-account/", DeleteAccountView.as_view(), name="delete-account"),

    # ADMIN
    path("admin/dashboard-stats/", AdminDashboardStatsView.as_view(), name="admin-dashboard-stats"),
    path("admin/users/", AdminUsersListView.as_view(), name="admin-users-list"),
    path("admin/delivery-partners/", AdminDeliveryPartnersView.as_view(), name="admin-delivery-partners"),
    path("admin/delivery-partners/<int:pk>/status/", AdminDeliveryPartnersView.as_view(), name="admin-delivery-partner-status"),

    # PASSWORD RESET
    path("forgot-password/", ForgotPasswordView.as_view(), name="forgot-password"),
    path("reset-password/", ResetPasswordView.as_view(), name="reset-password"),

    # SAVED ADDRESSES
    path("addresses/", SavedAddressListCreateView.as_view(), name="saved-address-list-create"),
    path("addresses/<int:pk>/", SavedAddressDetailView.as_view(), name="saved-address-detail"),

    # SUPPORT
    path("support-agents/", SupportAgentsListView.as_view(), name="support-agents-list"),

    # STAFF MANAGEMENT
    path("staff/", StaffListCreateView.as_view(), name="staff-list-create"),
    path("staff/my-permissions/", MyStaffPermissionsView.as_view(), name="staff-my-permissions"),
    path("staff/<int:pk>/", StaffDetailView.as_view(), name="staff-detail"),

    # DEPARTMENTS AND DESIGNATIONS
    path("departments/", DepartmentListCreateView.as_view(), name="department-list-create"),
    path("departments/<int:pk>/", DepartmentDetailView.as_view(), name="department-detail",),
    path("designations/", DesignationListCreateView.as_view(), name="designation-list-create"),
    path("designations/<int:pk>/", DesignationDetailView.as_view(), name="designation-detail"),

]
