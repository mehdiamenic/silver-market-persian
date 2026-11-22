from datetime import timedelta
from decimal import Decimal
from django.conf import settings
from django.contrib.auth.models import User
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from market.models import Listing, Profile, Rate


class Command(BaseCommand):
    help = 'Create clearly marked local demonstration accounts, listings and chart data.'

    @transaction.atomic
    def handle(self, *args, **options):
        if not settings.DEMO_MODE:
            raise CommandError('Demo seeding requires DEMO_MODE=1.')
        accounts = [
            ('buyer', '09120000001', 'خریدار نمونه', '', 'تهران'),
            ('seller', '09120000002', 'آرمان رضایی', 'نقره آریا', 'تهران'),
            ('seller', '09120000003', 'سارا امینی', 'نقره سپهر', 'اصفهان'),
        ]
        sellers = []
        for role, phone, name, store, city in accounts:
            user, created = User.objects.get_or_create(username=f'{role}:{phone}', defaults={'email': f'{role}{phone[-2:]}@example.test'})
            if created:
                user.set_password('SilverDemo!2026')
                user.save()
            profile, _ = Profile.objects.get_or_create(user=user, defaults={'role': role, 'phone': phone, 'name': name, 'email': user.email, 'store_name': store, 'city': city})
            if role == 'seller':
                sellers.append(profile)
        if not Listing.objects.exists():
            for index, (kind, weight, purity) in enumerate([
                ('grain', '100', 999), ('melted', '250', 999), ('grain', '50', 995),
                ('melted', '125.5', 999), ('grain', '500', 999), ('melted', '200', 925),
            ]):
                seller = sellers[index % len(sellers)]
                Listing.objects.create(seller=seller, kind=kind, weight_mg=int(Decimal(weight) * 1000), purity=purity, city=seller.city, description='محمولهٔ نمایشی برای بررسی مسیر خرید و فروش. تصویر محصول نمونه است.')
        if not Rate.objects.exists():
            now = timezone.now()
            for index in range(61):
                value = 3900000 + index * 6500 + ((index * 17) % 11 - 5) * 9000
                Rate.objects.create(rial_per_gram=value, source_time=now - timedelta(hours=(60 - index) * 12), change_pct='0.85', is_demo=True)
        self.stdout.write(self.style.SUCCESS('Demo ready. Buyer 09120000001; seller 09120000002; password SilverDemo!2026'))
