#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

echo "==> Pulling the image and starting the container..."
docker compose pull
docker compose up -d
echo "==> Done."
docker compose ps
