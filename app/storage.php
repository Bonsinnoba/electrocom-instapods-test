<?php
/**
 * app/storage.php
 *
 * Single entry point every upload endpoint uses instead of touching
 * move_uploaded_file()/filesystem paths directly. Which driver is actually
 * active is controlled entirely by the STORAGE_DRIVER env var - switching
 * from local disk to object storage later is a config change, not a code
 * change to any endpoint.
 */

require_once __DIR__ . '/storage/StorageAdapter.php';
require_once __DIR__ . '/storage/LocalDiskStorage.php';
require_once __DIR__ . '/storage/S3CompatibleStorage.php';

function getStorage(): StorageAdapter
{
    global $config;
    $driver = strtolower((string)($config['STORAGE_DRIVER'] ?? 'local'));

    if ($driver === 's3' || $driver === 'b2') {
        $endpoint = $config['STORAGE_ENDPOINT'] ?? '';
        $bucket = $config['STORAGE_BUCKET'] ?? '';
        $region = $config['STORAGE_REGION'] ?? '';
        $accessKey = $config['STORAGE_ACCESS_KEY'] ?? '';
        $secretKey = $config['STORAGE_SECRET_KEY'] ?? '';
        $publicUrlBase = $config['STORAGE_PUBLIC_URL'] ?? '';

        if ($endpoint && $bucket && $accessKey && $secretKey && $publicUrlBase) {
            return new S3CompatibleStorage($endpoint, $bucket, $region, $accessKey, $secretKey, $publicUrlBase);
        }

        // Misconfigured object storage shouldn't take the whole upload
        // feature down - log clearly and fall back to local disk rather
        // than throwing partway through a customer-facing request.
        error_log("STORAGE_DRIVER is set to '{$driver}' but one or more STORAGE_* env vars are missing - falling back to local disk storage.");
    } elseif ($driver !== 'local') {
        error_log("Unknown STORAGE_DRIVER '{$driver}' - falling back to local disk storage.");
    }

    // api/ is a sibling of app/ (this file's own directory) since the
    // host-agnostic restructuring - see app/db.php, app/security.php, etc.
    return new LocalDiskStorage(dirname(__DIR__) . '/api');
}
