#!/bin/sh
set -eu

cd /var/www/html

if [ -z "${APP_KEY:-}" ]; then
    echo "APP_KEY belum diatur pada environment Render."
    exit 1
fi

if [ -z "${DB_HOST:-}" ] || [ -z "${DB_DATABASE:-}" ] || [ -z "${DB_USERNAME:-}" ]; then
    echo "Konfigurasi koneksi PostgreSQL Neon belum lengkap (DB_HOST/DB_DATABASE/DB_USERNAME)."
    exit 1
fi

if [ -z "${APP_URL:-}" ] && [ -n "${RENDER_EXTERNAL_HOSTNAME:-}" ]; then
    export APP_URL="https://${RENDER_EXTERNAL_HOSTNAME}"
fi

mkdir -p \
    storage/app/private \
    storage/app/public \
    storage/framework/cache/data \
    storage/framework/sessions \
    storage/framework/views \
    storage/logs \
    bootstrap/cache

chown -R www-data:www-data storage bootstrap/cache
chmod -R ug+rwX storage bootstrap/cache

if [ ! -L public/storage ]; then
    rm -rf public/storage
    ln -s ../storage/app/public public/storage
fi

# Muat konfigurasi produksi dari environment Render.
php artisan config:clear
php artisan config:cache

# Jangan jalankan migrate:fresh, migrate:refresh, db:wipe, atau migrate otomatis.
# Database Neon sudah berisi data hasil migrasi dari MySQL.
# Route cache juga sengaja tidak dibuat karena routes/web.php memakai closure.

exec /usr/bin/supervisord -n -c /etc/supervisor/supervisord.conf
