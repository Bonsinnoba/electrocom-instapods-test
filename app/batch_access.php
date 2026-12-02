<?php
/** Private batch resources follow the same roles as their dedicated endpoints. */
function requireBatchResourceAccess(array $resources, PDO $pdo): void
{
    $policy = [
        'users' => ['super','store_manager','accountant'],
        'logs' => ['super'],
        'admin_messages' => array_merge(RBAC_ALL_ADMINS, ['pos_cashier']),
        'staff_users' => array_merge(RBAC_ALL_ADMINS, ['pos_cashier']),
        'backups' => ['super'],
    ];
    foreach (array_intersect($resources, array_keys($policy)) as $resource) {
        requireRole($policy[$resource], $pdo);
    }
}
