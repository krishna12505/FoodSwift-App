
from django.db import migrations, models


def approve_existing_delivery_partners(apps, schema_editor):
    Account = apps.get_model("accounts", "Account")

    Account.objects.filter(
        role="delivery_partner"
    ).update(
        delivery_partner_status="approved"
    )


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0008_registrationdraft_emailotpverification"),
    ]

    operations = [
        migrations.AddField(
            model_name="account",
            name="delivery_partner_status",
            field=models.CharField(
                choices=[
                    ("pending", "Pending Approval"),
                    ("approved", "Approved"),
                    ("rejected", "Rejected"),
                ],
                default="pending",
                max_length=20,
            ),
        ),
        migrations.RunPython(
            approve_existing_delivery_partners,
            migrations.RunPython.noop,
        ),
    ]
