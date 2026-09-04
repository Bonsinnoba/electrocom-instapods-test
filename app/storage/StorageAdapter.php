<?php
/**
 * app/storage/StorageAdapter.php
 *
 * Common interface for "where do uploaded files actually live" - lets every
 * upload endpoint (upload_image.php, admin_slider.php, admin_partners.php,
 * upload_branding.php) stay identical regardless of which driver is active.
 * Switching drivers is a single env var (STORAGE_DRIVER), not a rewrite.
 */

interface StorageAdapter
{
    /**
     * Save a local file (e.g. $_FILES[...]['tmp_name'], or an optimizer's
     * output path) into storage under a subfolder + filename.
     *
     * @param string $sourcePath Local filesystem path to the file to save.
     * @param string $subdir     Logical subfolder, e.g. 'slider', 'branding'.
     * @param string $filename   Final filename (already made unique by the caller).
     * @return string A relative path like "uploads/slider/xyz.jpg" - pass this
     *                to delete() and getUrl() later, and store it in the DB
     *                exactly as returned (matches the existing convention
     *                already used throughout the app).
     */
    public function save(string $sourcePath, string $subdir, string $filename): string;

    /**
     * Delete a previously-saved file, given the relative path save() returned.
     * Returns true on success. Should not throw for an already-missing file -
     * callers use this for "replacing an old file", where it may legitimately
     * already be gone.
     */
    public function delete(string $relativePath): bool;

    /**
     * Turn a relative path into whatever the frontend should actually use as
     * the image URL. For local disk this is the relative path itself
     * (frontend already prepends its own API origin, unchanged from
     * pre-existing behavior). For object storage this is a full absolute
     * URL, since the bucket is a different host entirely.
     */
    public function getUrl(string $relativePath): string;
}
