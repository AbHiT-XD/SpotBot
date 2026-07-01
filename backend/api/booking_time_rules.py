"""Shared rules for reservation/prediction start_time validation."""

from datetime import timedelta

BOOKING_SLOT_GRACE = timedelta(minutes=30)


def start_time_window_error(now, start, window_hours=24):
    """
    Return an error message for the start_time field if invalid, else None.

    - start must be <= now + window_hours.
    - If start < now, booking is allowed only while now < start + 30 minutes
      (same aligned half-hour block).
    """
    window_end = now + timedelta(hours=window_hours)
    if start > window_end:
        return "start_time must be no more than 24 hours after the current time."
    if start < now:
        if start + BOOKING_SLOT_GRACE <= now:
            return (
                "start_time is too late to book; the current half-hour slot can only "
                "be booked within 30 minutes of its start."
            )
    return None
