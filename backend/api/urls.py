from django.urls import path

from .views import (
    AuthLoginView,
    AuthLogoutView,
    AuthMeView,
    AuthRegisterView,
    VerifyDisabilityView,
    BookingView,
    HealthCheckView,
    PredictBestAreaView,
    HardwareUpdateView,
    HardwareStatusView,
)


urlpatterns = [
    path("predict/", PredictBestAreaView.as_view(), name="predict-best-area"),
    path("booking/", BookingView.as_view(), name="booking"),
    path("auth/login/", AuthLoginView.as_view(), name="auth-login"),
    path("auth/register/", AuthRegisterView.as_view(), name="auth-register"),
    path("auth/me/", AuthMeView.as_view(), name="auth-me"),
    path("auth/logout/", AuthLogoutView.as_view(), name="auth-logout"),
    path("auth/verify-disability/", VerifyDisabilityView.as_view(), name="verify-disability"),
    path("health/", HealthCheckView.as_view(), name="health-check"),
    path("hardware/update/", HardwareUpdateView.as_view(), name="hardware-update"),
    path("hardware/status/", HardwareStatusView.as_view(), name="hardware-status"),
]

