from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion

from core.models import new_key_nonce


def provision_keys(apps, schema_editor):
    users = apps.get_model(settings.AUTH_USER_MODEL).objects.using(schema_editor.connection.alias)
    keys = apps.get_model("core", "TranslationAPIKey").objects.using(schema_editor.connection.alias)
    keys.bulk_create([keys.model(owner_id=pk) for pk in users.values_list("pk", flat=True)], batch_size=500, ignore_conflicts=True)


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0003_expand_matcher_category"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]
    operations = [
        migrations.CreateModel(
            name="TranslationAPIKey",
            fields=[
                ("owner", models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, primary_key=True, serialize=False, to=settings.AUTH_USER_MODEL)),
                ("nonce", models.CharField(default=new_key_nonce, editable=False, max_length=32)),
            ],
        ),
        migrations.RunPython(provision_keys, migrations.RunPython.noop),
    ]
