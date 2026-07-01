import os
import time
from uuid import uuid4

import math
from decimal import Decimal, ROUND_HALF_UP
import joblib
import pandas as pd
from django.conf import settings
from rest_framework import status, viewsets
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Area, Spot, Reservation, UserProfile
from .serializers import (
    AreaSerializer,
    BookingRequestSerializer,
    PredictionRequestSerializer,
    AdminCancelSerializer,
    MoveReservationSerializer,
    VerifyDisabilitySerializer,
    HardwareUpdateSerializer,
    SpotHardwareStatusSerializer,
    ReservationExtendSerializer,
    ReservationSerializer,
    SpotSerializer,
)

import logging
from django.contrib.auth import authenticate, login as django_login, logout as django_logout
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.views.decorators.csrf import csrf_exempt
from django.utils.decorators import method_decorator
from rest_framework.permissions import AllowAny

logger = logging.getLogger(__name__)
from django.db.models import Count, Q
from django.db.models import Case, When, Value, BooleanField
from rest_framework.permissions import IsAuthenticated
from rest_framework.exceptions import ValidationError
from django.utils import timezone
from datetime import timedelta
from rest_framework.decorators import action


MODEL = None
MODEL_FEATURES = None
_model_load_error = None

try:
    model_path = os.path.join(settings.BASE_DIR, "parking_model.pkl")
    features_path = os.path.join(settings.BASE_DIR, "model_features.pkl")
    MODEL = joblib.load(model_path)
    MODEL_FEATURES = joblib.load(features_path)
except Exception as exc:  # noqa: BLE001 - keep server alive if files missing
    _model_load_error = str(exc)


def get_area_keys_from_features(model_features):
    area_keys = set()
    for col in model_features:
        col_name = str(col)
        if col_name.startswith("area_"):
            area_keys.add(col_name.replace("area_", "", 1))
    return sorted(area_keys)


PRICE_PER_30_MIN = Decimal("25.00")  # 1 hour => 50.00 (matches previous base_price behavior)


