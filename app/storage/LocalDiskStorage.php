<?php
/**
 * app/storage/LocalDiskStorage.php
 *
 * Default driver - writes to api/uploads/ exactly like every upload endpoint
 * already did before this abstraction existed. Behavior is unchanged; this
 * just gives the same operation a name other drivers can be swapped in for.
 */

require_once __DIR__ . '/StorageAdapter.php';

class LocalDiskStorage implements StorageAdapter
{
    /** @var string Absolute path to the api/ directory (parent of uploads/). */
    private string $apiRoot;

    public function __construct(string $apiRoot)
    {
        $this->apiRoot = rtrim($apiRoot, '/');
    }

    public function save(string $sourcePath, string $subdir, string $filename): string
    {
        $subdir = trim($subdir, '/');
        $dir = $this->apiRoot . '/uploads/' . $subdir . '/';

        if (!is_dir($dir)) {
            if (!mkdir($dir, 0755, true) && !is_dir($dir)) {
                throw new RuntimeException("Failed to create upload directory: {$dir}");
            }
        }

        $target = $dir . $filename;

        // $sourcePath may be a real uploaded tmp file (needs move_uploaded_file)
        // or an optimizer's own output file already on disk (needs rename/copy).
        $moved = is_uploaded_file($sourcePath)
            ? move_uploaded_file($sourcePath, $target)
            : (@rename($sourcePath, $target) || @copy($sourcePath, $target));

        if (!$moved) {
            throw new RuntimeException("Failed to save uploaded file to {$target}");
        }

        return 'uploads/' . $subdir . '/' . $filename;
    }

    public function delete(string $relativePath): bool
    {
        $full = $this->apiRoot . '/' . ltrim($relativePath, '/');

        // Check existence before the realpath-based traversal guard below -
        // realpath() returns false both for "doesn't exist" and for "escapes
        // the allowed directory", and those two cases need different
        // answers: a file that's simply already gone should report success
        // for callers replacing an old file, not get treated as a rejected
        // traversal attempt.
        if (!file_exists($full)) {
            return true;
        }

        // Guard against a relative path escaping uploads/ via '..' - defense
        // in depth, matching the same realpath-containment approach used in
        // the router fix from the earlier restructuring work.
        $resolved = realpath($full);
        $uploadsRoot = realpath($this->apiRoot . '/uploads');

        if ($resolved === false || $uploadsRoot === false || strpos($resolved, $uploadsRoot . DIRECTORY_SEPARATOR) !== 0) {
            return false;
        }

        if (!is_file($resolved)) {
            return true; // a directory or similar, not a file to remove - nothing to do
        }

        return @unlink($resolved);
    }

    public function getUrl(string $relativePath): string
    {
        // Unchanged from existing behavior: relative path, frontend combines
        // it with its own configured API/site origin.
        return $relativePath;
    }
}
