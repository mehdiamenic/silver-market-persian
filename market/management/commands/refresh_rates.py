import time
from django.core.management.base import BaseCommand, CommandError
from django.db import close_old_connections
from django.utils import timezone
from market.services import expire_orders, fetch_rate


class Command(BaseCommand):
    help = 'Fetch a validated NerkhAra rate; optionally repeat in a worker.'

    def add_arguments(self, parser):
        parser.add_argument('--loop', action='store_true')

    def handle(self, *args, **options):
        while True:
            try:
                rate = fetch_rate()
                self.stdout.write(f'{timezone.now().isoformat()} rate={rate.rial_per_gram} IRR/g source={rate.source_time.isoformat()}')
            except Exception as error:
                self.stderr.write(f'{timezone.now().isoformat()} refresh failed: {error}')
                if not options['loop']:
                    raise CommandError('Rate refresh failed. The previous timestamped rate was retained.')
            finally:
                expire_orders()
                close_old_connections()
            if not options['loop']:
                return
            time.sleep(300)
