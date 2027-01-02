from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("weighing", "0022_perbaiki_arah_penerimaan"),
    ]

    operations = [
        migrations.AddField(
            model_name="weighingtransaction",
            name="manual_reason",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
    ]
