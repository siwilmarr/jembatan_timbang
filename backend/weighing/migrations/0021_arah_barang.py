from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("weighing", "0020_harga_per_gudang"),
    ]

    operations = [
        migrations.AddField(
            model_name="weighingtransaction",
            name="arah",
            field=models.CharField(
                blank=True,
                choices=[("in", "Barang Masuk"), ("out", "Barang Keluar")],
                default="",
                max_length=3,
            ),
        ),
    ]
