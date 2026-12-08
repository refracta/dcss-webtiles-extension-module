from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0002_auto_20250504_2219")]
    operations = [
        migrations.AlterField(
            model_name="matcher",
            name="category",
            field=models.CharField(max_length=255),
        ),
    ]
