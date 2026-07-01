from django.conf import settings
from django.db import models
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator, MaxValueValidator
from django.utils import timezone
from datetime import timedelta
from uuid import uuid4

from .booking_time_rules import start_time_window_error


class Area(models.Model):
    name = models.CharField(max_length=50, unique=True)  # e.g. "Area A"
    total_capacity = models.PositiveIntegerField(default=50)

    class Meta:
        verbose_name = "Area"
        verbose_name_plural = "Areas"

    def __str__(self):
        return f"{self.name} (capacity: {self.total_capacity})"


class Spot(models.Model):
    STANDARD = "standard"
    VIP = "vip"
    HANDICAP = "handicap"

    SPOT_TYPE_CHOICES = [
        (STANDARD, "Standard"),
        (VIP, "VIP"),
        (HANDICAP, "Handicap"),
    ]

    area = models.ForeignKey(Area, on_delete=models.CASCADE, related_name="spots")
    spot_number = models.CharField(max_length=20)
    is_occupied = models.BooleanField(default=False)
    distance_score = models.PositiveIntegerField(
        validators=[MinValueValidator(1), MaxValueValidator(50)],
        help_text="1 = closest to gate, 50 = farthest",
    )
    spot_type = models.CharField(
        max_length=20,
        choices=SPOT_TYPE_CHOICES,
        default=STANDARD,
    )
    # Hardware integration fields (kept separate from reservation occupancy state).
    hardware_channel = models.PositiveSmallIntegerField(null=True, blank=True, unique=True)
    sensor_occupied = models.BooleanField(default=False)
    sensor_last_seen = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = "Spot"
        verbose_name_plural = "Spots"
        unique_together = ("area", "spot_number")

    def __str__(self):
        return f"{self.area.name} - {self.spot_number} ({self.get_spot_type_display()})"


class UserProfile(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="profile",
    )
    disability_verified = models.BooleanField(default=False)
    disability_id_last4 = models.CharField(max_length=4, null=True, blank=True)
    disability_verified_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f"Profile for {self.user} (disability_verified={self.disability_verified})"


class Reservation(models.Model):
    CONFIRMED = "confirmed"
    CANCELLED = "cancelled"

    STATUS_CHOICES = [
        (CONFIRMED, "Confirmed"),
        (CANCELLED, "Cancelled"),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="reservations",
    )
    spot = models.ForeignKey(
        Spot,
        on_delete=models.CASCADE,
        related_name="reservations",
    )
    start_time = models.DateTimeField()
    end_time = models.DateTimeField()
    price_paid = models.DecimalField(max_digits=8, decimal_places=2)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=CONFIRMED)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    payment_reference = models.UUIDField(default=uuid4, unique=True, editable=False)
    paid_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Reservation"
        verbose_name_plural = "Reservations"
        ordering = ["-start_time"]

    def __str__(self):
        return f"Reservation for {self.spot} by {self.user} ({self.start_time} - {self.end_time})"

    def clean(self):
        """
        Enforce strict time-slot booking rules:
        - end_time must be strictly after start_time
        - start_time must be <= now + 24h; if start_time is in the past, it is allowed
          only within 30 minutes after that aligned slot start (same half-hour block)
        - start_time/end_time minutes must be exactly 00 or 30
        - total duration must be <= 6 hours
        """
        super().clean()

        if self.start_time is None or self.end_time is None:
            # Let field-level validation handle required-ness.
            return

        start = self.start_time
        end = self.end_time

        now = timezone.now()

        errors = {}

        # Strict 30/00 rounding (also reject seconds/microseconds to avoid 14:30:15).
        if start.minute not in (0, 30) or start.second != 0 or start.microsecond != 0:
            errors["start_time"] = "start_time minute must be exactly 00 or 30."
        if end.minute not in (0, 30) or end.second != 0 or end.microsecond != 0:
            errors["end_time"] = "end_time minute must be exactly 00 or 30."

        # End must be strictly after start.
        if not (end > start):
            errors["end_time"] = "end_time must be strictly after start_time."

        start_window_msg = start_time_window_error(now, start)
        if start_window_msg:
            errors["start_time"] = start_window_msg

        if (end - start) > timedelta(hours=6):
            errors["end_time"] = "Reservation duration cannot exceed 6 hours."

        if errors:
            raise ValidationError(errors)

    # payment_reference is auto-generated via UUIDField default