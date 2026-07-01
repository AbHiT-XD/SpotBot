# Data migration: map ESP8266 channels 1–4 to four spots in the first area (by name).

from django.db import migrations


def assign_hardware_channels(apps, schema_editor):
    Spot = apps.get_model("api", "Spot")
    Area = apps.get_model("api", "Area")

    Spot.objects.all().update(hardware_channel=None)

    first_area = Area.objects.order_by("name").first()
    if not first_area:
        return

    spots = list(
        Spot.objects.filter(area_id=first_area.id).order_by("distance_score")[:4]
    )
    for channel, spot in enumerate(spots, start=1):
        Spot.objects.filter(pk=spot.pk).update(hardware_channel=channel)


def clear_hardware_channels(apps, schema_editor):
    Spot = apps.get_model("api", "Spot")
    Spot.objects.all().update(hardware_channel=None)


class Migration(migrations.Migration):

    dependencies = [
        ("api", "0006_spot_hardware_channel_spot_sensor_last_seen_and_more"),
    ]

    operations = [
        migrations.RunPython(assign_hardware_channels, clear_hardware_channels),
    ]
