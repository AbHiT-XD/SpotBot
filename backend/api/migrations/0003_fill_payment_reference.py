import uuid
from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0002_reservation_cancelled_at_reservation_paid_at_and_more'),
    ]

    def fill_payment_reference(apps, schema_editor):
        Reservation = apps.get_model("api", "Reservation")
        # Backfill legacy rows that were created before payment_reference existed.
        for row in Reservation.objects.filter(payment_reference=""):
            row.payment_reference = uuid.uuid4().hex
            row.save(update_fields=["payment_reference"])

    operations = [
        migrations.RunPython(fill_payment_reference, migrations.RunPython.noop),
    ]
