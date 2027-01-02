"""
Dua penerimaan tanggal 2 Januari 2027 terbaca pengiriman karena Timbang 1 lebih
ringan. Hanya baris ini yang diubah, dan hanya kalau arahnya belum diisi orang.
"""

from datetime import datetime, timezone

from django.db import migrations

# Nomor polisi, Timbang 1, Timbang 2
RECEIPTS = [("KT1847YA", 920, 1000), ("DA2772WC", 140, 150)]
# 2 Januari 2027 WITA
START = datetime(2027, 1, 1, 16, tzinfo=timezone.utc)
END = datetime(2027, 1, 2, 16, tzinfo=timezone.utc)


def fix(apps, schema_editor):
    rows = apps.get_model("weighing", "WeighingTransaction").objects
    for plate, first, second in RECEIPTS:
        rows.filter(
            nomor_polisi=plate,
            berat_kg=first,
            berat_tara_kg=second,
            created_at_local__gte=START,
            created_at_local__lt=END,
            arah="",
        ).update(arah="in")


class Migration(migrations.Migration):

    dependencies = [
        ("weighing", "0021_arah_barang"),
    ]

    operations = [migrations.RunPython(fix, migrations.RunPython.noop)]
