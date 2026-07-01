from django.contrib import admin

from .models import Area, Spot, Reservation


@admin.register(Area)
class AreaAdmin(admin.ModelAdmin):
    list_display = ("name", "total_capacity")
    search_fields = ("name",)


@admin.register(Spot)
class SpotAdmin(admin.ModelAdmin):
    list_display = ("area", "spot_number", "is_occupied", "spot_type", "distance_score")
    list_filter = ("area", "is_occupied", "spot_type")
    search_fields = ("spot_number",)


@admin.register(Reservation)
class ReservationAdmin(admin.ModelAdmin):
    list_display = ("user", "spot", "start_time", "end_time", "price_paid", "created_at")
    list_filter = ("start_time", "end_time", "spot__area")
    search_fields = ("user__email", "user__username", "spot__spot_number")

