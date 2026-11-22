#!/bin/sh
set -eu
cd "$(dirname "$0")"

echo "1. Building image..."
docker compose build web

echo "2. Checking and testing new image..."
docker compose run --rm --no-deps web sh -c \
  'python manage.py check && python manage.py test market --noinput'

echo "3. Deploying tested image..."
docker compose up -d --no-deps --no-build --wait --wait-timeout 90 web

echo "Deployment command completed."
