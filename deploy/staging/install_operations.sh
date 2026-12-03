#!/bin/sh
set -eu
[ "$(id -u)" = 0 ] || { echo 'Run with sudo.' >&2; exit 1; }
[ -f /opt/electrocom/deploy/staging/compose.yaml ] || exit 1
cat > /etc/cron.d/electrocom-workers <<'CRON'
# Explicit schedules; processes are bounded and never overlap their own run.
* * * * * root cd /opt/electrocom && /usr/bin/flock -n /run/lock/electrocom-picking.lock /usr/bin/timeout 55s /usr/bin/docker compose -f deploy/staging/compose.yaml exec -T --user www-data app php tools/run_worker.php picking >> /var/log/electrocom-workers.log 2>&1
* * * * * root cd /opt/electrocom && /usr/bin/flock -n /run/lock/electrocom-notifications.lock /usr/bin/timeout 55s /usr/bin/docker compose -f deploy/staging/compose.yaml exec -T --user www-data app php tools/run_worker.php notifications >> /var/log/electrocom-workers.log 2>&1
* * * * * root cd /opt/electrocom && /usr/bin/flock -n /run/lock/electrocom-emails.lock /usr/bin/timeout 55s /usr/bin/docker compose -f deploy/staging/compose.yaml exec -T --user www-data app php tools/run_worker.php emails >> /var/log/electrocom-workers.log 2>&1
* * * * * root cd /opt/electrocom && /usr/bin/flock -n /run/lock/electrocom-webhooks.lock /usr/bin/timeout 55s /usr/bin/docker compose -f deploy/staging/compose.yaml exec -T --user www-data app php tools/run_worker.php webhooks >> /var/log/electrocom-workers.log 2>&1
*/5 * * * * root cd /opt/electrocom && /usr/bin/flock -n /run/lock/electrocom-payments.lock /usr/bin/timeout 240s /usr/bin/docker compose -f deploy/staging/compose.yaml exec -T --user www-data app php tools/run_worker.php payments >> /var/log/electrocom-workers.log 2>&1
11 * * * * root cd /opt/electrocom && /usr/bin/flock -n /run/lock/electrocom-maintenance.lock /usr/bin/timeout 240s /usr/bin/docker compose -f deploy/staging/compose.yaml exec -T --user www-data app php tools/run_worker.php maintenance >> /var/log/electrocom-workers.log 2>&1
17 2 * * * root cd /opt/electrocom && /usr/bin/flock -n /run/lock/electrocom-backup.lock /usr/bin/timeout 1800s /usr/bin/docker compose -f deploy/staging/compose.yaml exec -T --user www-data app php tools/run_worker.php backup >> /var/log/electrocom-workers.log 2>&1
*/5 * * * * root cd /opt/electrocom && /usr/bin/flock -n /run/lock/electrocom-health.lock /usr/bin/timeout 55s /usr/bin/docker compose -f deploy/staging/compose.yaml exec -T --user www-data app php tools/operational_health.php --notify >> /var/log/electrocom-workers.log 2>&1
CRON
chmod 0644 /etc/cron.d/electrocom-workers
# Retire the earlier picking-only entry; the replacement above retains its lock.
rm -f /etc/cron.d/electrocom-picking
cat > /etc/logrotate.d/electrocom-workers <<'ROTATE'
/var/log/electrocom-workers.log {
 daily
 rotate 7
 compress
 missingok
 notifempty
 su root adm
 create 0640 root adm
}
ROTATE
chmod 0644 /etc/logrotate.d/electrocom-workers
systemctl enable --now cron
echo 'Worker schedules installed.'
