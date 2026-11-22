import sqlite3
from datetime import datetime
from pathlib import Path
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = 'Create and verify a SQLite backup outside the live database file.'

    def add_arguments(self, parser):
        parser.add_argument('--directory', default=str(settings.DATA_DIR / 'backups'))

    def handle(self, *args, **options):
        folder = Path(options['directory']).resolve()
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f'silver-{datetime.now():%Y%m%d-%H%M%S-%f}.sqlite3'
        source_path = Path(settings.DATABASES['default']['NAME']).resolve()
        with sqlite3.connect(source_path.as_uri() + '?mode=ro', uri=True) as source:
            with sqlite3.connect(path) as destination:
                source.backup(destination)
                result = destination.execute('PRAGMA integrity_check').fetchone()[0]
        if result != 'ok':
            raise CommandError(f'Backup validation failed: {result}')
        self.stdout.write(f'Backup verified: {path}')
