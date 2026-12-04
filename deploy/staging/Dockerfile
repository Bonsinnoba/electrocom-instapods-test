FROM node:24-bookworm-slim AS storefront
WORKDIR /build
COPY storefront/package*.json ./
RUN npm ci
COPY storefront/ ./
ARG APP_URL
ARG VITE_PAYSTACK_PUBLIC_KEY
ENV VITE_API_BASE_URL=${APP_URL}/api
ENV VITE_PAYSTACK_PUBLIC_KEY=$VITE_PAYSTACK_PUBLIC_KEY
RUN test -n "$APP_URL" && npm run build

FROM node:24-bookworm-slim AS admin
WORKDIR /build
COPY admin-panel/package*.json ./
RUN npm ci
COPY admin-panel/ ./
ARG APP_URL
ARG ADMIN_APP_URL
ENV VITE_API_BASE_URL=${ADMIN_APP_URL}/api
ENV VITE_STOREFRONT_URL=${APP_URL}
RUN test -n "$ADMIN_APP_URL" && npm run build

FROM composer:2 AS dependencies
WORKDIR /build
COPY composer.json composer.lock ./
RUN composer install --no-dev --prefer-dist --no-interaction --no-progress

FROM php:8.4-apache-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends libpng-dev libwebp-dev libjpeg62-turbo-dev libfreetype6-dev libzip-dev libonig-dev default-mysql-client \
    && docker-php-ext-configure gd --with-freetype --with-jpeg --with-webp \
    && docker-php-ext-install -j2 pdo_mysql gd zip opcache mbstring \
    && a2enmod rewrite \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /srv/electrocom
COPY app/ ./app/
COPY api/ ./api/
COPY tools/ ./tools/
COPY index.php ./index.php
COPY --from=dependencies /build/app/vendor ./app/vendor
COPY --from=storefront /build/dist ./public
COPY --from=admin /build/dist ./public/admin
COPY deploy/staging/apache.conf /etc/apache2/sites-available/000-default.conf
RUN mkdir -p api/uploads api/data api/logs api/cache api/backups app/cache \
    && chown -R www-data:www-data api/uploads api/data api/logs api/cache api/backups app/cache \
    && printf 'display_errors=Off\nlog_errors=On\nexpose_php=Off\nupload_max_filesize=20M\npost_max_size=24M\n' > /usr/local/etc/php/conf.d/staging.ini
