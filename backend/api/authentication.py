from django.conf import settings
from rest_framework.authentication import SessionAuthentication


class SessionAuthenticationNoCSRF(SessionAuthentication):
    """
    Dev-only session auth that bypasses DRF's CSRF enforcement.

    Reason: your SPA (Vite on :5173) sends cookie-based session requests to Django.
    Handling CSRF tokens correctly across the SPA/dev setup is more work than needed for
    local development. We keep CSRF enforcement in non-debug environments.
    """

    def enforce_csrf(self, request):
        if getattr(settings, "DEBUG", False):
            return
        return super().enforce_csrf(request)

