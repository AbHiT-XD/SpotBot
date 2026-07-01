from datetime import datetime, timedelta
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from .models import Area, Spot, Reservation, UserProfile
from . import views


class DummyModel:
    def predict(self, dataframe):
        row = dataframe.iloc[0].to_dict()
        if row.get("area_Area_A") == 1:
            return [22.0]
        if row.get("area_Area_B") == 1:
            return [67.0]
        return [45.0]


class PredictApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.prev_model = views.MODEL
        self.prev_features = views.MODEL_FEATURES
        self.prev_error = views._model_load_error

    def tearDown(self):
        views.MODEL = self.prev_model
        views.MODEL_FEATURES = self.prev_features
        views._model_load_error = self.prev_error

    def test_predict_returns_503_when_model_is_missing(self):
        views.MODEL = None
        views.MODEL_FEATURES = None

        response = self.client.post(
            "/api/predict/",
            {"start_time": "2026-04-07T10:00:00Z", "end_time": "2026-04-07T11:00:00Z"},
            format="json",
        )

        self.assertEqual(response.status_code, 503)
        self.assertIn("detail", response.data)
        self.assertIn("request_id", response.data)

    def test_predict_returns_400_for_invalid_datetime(self):
        views.MODEL = DummyModel()
        views.MODEL_FEATURES = ["hour", "day_of_week", "is_weekend", "area_Area_A", "area_Area_B"]

        response = self.client.post(
            "/api/predict/",
            {"start_time": "not-a-date", "end_time": "2026-04-07T11:00:00Z"},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertTrue("start_time" in response.data or "end_time" in response.data)

    def test_predict_returns_ranked_areas(self):
        views.MODEL = DummyModel()
        views.MODEL_FEATURES = ["hour", "day_of_week", "is_weekend", "area_Area_A", "area_Area_B"]

        now = timezone.now()
        # Ensure strict rounding: minutes exactly 00 or 30.
        rounded_start = now.replace(second=0, microsecond=0)
        if rounded_start.minute % 30 != 0:
            rounded_start = rounded_start + timedelta(minutes=(30 - (rounded_start.minute % 30)))
        end_time = rounded_start + timedelta(hours=1)

        response = self.client.post(
            "/api/predict/",
            {"start_time": rounded_start.isoformat(), "end_time": end_time.isoformat()},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertIn("areas", response.data)
        self.assertEqual(len(response.data["areas"]), 2)
        self.assertEqual(response.data["recommended_area"], "Area_A")

        area_values = [area["predicted_occupancy"] for area in response.data["areas"]]
        self.assertTrue(all(0.0 <= value <= 100.0 for value in area_values))


class AreaOverviewApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_areas_endpoint_returns_computed_occupancy_from_spots(self):
        area = Area.objects.create(name="Area A", total_capacity=50)
        Spot.objects.create(area=area, spot_number="A-1", is_occupied=True, distance_score=1)
        Spot.objects.create(area=area, spot_number="A-2", is_occupied=False, distance_score=2)

        response = self.client.get("/api/areas/")

        self.assertEqual(response.status_code, 200)
        self.assertTrue(len(response.data) >= 1)
        first_area = next((item for item in response.data if item["name"] == "Area A"), None)
        self.assertIsNotNone(first_area)
        self.assertEqual(first_area["current_occupancy_percentage"], 50.0)

    def test_areas_endpoint_returns_mock_occupancy_when_no_spots(self):
        Area.objects.create(name="Area F", total_capacity=50)

        response = self.client.get("/api/areas/")

        self.assertEqual(response.status_code, 200)
        first_area = next((item for item in response.data if item["name"] == "Area F"), None)
        self.assertIsNotNone(first_area)
        self.assertIsInstance(first_area["current_occupancy_percentage"], float)

    def test_spot_patch_toggles_booked_and_premium(self):
        area = Area.objects.create(name="Area Z", total_capacity=2)
        spot = Spot.objects.create(
            area=area,
            spot_number="Z-1",
            is_occupied=False,
            distance_score=1,
            spot_type=Spot.STANDARD,
        )

        response = self.client.patch(
            f"/api/spots/{spot.id}/",
            {"is_occupied": True, "spot_type": Spot.VIP},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        spot.refresh_from_db()
        self.assertTrue(spot.is_occupied)
        self.assertEqual(spot.spot_type, Spot.VIP)


class BookingApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        User = get_user_model()
        self.user = User.objects.create_user(username="u1", email="u1@example.com", password="pass123")

        self.area = Area.objects.create(name="Area B", total_capacity=2)
        self.spot = Spot.objects.create(
            area=self.area,
            spot_number="B-1",
            is_occupied=False,
            distance_score=1,
            spot_type=Spot.STANDARD,
        )

    def _rounded_slot(self, minutes_from_now):
        dt = timezone.now() + timedelta(minutes=minutes_from_now)
        dt = dt.replace(second=0, microsecond=0)
        remainder = dt.minute % 30
        if remainder != 0:
            dt = dt + timedelta(minutes=(30 - remainder))
        dt = dt.replace(second=0, microsecond=0)
        return dt

    def test_booking_rejects_outside_24h_window(self):
        self.client.force_authenticate(user=self.user)
        start_time = self._rounded_slot(25 * 60)  # ~25 hours
        end_time = start_time + timedelta(hours=1)

        response = self.client.post(
            "/api/booking/",
            {
                "spot_id": self.spot.id,
                "start_time": start_time.isoformat(),
                "end_time": end_time.isoformat(),
                "price_paid": "100.00",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)

    def test_booking_overlap_returns_409(self):
        self.client.force_authenticate(user=self.user)
        start_time = self._rounded_slot(60)  # +1h
        end_time = start_time + timedelta(hours=1)

        # Existing reservation
        Reservation.objects.create(
            user=self.user,
            spot=self.spot,
            start_time=start_time,
            end_time=end_time,
            price_paid="50.00",
        )

        # Overlapping request: shares some time with existing reservation
        overlap_start = start_time + timedelta(minutes=30)
        overlap_end = overlap_start + timedelta(hours=1)

        response = self.client.post(
            "/api/booking/",
            {
                "spot_id": self.spot.id,
                "start_time": overlap_start.isoformat(),
                "end_time": overlap_end.isoformat(),
                "price_paid": "100.00",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 409)

    def test_booking_allows_current_half_hour_slot_within_grace(self):
        self.client.force_authenticate(user=self.user)
        fixed_now = timezone.make_aware(datetime(2026, 4, 10, 11, 31, 0))
        start_time = timezone.make_aware(datetime(2026, 4, 10, 11, 30, 0))
        end_time = timezone.make_aware(datetime(2026, 4, 10, 12, 30, 0))
        with patch("django.utils.timezone.now", return_value=fixed_now):
            response = self.client.post(
                "/api/booking/",
                {
                    "spot_id": self.spot.id,
                    "start_time": start_time.isoformat(),
                    "end_time": end_time.isoformat(),
                    "price_paid": "100.00",
                },
                format="json",
            )
        self.assertEqual(response.status_code, 201)

    def test_booking_rejects_start_after_grace_period(self):
        self.client.force_authenticate(user=self.user)
        fixed_now = timezone.make_aware(datetime(2026, 4, 10, 12, 0, 0))
        start_time = timezone.make_aware(datetime(2026, 4, 10, 11, 30, 0))
        end_time = timezone.make_aware(datetime(2026, 4, 10, 12, 30, 0))
        with patch("django.utils.timezone.now", return_value=fixed_now):
            response = self.client.post(
                "/api/booking/",
                {
                    "spot_id": self.spot.id,
                    "start_time": start_time.isoformat(),
                    "end_time": end_time.isoformat(),
                    "price_paid": "100.00",
                },
                format="json",
            )
        self.assertEqual(response.status_code, 400)
        self.assertIn("start_time", response.data)


class ReservationManagementApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        User = get_user_model()
        self.user1 = User.objects.create_user(username="u1", email="u1@example.com", password="pass123")
        self.user2 = User.objects.create_user(username="u2", email="u2@example.com", password="pass123")

        self.area = Area.objects.create(name="Area C", total_capacity=2)
        self.spot = Spot.objects.create(
            area=self.area,
            spot_number="C-1",
            is_occupied=False,
            distance_score=1,
            spot_type=Spot.STANDARD,
        )

    def _rounded_slot(self, minutes_from_now):
        dt = timezone.now() + timedelta(minutes=minutes_from_now)
        dt = dt.replace(second=0, microsecond=0)
        remainder = dt.minute % 30
        if remainder != 0:
            dt = dt + timedelta(minutes=(30 - remainder))
        dt = dt.replace(second=0, microsecond=0)
        return dt

    def test_list_only_returns_own_reservations(self):
        start = self._rounded_slot(60)
        end = start + timedelta(hours=1)
        Reservation.objects.create(user=self.user1, spot=self.spot, start_time=start, end_time=end, price_paid="50.00")
        Reservation.objects.create(user=self.user2, spot=self.spot, start_time=start, end_time=end, price_paid="50.00")

        self.client.force_authenticate(user=self.user1)
        res = self.client.get("/api/reservations/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data), 1)
        self.assertEqual(res.data[0]["spot_number"], "C-1")

    def test_cancel_allowed_only_before_start(self):
        self.client.force_authenticate(user=self.user1)
        start = self._rounded_slot(60)
        end = start + timedelta(hours=1)
        r = Reservation.objects.create(user=self.user1, spot=self.spot, start_time=start, end_time=end, price_paid="50.00")

        cancel = self.client.post(f"/api/reservations/{r.id}/cancel/")
        self.assertEqual(cancel.status_code, 200)
        self.assertEqual(cancel.data["status"], "cancelled")
        self.assertIsNotNone(cancel.data["cancelled_at"])

        # Cannot cancel when start_time is in the past
        past_start = self._rounded_slot(-60)
        past_end = past_start + timedelta(hours=1)
        r2 = Reservation.objects.create(user=self.user1, spot=self.spot, start_time=past_start, end_time=past_end, price_paid="50.00")
        cancel2 = self.client.post(f"/api/reservations/{r2.id}/cancel/")
        self.assertEqual(cancel2.status_code, 400)

    def test_extend_respects_6h_cap_and_overlap(self):
        self.client.force_authenticate(user=self.user1)
        start = self._rounded_slot(60)
        end = start + timedelta(hours=1)
        r = Reservation.objects.create(user=self.user1, spot=self.spot, start_time=start, end_time=end, price_paid="50.00")

        # Overlap reservation by another user on same spot later
        other_start = start + timedelta(hours=2)
        other_end = other_start + timedelta(hours=1)
        Reservation.objects.create(user=self.user2, spot=self.spot, start_time=other_start, end_time=other_end, price_paid="50.00")

        # Attempt to extend into the overlap window -> 409
        new_end = (start + timedelta(hours=3)).isoformat()
        extend = self.client.post(f"/api/reservations/{r.id}/extend/", {"end_time": new_end}, format="json")
        self.assertEqual(extend.status_code, 409)

        # Attempt to extend beyond 6h cap -> 400
        too_far = (start + timedelta(hours=7)).isoformat()
        extend2 = self.client.post(f"/api/reservations/{r.id}/extend/", {"end_time": too_far}, format="json")
        self.assertEqual(extend2.status_code, 400)


class AdminOverrideApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        User = get_user_model()
        self.admin = User.objects.create_user(username="admin1", email="admin1@example.com", password="pass123")
        self.admin.is_staff = True
        self.admin.save()
        self.user = User.objects.create_user(username="u1", email="u1@example.com", password="pass123")

        self.area1 = Area.objects.create(name="Area D", total_capacity=2)
        self.area2 = Area.objects.create(name="Area E", total_capacity=2)

        self.spot1 = Spot.objects.create(
            area=self.area1,
            spot_number="D-1",
            is_occupied=False,
            distance_score=1,
            spot_type=Spot.STANDARD,
        )
        self.spot2 = Spot.objects.create(
            area=self.area1,
            spot_number="D-2",
            is_occupied=False,
            distance_score=2,
            spot_type=Spot.STANDARD,
        )
        self.other_area_spot = Spot.objects.create(
            area=self.area2,
            spot_number="E-1",
            is_occupied=False,
            distance_score=1,
            spot_type=Spot.STANDARD,
        )

        now = timezone.now().replace(second=0, microsecond=0)
        rem = now.minute % 30
        if rem:
            now = now + timedelta(minutes=(30 - rem))
        self.start = now + timedelta(minutes=60)
        self.end = self.start + timedelta(hours=1)

        self.reservation = Reservation.objects.create(
            user=self.user,
            spot=self.spot1,
            start_time=self.start,
            end_time=self.end,
            price_paid="50.00",
        )

    def test_admin_cancel_requires_staff(self):
        # Non-staff => 403
        self.client.force_authenticate(user=self.user)
        r = self.client.post(f"/api/reservations/{self.reservation.id}/admin-cancel/", {}, format="json")
        self.assertEqual(r.status_code, 403)

        # Staff => 200 and cancelled
        self.client.force_authenticate(user=self.admin)
        r2 = self.client.post(f"/api/reservations/{self.reservation.id}/admin-cancel/", {}, format="json")
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(r2.data["status"], "cancelled")

    def test_move_requires_staff_and_same_area(self):
        # Non-staff => 403
        self.client.force_authenticate(user=self.user)
        r = self.client.post(
            f"/api/reservations/{self.reservation.id}/move/",
            {"spot_id": self.spot2.id},
            format="json",
        )
        self.assertEqual(r.status_code, 403)

        # Staff cannot move across areas => 400
        self.client.force_authenticate(user=self.admin)
        r2 = self.client.post(
            f"/api/reservations/{self.reservation.id}/move/",
            {"spot_id": self.other_area_spot.id},
            format="json",
        )
        self.assertEqual(r2.status_code, 400)

        # Staff move within same area => 200
        r3 = self.client.post(
            f"/api/reservations/{self.reservation.id}/move/",
            {"spot_id": self.spot2.id},
            format="json",
        )
        self.assertEqual(r3.status_code, 200)
        self.assertEqual(r3.data["spot_number"], "D-2")

    def test_move_rejects_overlap_on_target_spot(self):
        # Create overlapping reservation on spot2
        Reservation.objects.create(
            user=self.user,
            spot=self.spot2,
            start_time=self.start + timedelta(minutes=30),
            end_time=self.end + timedelta(minutes=30),
            price_paid="50.00",
        )

        self.client.force_authenticate(user=self.admin)
        r = self.client.post(
            f"/api/reservations/{self.reservation.id}/move/",
            {"spot_id": self.spot2.id},
            format="json",
        )
        self.assertEqual(r.status_code, 409)


class DisabilityVerificationApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        User = get_user_model()
        self.user = User.objects.create_user(username="dv1@example.com", email="dv1@example.com", password="pass123")
        self.admin = User.objects.create_user(username="dvadmin@example.com", email="dvadmin@example.com", password="pass123")
        self.admin.is_staff = True
        self.admin.save()

        self.area = Area.objects.create(name="Area A", total_capacity=50)
        self.handicap_spot = Spot.objects.create(
            area=self.area,
            spot_number="A-41",
            is_occupied=False,
            distance_score=41,
            spot_type=Spot.HANDICAP,
        )

        now = timezone.now().replace(second=0, microsecond=0)
        rem = now.minute % 30
        if rem:
            now = now + timedelta(minutes=(30 - rem))
        self.start = now + timedelta(minutes=60)
        self.end = self.start + timedelta(hours=1)

    def test_verify_disability_sets_profile_flag(self):
        self.client.force_authenticate(user=self.user)
        res = self.client.post("/api/auth/verify-disability/", {"disability_id": "0123456789"}, format="json")
        self.assertEqual(res.status_code, 200)
        profile = UserProfile.objects.get(user=self.user)
        self.assertTrue(profile.disability_verified)
        self.assertEqual(profile.disability_id_last4, "6789")

        me = self.client.get("/api/auth/me/")
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.data.get("disability_verified"), True)

    def test_booking_handicap_requires_verification(self):
        self.client.force_authenticate(user=self.user)
        res = self.client.post(
            "/api/booking/",
            {
                "spot_id": self.handicap_spot.id,
                "start_time": self.start.isoformat(),
                "end_time": self.end.isoformat(),
                "price_paid": "50.00",
            },
            format="json",
        )
        self.assertEqual(res.status_code, 403)

        self.client.post("/api/auth/verify-disability/", {"disability_id": "1111111111"}, format="json")
        res2 = self.client.post(
            "/api/booking/",
            {
                "spot_id": self.handicap_spot.id,
                "start_time": self.start.isoformat(),
                "end_time": self.end.isoformat(),
                "price_paid": "50.00",
            },
            format="json",
        )
        self.assertEqual(res2.status_code, 201)

    def test_admin_can_set_handicap_spot_type(self):
        area = Area.objects.create(name="Area B", total_capacity=2)
        spot = Spot.objects.create(
            area=area,
            spot_number="B-1",
            is_occupied=False,
            distance_score=1,
            spot_type=Spot.STANDARD,
        )
        self.client.force_authenticate(user=self.admin)
        res = self.client.patch(f"/api/spots/{spot.id}/", {"spot_type": Spot.HANDICAP}, format="json")
        self.assertEqual(res.status_code, 200)
        spot.refresh_from_db()
        self.assertEqual(spot.spot_type, Spot.HANDICAP)


class HardwareSpotDisplayApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.area = Area.objects.create(name="Hardware Display Area", total_capacity=10)
        self.mapped_spots = []
        for i in range(4):
            self.mapped_spots.append(
                Spot.objects.create(
                    area=self.area,
                    spot_number=f"HW-{i + 1}",
                    is_occupied=False,
                    distance_score=i + 1,
                    hardware_channel=i + 1,
                    sensor_occupied=False,
                )
            )

    def test_sensor_occupancy_does_not_merge_into_get_spots(self):
        """Smart Parking GET /spots/ uses simulation is_occupied only, not live IR."""
        post_res = self.client.post(
            "/api/hardware/update/",
            {
                "device_id": "spotbot-esp-01",
                "slots": [
                    {"channel": 1, "occupied": True},
                    {"channel": 2, "occupied": False},
                    {"channel": 3, "occupied": False},
                    {"channel": 4, "occupied": False},
                ],
            },
            format="json",
        )
        self.assertEqual(post_res.status_code, 200)
        self.assertEqual(post_res.data.get("updated"), 4)

        res = self.client.get(f"/api/spots/?area={self.area.id}")
        self.assertEqual(res.status_code, 200)
        by_id = {s["id"]: s for s in res.data}

        self.assertFalse(by_id[self.mapped_spots[0].id]["is_occupied"])
        self.assertFalse(by_id[self.mapped_spots[1].id]["is_occupied"])

        self.mapped_spots[0].refresh_from_db()
        self.assertTrue(self.mapped_spots[0].sensor_occupied)
        self.assertFalse(self.mapped_spots[0].is_occupied)

    def test_get_spots_reflects_simulation_is_occupied(self):
        spot = self.mapped_spots[0]
        patch_res = self.client.patch(f"/api/spots/{spot.id}/", {"is_occupied": True}, format="json")
        self.assertEqual(patch_res.status_code, 200)
        res = self.client.get(f"/api/spots/?area={self.area.id}")
        self.assertEqual(res.status_code, 200)
        by_id = {s["id"]: s for s in res.data}
        self.assertTrue(by_id[spot.id]["is_occupied"])


class HardwareStatusAutoBindTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        User = get_user_model()
        self.user = User.objects.create_user(username="hwbind", email="hwbind@example.com", password="pass123")
        self.area = Area.objects.create(name="AAA Hardware Bind", total_capacity=10)
        for i in range(4):
            Spot.objects.create(
                area=self.area,
                spot_number=f"Bind-{i + 1}",
                is_occupied=False,
                distance_score=i + 1,
                hardware_channel=None,
            )

    def test_hardware_status_binds_channels_when_none_set(self):
        self.assertFalse(Spot.objects.filter(hardware_channel__isnull=False).exists())
        self.client.force_authenticate(user=self.user)
        res = self.client.get("/api/hardware/status/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data), 4)
        self.assertEqual(sorted(s["hardware_channel"] for s in res.data), [1, 2, 3, 4])
        self.assertIn("is_occupied", res.data[0])
        self.assertTrue(Spot.objects.filter(hardware_channel__isnull=False).exists())

    def test_hardware_post_binds_then_updates_when_no_channels(self):
        self.assertFalse(Spot.objects.filter(hardware_channel__isnull=False).exists())
        post_res = self.client.post(
            "/api/hardware/update/",
            {
                "device_id": "spotbot-esp-01",
                "slots": [
                    {"channel": 1, "occupied": True},
                    {"channel": 2, "occupied": False},
                    {"channel": 3, "occupied": False},
                    {"channel": 4, "occupied": False},
                ],
            },
            format="json",
        )
        self.assertEqual(post_res.status_code, 200)
        self.assertEqual(post_res.data.get("updated"), 4)
        ch1 = Spot.objects.get(hardware_channel=1)
        self.assertTrue(ch1.sensor_occupied)
