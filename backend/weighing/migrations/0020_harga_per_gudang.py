import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("weighing", "0019_gudang_alamat"),
    ]

    operations = [
        migrations.AddField(
            model_name="pricelist",
            name="warehouse",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name="+",
                to="weighing.warehouse",
                verbose_name="Gudang",
            ),
        ),
    ]