def _quantize_money(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _duration_blocks_30m(start_time, end_time) -> int:
    duration_minutes = max(0.0, (end_time - start_time).total_seconds() / 60.0)
    # Times are validated to strict 30-minute boundaries; ceil defensively.
    return max(1, int(math.ceil(duration_minutes / 30.0)))


def _occupancy_multiplier(predicted_occupancy: float) -> Decimal:
    if predicted_occupancy > 80:
        return Decimal("1.5")
    if predicted_occupancy > 40:
        return Decimal("1.0")
    return Decimal("0.8")


def compute_dynamic_price(start_time, end_time, predicted_occupancy: float) -> Decimal:
    """
    Dynamic pricing:
    - Base price scales with duration (per 30-minute block)
    - Occupancy multiplier adjusts price for peak / off-peak demand
    """
    blocks = _duration_blocks_30m(start_time, end_time)
    base = PRICE_PER_30_MIN * Decimal(blocks)
    return _quantize_money(base * _occupancy_multiplier(predicted_occupancy))


class AreaViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Read-only API for parking areas used by the React dashboards.
    """

    queryset = (
        Area.objects.all()
        .annotate(
            total_spots=Count("spots", distinct=True),
            occupied_spots=Count("spots", filter=Q(spots__is_occupied=True), distinct=True),
        )
        .order_by("name")
    )
    serializer_class = AreaSerializer


def ensure_mock_spots_for_area(area):
    existing_count = area.spots.count()
    if existing_count >= area.total_capacity:
        return

    start_index = existing_count + 1
    total = area.total_capacity
    premium_start = max(1, total - 9)

    for slot_index in range(start_index, total + 1):
        is_handicap = slot_index in (41, 42, 49, 50)
        is_premium = slot_index >= premium_start
        # Deterministic pseudo-random occupancy for mock data.
        seed = (slot_index * 13) + sum(ord(char) for char in area.name)
        is_occupied = (seed % 100) < (35 if is_premium else 28)
        Spot.objects.create(
            area=area,
            spot_number=f"{area.name.split(' ')[-1]}-{slot_index}",
            is_occupied=is_occupied,
            distance_score=slot_index,
            spot_type=Spot.HANDICAP if is_handicap else (Spot.VIP if is_premium else Spot.STANDARD),
        )


def bind_default_hardware_channels_if_needed():
    """
    If no spot has hardware_channel set, map channels 1–4 to the four lowest
    distance_score spots in the lexicographically first area (after ensuring
    that area has mock spots). Covers DBs where the data migration ran before
    any Spot rows existed.
    """
    if Spot.objects.filter(hardware_channel__isnull=False).exists():
        return
    first_area = Area.objects.order_by("name").first()
    if not first_area:
        return
    ensure_mock_spots_for_area(first_area)
    spots = list(Spot.objects.filter(area=first_area).order_by("distance_score")[:4])
    if len(spots) < 4:
        return
    with transaction.atomic():
        for channel, spot in enumerate(spots, start=1):
            Spot.objects.filter(pk=spot.pk).update(hardware_channel=channel)


class SpotViewSet(viewsets.ModelViewSet):
    """
    List and update spots for admin simulation controls.
    """

    serializer_class = SpotSerializer
    http_method_names = ["get", "patch", "head", "options"]

    def get_queryset(self):
        queryset = Spot.objects.select_related("area").order_by("area__name", "distance_score")
        area_id = self.request.query_params.get("area")
        if area_id:
            area = Area.objects.filter(id=area_id).first()
            if area:
                ensure_mock_spots_for_area(area)
                queryset = queryset.filter(area_id=area_id)

        # Optional time-aware availability:
        # When start_time/end_time are present, we compute a "computed" occupied value
        # from Reservation overlaps (without changing DB state).
        start_time_raw = self.request.query_params.get("start_time")
        end_time_raw = self.request.query_params.get("end_time")
        if start_time_raw or end_time_raw:
            if not (start_time_raw and end_time_raw):
                raise ValidationError({"detail": "start_time and end_time must be provided together."})

            time_serializer = PredictionRequestSerializer(
                data={"start_time": start_time_raw, "end_time": end_time_raw}
            )
            time_serializer.is_valid(raise_exception=True)
            start_time = time_serializer.validated_data["start_time"]
            end_time = time_serializer.validated_data["end_time"]

            conflicted_spot_ids = (
                Reservation.objects.filter(
                    start_time__lt=end_time,
                    end_time__gt=start_time,
                )
                .values_list("spot_id", flat=True)
                .distinct()
            )

            queryset = queryset.annotate(
                computed_is_occupied=Case(
                    When(Q(is_occupied=True) | Q(id__in=conflicted_spot_ids), then=Value(True)),
                    default=Value(False),
                    output_field=BooleanField(),
                )
            )

        return queryset


@method_decorator(csrf_exempt, name="dispatch")
class PredictBestAreaView(APIView):
    """
    POST /api/predict/
    Body: { "start_time": "<datetime string>", "end_time": "<datetime string>" }
    """

    def post(self, request, *args, **kwargs):
        request_id = str(uuid4())
        if MODEL is None or MODEL_FEATURES is None:
            logger.error(
                "prediction_unavailable request_id=%s model_loaded=%s features_loaded=%s",
                request_id,
                MODEL is not None,
                MODEL_FEATURES is not None,
            )
            return Response(
                {
                    "detail": "Prediction service is temporarily unavailable.",
                    "request_id": request_id,
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        serializer = PredictionRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        start_time = serializer.validated_data["start_time"]
        end_time = serializer.validated_data["end_time"]
        started_at = time.perf_counter()

        hour = int(start_time.hour)
        day_of_week = int(start_time.weekday())  # Monday=0 ... Sunday=6
        is_weekend = 1 if day_of_week >= 5 else 0

        # Normalize feature list to a plain list of strings
        feature_cols = list(MODEL_FEATURES)
        area_feature_cols = [c for c in feature_cols if str(c).startswith("area_")]

        area_keys = get_area_keys_from_features(feature_cols)
        results = []
        for area_key in area_keys:
            row = {col: 0 for col in feature_cols}

            # Core temporal features (if present in training features)
            if "hour" in row:
                row["hour"] = hour
            if "day_of_week" in row:
                row["day_of_week"] = day_of_week
            if "is_weekend" in row:
                row["is_weekend"] = is_weekend

            # One-hot for current area (training likely used pd.get_dummies -> "area_Area_A", etc.)
            candidate_col = f"area_{area_key}"
            if candidate_col in row:
                row[candidate_col] = 1
            else:
                # Best-effort: if the saved features include area dummy cols, try to match by suffix
                for c in area_feature_cols:
                    if str(c).endswith(area_key):
                        row[c] = 1
                        break

            X = pd.DataFrame([row], columns=feature_cols)
            pred = float(MODEL.predict(X)[0])
            pred = max(0.0, min(100.0, pred))  # clamp to [0,100]

            # Dynamic pricing
            dynamic_price = compute_dynamic_price(start_time, end_time, pred)

            results.append(
                {
                    "area_name": area_key,
                    "predicted_occupancy": round(pred, 2),
                    # JSON-friendly value for frontend
                    "dynamic_price": float(dynamic_price),
                }
            )

        recommended = min(results, key=lambda r: r["predicted_occupancy"])
        duration_ms = round((time.perf_counter() - started_at) * 1000, 2)
        pred_values = [entry["predicted_occupancy"] for entry in results]
        logger.info(
            "prediction_success request_id=%s latency_ms=%s area_count=%s pred_min=%s pred_max=%s",
            request_id,
            duration_ms,
            len(results),
            min(pred_values) if pred_values else None,
            max(pred_values) if pred_values else None,
        )

        return Response(
            {
                "request_id": request_id,
                "start_time": start_time.isoformat(),
                "end_time": end_time.isoformat(),
                # Backwards-compatible field name (legacy frontend).
                "arrival_time": start_time.isoformat(),
                "areas": results,
                "recommended_area": recommended["area_name"],
            },
            status=status.HTTP_200_OK,
        )


@method_decorator(csrf_exempt, name="dispatch")
class BookingView(APIView):
    """
    POST /api/booking/

    Body: {
      "spot_id": <int>,
      "start_time": "<datetime string>",
      "end_time": "<datetime string>",
      "price_paid": "<decimal>"
    }
    """

    permission_classes = [IsAuthenticated]

    def post(self, request, *args, **kwargs):
        serializer = BookingRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        spot_id = serializer.validated_data["spot_id"]
        start_time = serializer.validated_data["start_time"]
        end_time = serializer.validated_data["end_time"]
        # Client provides this (demo payment UI), but we compute server-side to prevent tampering.
        _client_price_paid = serializer.validated_data["price_paid"]

        spot = Spot.objects.filter(id=spot_id).first()
        if not spot:
            raise ValidationError({"spot_id": "Invalid spot_id."})

        if spot.spot_type == Spot.HANDICAP:
            profile = UserProfile.objects.filter(user=request.user).first()
            if not getattr(profile, "disability_verified", False):
                return Response(
                    {"detail": "Disability verification required for handicap spots."},
                    status=status.HTTP_403_FORBIDDEN,
                )

        # Treat admin/simulation or live sensor occupancy as unavailable for any time range.
        if spot.is_occupied:
            return Response(
                {"detail": "Selected spot is currently unavailable."},
                status=status.HTTP_409_CONFLICT,
            )

        # Compute final price (duration-aware) for the spot's area.
        # Convert area name (e.g. "Area B") to model area_key format (e.g. "Area_B").
        area_key = str(getattr(spot.area, "name", "")).strip().replace(" ", "_")
        try:
            # Mirror prediction feature engineering for the specific area.
            feature_cols = list(MODEL_FEATURES) if MODEL_FEATURES is not None else []
            area_feature_cols = [c for c in feature_cols if str(c).startswith("area_")]

            row = {col: 0 for col in feature_cols}
            if "hour" in row:
                row["hour"] = int(start_time.hour)
            if "day_of_week" in row:
                row["day_of_week"] = int(start_time.weekday())
            if "is_weekend" in row:
                row["is_weekend"] = 1 if int(start_time.weekday()) >= 5 else 0

            candidate_col = f"area_{area_key}"
            if candidate_col in row:
                row[candidate_col] = 1
            else:
                for c in area_feature_cols:
                    if str(c).endswith(area_key):
                        row[c] = 1
                        break

            predicted_occupancy = 50.0
            if MODEL is not None and feature_cols:
                X = pd.DataFrame([row], columns=feature_cols)
                predicted_occupancy = float(MODEL.predict(X)[0])
                predicted_occupancy = max(0.0, min(100.0, predicted_occupancy))
        except Exception:
            predicted_occupancy = 50.0

        computed_price = compute_dynamic_price(start_time, end_time, predicted_occupancy)

        # Validate time rules via model clean() (ensures consistent 400 responses).
        reservation = Reservation(
            user=request.user,
            spot=spot,
            start_time=start_time,
            end_time=end_time,
            price_paid=computed_price,
        )
        reservation.paid_at = timezone.now()
        try:
            reservation.full_clean()
        except Exception as exc:
            # Normalize model ValidationError into DRF ValidationError.
            # full_clean() raises django.core.exceptions.ValidationError.
            raise ValidationError(getattr(exc, "message_dict", {"detail": str(exc)}))

        # Overlap detection for the same spot:
        # existing.start < requested.end AND existing.end > requested.start
        conflicts = Reservation.objects.filter(
            spot_id=spot_id,
            status=Reservation.CONFIRMED,
            start_time__lt=end_time,
            end_time__gt=start_time,
        )
        if conflicts.exists():
            return Response(
                {"detail": "This spot is already booked for the requested time range."},
                status=status.HTTP_409_CONFLICT,
            )

        reservation.save()
        return Response(
            {
                "id": reservation.id,
                "spot_id": spot.id,
                "start_time": reservation.start_time.isoformat(),
                "end_time": reservation.end_time.isoformat(),
                "price_paid": str(reservation.price_paid),
                "status": reservation.status,
                "payment_reference": str(reservation.payment_reference),
                "paid_at": reservation.paid_at.isoformat() if reservation.paid_at else None,
            },
            status=status.HTTP_201_CREATED,
        )


class ReservationViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = ReservationSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "head", "options"]

    def get_queryset(self):
        qs = (
            Reservation.objects.select_related("spot", "spot__area")
            .order_by("-start_time")
        )
        # Admin can view all reservations.
        if getattr(self.request.user, "is_staff", False) and self.request.query_params.get("scope") == "all":
            return qs
        return qs.filter(user=self.request.user)

    @action(detail=True, methods=["post"], url_path="cancel")
    def cancel(self, request, pk=None):
        reservation = self.get_object()

        if reservation.status == Reservation.CANCELLED:
            return Response({"detail": "Reservation is already cancelled."}, status=status.HTTP_200_OK)

        now = timezone.now()
        if not (now < reservation.start_time):
            return Response(
                {"detail": "Cancellation is only allowed before the start time."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        reservation.status = Reservation.CANCELLED
        reservation.cancelled_at = now
        reservation.save(update_fields=["status", "cancelled_at"])
        return Response(ReservationSerializer(reservation).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"], url_path="extend")
    def extend(self, request, pk=None):
        reservation = self.get_object()

        if reservation.status != Reservation.CONFIRMED:
            return Response(
                {"detail": "Only confirmed reservations can be extended."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = ReservationExtendSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        new_end = serializer.validated_data["end_time"]

        # Build a candidate reservation object to reuse model validation (rounding, window, 6h cap).
        candidate = Reservation(
            user=reservation.user,
            spot=reservation.spot,
            start_time=reservation.start_time,
            end_time=new_end,
            price_paid=reservation.price_paid,
            status=reservation.status,
            payment_reference=reservation.payment_reference,
            paid_at=reservation.paid_at,
        )
        # Ensure unique checks (payment_reference) exclude the current row.
        candidate.id = reservation.id
        candidate._state.adding = False
        try:
            candidate.full_clean()
        except Exception as exc:
            raise ValidationError(getattr(exc, "message_dict", {"detail": str(exc)}))

        # Overlap detection on same spot (ignore cancelled reservations, ignore self).
        conflicts = Reservation.objects.filter(
            spot_id=reservation.spot_id,
            status=Reservation.CONFIRMED,
            start_time__lt=new_end,
            end_time__gt=reservation.start_time,
        ).exclude(id=reservation.id)
        if conflicts.exists():
            return Response(
                {"detail": "This spot is already booked for the extended time range."},
                status=status.HTTP_409_CONFLICT,
            )

        reservation.end_time = new_end
        reservation.save(update_fields=["end_time"])
        return Response(ReservationSerializer(reservation).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"], url_path="admin-cancel")
    def admin_cancel(self, request, pk=None):
        if not getattr(request.user, "is_staff", False):
            return Response({"detail": "Admin privileges required."}, status=status.HTTP_403_FORBIDDEN)

        reservation = Reservation.objects.select_related("spot", "spot__area").filter(id=pk).first()
        if not reservation:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        serializer = AdminCancelSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        if reservation.status == Reservation.CANCELLED:
            return Response(ReservationSerializer(reservation).data, status=status.HTTP_200_OK)

        reservation.status = Reservation.CANCELLED
        reservation.cancelled_at = timezone.now()
        reservation.save(update_fields=["status", "cancelled_at"])
        return Response(ReservationSerializer(reservation).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"], url_path="move")
    def move(self, request, pk=None):
        if not getattr(request.user, "is_staff", False):
            return Response({"detail": "Admin privileges required."}, status=status.HTTP_403_FORBIDDEN)

        reservation = Reservation.objects.select_related("spot", "spot__area").filter(id=pk).first()
        if not reservation:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        if reservation.status != Reservation.CONFIRMED:
            return Response({"detail": "Only confirmed reservations can be moved."}, status=status.HTTP_400_BAD_REQUEST)

        serializer = MoveReservationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        spot_id = serializer.validated_data["spot_id"]

        new_spot = Spot.objects.select_related("area").filter(id=spot_id).first()
        if not new_spot:
            raise ValidationError({"spot_id": "Invalid spot_id."})

        if new_spot.area_id != reservation.spot.area_id:
            return Response({"detail": "Reservation can only be moved within the same area."}, status=status.HTTP_400_BAD_REQUEST)

        if new_spot.is_occupied:
            return Response({"detail": "Target spot is currently unavailable."}, status=status.HTTP_409_CONFLICT)

        conflicts = Reservation.objects.filter(
            spot_id=new_spot.id,
            status=Reservation.CONFIRMED,
            start_time__lt=reservation.end_time,
            end_time__gt=reservation.start_time,
        ).exclude(id=reservation.id)
        if conflicts.exists():
            return Response(
                {"detail": "Target spot already has an overlapping reservation."},
                status=status.HTTP_409_CONFLICT,
            )

        reservation.spot = new_spot
        reservation.save(update_fields=["spot"])
        reservation = Reservation.objects.select_related("spot", "spot__area").get(id=reservation.id)
        return Response(ReservationSerializer(reservation).data, status=status.HTTP_200_OK)


class HealthCheckView(APIView):
    """
    GET /api/health/
    """

    def get(self, request, *args, **kwargs):
        model_ready = MODEL is not None and MODEL_FEATURES is not None
        return Response(
            {
                "status": "ok",
                "model_loaded": model_ready,
                "feature_count": len(MODEL_FEATURES) if MODEL_FEATURES else 0,
            },
            status=status.HTTP_200_OK,
        )


@method_decorator(csrf_exempt, name="dispatch")
class HardwareUpdateView(APIView):
    """
    POST /api/hardware/update/

    Body:
    {
      "device_id": "spotbot-esp-01",
      "slots": [
        {"channel": 1, "occupied": true},
        ...
      ]
    }

    ``occupied`` is stored as ``sensor_occupied`` as sent by the device (same
    meaning as the NodeMCU sketch: true when the spot reads occupied).
    """

    permission_classes = [AllowAny]

    def post(self, request, *args, **kwargs):
        serializer = HardwareUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        bind_default_hardware_channels_if_needed()
        slots = serializer.validated_data["slots"]
        now = timezone.now()
        updated = 0
        ignored = 0

        for slot in slots:
            channel = slot["channel"]
            occupied = slot["occupied"]
            spot = Spot.objects.filter(hardware_channel=channel).first()
            if not spot:
                ignored += 1
                continue

            spot.sensor_occupied = occupied
            spot.sensor_last_seen = now
            spot.save(update_fields=["sensor_occupied", "sensor_last_seen"])
            updated += 1

        return Response(
            {
                "detail": "Hardware update processed.",
                "device_id": serializer.validated_data["device_id"],
                "updated": updated,
                "ignored": ignored,
                "received_slots": len(slots),
            },
            status=status.HTTP_200_OK,
        )


class HardwareStatusView(APIView):
    """
    GET /api/hardware/status/
    """

    permission_classes = [IsAuthenticated]

    def get(self, request, *args, **kwargs):
        bind_default_hardware_channels_if_needed()
        spots = Spot.objects.filter(hardware_channel__isnull=False).order_by("hardware_channel")
        return Response(SpotHardwareStatusSerializer(spots, many=True).data, status=status.HTTP_200_OK)


@method_decorator(csrf_exempt, name="dispatch")
class AuthLoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, *args, **kwargs):
        email = (request.data.get("email") or "").strip().lower()
        password = request.data.get("password") or ""
        if not email or not password:
            return Response({"detail": "Email and password are required."}, status=status.HTTP_400_BAD_REQUEST)

        User = get_user_model()

        # Preserve the previously documented demo admin credentials.
        if email == "admin@spotbot.com" and password == "admin123":
            admin_user = User.objects.filter(username=email).first()
            if not admin_user:
                admin_user = User.objects.create_user(username=email, email=email, password=password)
            if not getattr(admin_user, "is_staff", False):
                admin_user.is_staff = True
                admin_user.save()

            django_login(request, admin_user)
            profile = UserProfile.objects.filter(user=admin_user).first()
            return Response(
                {
                    "email": admin_user.email,
                    "role": "admin",
                    "disability_verified": bool(getattr(profile, "disability_verified", False)),
                },
                status=status.HTTP_200_OK,
            )

        user = authenticate(request=request, username=email, password=password)
        if not user:
            # If username=email wasn't used during registration, fall back to lookup by email.
            user = User.objects.filter(email__iexact=email).first()
            if user and user.check_password(password):
                django_login(request, user)
            else:
                return Response({"detail": "Invalid email or password."}, status=status.HTTP_400_BAD_REQUEST)
        else:
            django_login(request, user)

        profile = UserProfile.objects.filter(user=user).first()
        return Response(
            {
                "email": user.email,
                "role": "admin" if getattr(user, "is_staff", False) else "user",
                "disability_verified": bool(getattr(profile, "disability_verified", False)),
            },
            status=status.HTTP_200_OK,
        )


@method_decorator(csrf_exempt, name="dispatch")
class AuthRegisterView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, *args, **kwargs):
        email = (request.data.get("email") or "").strip().lower()
        password = request.data.get("password") or ""
        if not email or not password:
            return Response({"detail": "Email and password are required."}, status=status.HTTP_400_BAD_REQUEST)

        User = get_user_model()
        if User.objects.filter(email__iexact=email).exists():
            return Response({"detail": "An account with this email already exists."}, status=status.HTTP_400_BAD_REQUEST)
        if User.objects.filter(username__iexact=email).exists():
            # We use username=email for SPA auth. If it already exists, registration can't proceed safely.
            return Response({"detail": "An account with this email already exists."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            user = User.objects.create_user(username=email, email=email, password=password)
        except IntegrityError:
            return Response(
                {"detail": "An account with this email already exists."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        django_login(request, user)
        profile = UserProfile.objects.filter(user=user).first()
        return Response(
            {
                "email": user.email,
                "role": "admin" if getattr(user, "is_staff", False) else "user",
                "disability_verified": bool(getattr(profile, "disability_verified", False)),
            },
            status=status.HTTP_201_CREATED,
        )


class AuthMeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, *args, **kwargs):
        user = request.user
        profile = UserProfile.objects.filter(user=user).first()
        return Response(
            {
                "email": user.email,
                "role": "admin" if getattr(user, "is_staff", False) else "user",
                "disability_verified": bool(getattr(profile, "disability_verified", False)),
            },
            status=status.HTTP_200_OK,
        )


@method_decorator(csrf_exempt, name="dispatch")
class VerifyDisabilityView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, *args, **kwargs):
        serializer = VerifyDisabilitySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        disability_id = serializer.validated_data["disability_id"]

        profile, _created = UserProfile.objects.get_or_create(user=request.user)
        profile.disability_verified = True
        profile.disability_id_last4 = disability_id[-4:]
        profile.disability_verified_at = timezone.now()
        profile.save(update_fields=["disability_verified", "disability_id_last4", "disability_verified_at"])

        return Response(
            {
                "detail": "Verified.",
                "disability_verified": True,
            },
            status=status.HTTP_200_OK,
        )


@method_decorator(csrf_exempt, name="dispatch")
class AuthLogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, *args, **kwargs):
        django_logout(request)
        return Response({"detail": "Logged out."}, status=status.HTTP_200_OK)

