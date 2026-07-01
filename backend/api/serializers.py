from rest_framework import serializers
from django.utils import timezone

from .booking_time_rules import start_time_window_error
from .models import Area, Reservation, Spot


class AreaSerializer(serializers.ModelSerializer):
    current_occupancy_percentage = serializers.SerializerMethodField()

    class Meta:
        model = Area
        fields = ["id", "name", "total_capacity", "current_occupancy_percentage"]

    def get_current_occupancy_percentage(self, obj):
        total_spots = getattr(obj, "total_spots", None)
        occupied_spots = getattr(obj, "occupied_spots", None)

        if total_spots and total_spots > 0:
            return round((occupied_spots / total_spots) * 100.0, 1)

        # Fallback mock occupancy for areas without persisted spot rows.
        # Keeps Admin UI in sync with demo-first behavior.
        seed = sum(ord(char) for char in str(obj.name))
        mock_percentage = 25 + ((seed * 7) % 55)  # 25%..79%
        return float(mock_percentage)


class PredictionRequestSerializer(serializers.Serializer):
    start_time = serializers.DateTimeField(required=True)
    end_time = serializers.DateTimeField(required=True)

    def validate(self, attrs):
        start = attrs["start_time"]
        end = attrs["end_time"]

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

        if errors:
            # DRF expects serializers.ValidationError, but this is the same structure.
            raise serializers.ValidationError(errors)

        return attrs


class BookingRequestSerializer(serializers.Serializer):
    spot_id = serializers.IntegerField(required=True)
    start_time = serializers.DateTimeField(required=True)
    end_time = serializers.DateTimeField(required=True)
    price_paid = serializers.DecimalField(max_digits=8, decimal_places=2, required=True)


class ReservationSerializer(serializers.ModelSerializer):
    area_name = serializers.CharField(source="spot.area.name", read_only=True)
    spot_number = serializers.CharField(source="spot.spot_number", read_only=True)
    user_email = serializers.EmailField(source="user.email", read_only=True)

    class Meta:
        model = Reservation
        fields = [
            "id",
            "user_email",
            "spot",
            "area_name",
            "spot_number",
            "start_time",
            "end_time",
            "price_paid",
            "status",
            "cancelled_at",
            "payment_reference",
            "paid_at",
            "created_at",
        ]
        read_only_fields = fields


class ReservationExtendSerializer(serializers.Serializer):
    end_time = serializers.DateTimeField(required=True)


class AdminCancelSerializer(serializers.Serializer):
    reason = serializers.CharField(required=False, allow_blank=True, max_length=200)


class MoveReservationSerializer(serializers.Serializer):
    spot_id = serializers.IntegerField(required=True)


class VerifyDisabilitySerializer(serializers.Serializer):
    # Dummy verification for demo: accept any non-empty ID.
    disability_id = serializers.CharField(required=True, allow_blank=False, max_length=64)

    def validate_disability_id(self, value):
        raw = str(value).strip()
        if not raw:
            raise serializers.ValidationError("Disability ID is required.")
        return raw


class HardwareSlotItemSerializer(serializers.Serializer):
    channel = serializers.IntegerField(min_value=1, max_value=4)
    occupied = serializers.BooleanField()


class HardwareUpdateSerializer(serializers.Serializer):
    device_id = serializers.CharField(required=True, allow_blank=False, max_length=100)
    slots = HardwareSlotItemSerializer(many=True)


class SpotHardwareStatusSerializer(serializers.ModelSerializer):
    class Meta:
        model = Spot
        fields = [
            "id",
            "spot_number",
            "hardware_channel",
            "sensor_occupied",
            "sensor_last_seen",
            "is_occupied",
        ]
        read_only_fields = fields


class SpotSerializer(serializers.ModelSerializer):
    area_name = serializers.CharField(source="area.name", read_only=True)

    class Meta:
        model = Spot
        fields = [
            "id",
            "area",
            "area_name",
            "spot_number",
            "is_occupied",
            "distance_score",
            "spot_type",
        ]
        read_only_fields = ["id", "area", "area_name", "spot_number", "distance_score"]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        # If the queryset annotated a computed occupancy for a time block,
        # expose it as `is_occupied` without altering persisted state.
        computed = getattr(instance, "computed_is_occupied", None)
        if computed is not None:
            data["is_occupied"] = bool(computed)
        else:
            # Smart Parking / admin simulation only — live IoT uses /api/hardware/status/.
            data["is_occupied"] = bool(instance.is_occupied)
        return data

