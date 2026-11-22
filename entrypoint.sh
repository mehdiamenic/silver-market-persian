#!/bin/sh
set -eu
python manage.py migrate --noinput
if [ "${DEMO_MODE:-1}" = "1" ]; then
    python manage.py seed_demo
fi
exec gunicorn config.wsgi:application --bind 0.0.0.0:8000 --workers 1 --threads 4 --timeout 45 --access-logfile - --error-logfile -
