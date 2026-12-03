<?php
require_once __DIR__ . "/admin_tool_rules.php";
require_once __DIR__ . "/storage.php";
function homepageText(
    mixed $value,
    string $label,
    int $max,
    bool $required = false,
): string {
    if (
        !is_string($value) ||
        mb_strlen($value) > $max ||
        preg_match('/[\x00-\x08\x0B\x0C\x0E-\x1F]/', $value) ||
        ($required && trim($value) === "")
    ) {
        throw new InvalidArgumentException("Invalid " . $label . ".");
    }
    return trim($value);
}
function homepageLink(mixed $value): string
{
    $value = homepageText($value, "destination", 255);
    if ($value === "") {
        return "";
    }
    if (
        preg_match("/[\s\\\\]/u", $value) ||
        str_contains($value, "<") ||
        str_contains($value, ">")
    ) {
        throw new InvalidArgumentException(
            "Use a storefront path or HTTPS destination.",
        );
    }
    if (str_starts_with($value, "/") && !str_starts_with($value, "//")) {
        return $value;
    }
    $parts = parse_url($value);
    if (
        !filter_var($value, FILTER_VALIDATE_URL) ||
        ($parts["scheme"] ?? "") !== "https" ||
        empty($parts["host"]) ||
        isset($parts["user"]) ||
        isset($parts["pass"])
    ) {
        throw new InvalidArgumentException(
            "Use a storefront path or HTTPS destination.",
        );
    }
    return $value;
}
function homepageAssetReference(mixed $value, bool $video): string
{
    $value = homepageText($value, "media reference", 2048, true);
    if (function_exists("normalizeLocalPath")) {
        $value = normalizeLocalPath($value);
    }
    if (preg_match("/[\s\\\\]/u", $value) || str_contains($value, "..")) {
        throw new InvalidArgumentException("Invalid media reference.");
    }
    $parts = parse_url($value);
    $path = $parts["path"] ?? "";
    $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
    $types = [
        "jpg" => "image/jpeg",
        "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
    ];
    if ($video) {
        $types += ["mp4" => "video/mp4", "webm" => "video/webm"];
    }
    if (!isset($types[$ext])) {
        throw new InvalidArgumentException("Unsupported media extension.");
    }
    $local = preg_replace("~^/?(?:api/)?(?=uploads/)~", "", $value);
    if (preg_match('~^uploads/[a-zA-Z0-9_/-]+\.[a-zA-Z]+$~D', $local)) {
        if (getStorage() instanceof LocalDiskStorage) {
            $root = realpath(dirname(__DIR__) . "/api/uploads");
            $file = realpath(dirname(__DIR__) . "/api/" . $local);
            if (
                !$root ||
                !$file ||
                !is_file($file) ||
                !str_starts_with($file, $root . DIRECTORY_SEPARATOR)
            ) {
                throw new InvalidArgumentException(
                    "This uploaded file is unavailable. Upload it again.",
                );
            }
            $isVideo = str_starts_with($types[$ext], "video/");
            if (filesize($file) > ($isVideo ? 15 : 5) * 1024 * 1024) {
                throw new InvalidArgumentException(
                    "This uploaded media exceeds the homepage size limit.",
                );
            }
            if (!$isVideo) {
                $size = @getimagesize($file);
                if (
                    !$size ||
                    $size[0] > 8000 ||
                    $size[1] > 8000 ||
                    $size[0] * $size[1] > 32000000
                ) {
                    throw new InvalidArgumentException(
                        "This uploaded image exceeds the homepage dimension limit.",
                    );
                }
            }
            if (new finfo(FILEINFO_MIME_TYPE)->file($file) !== $types[$ext]) {
                throw new InvalidArgumentException(
                    "The uploaded file does not match its extension.",
                );
            }
        }
        return $local;
    }
    if (
        !filter_var($value, FILTER_VALIDATE_URL) ||
        ($parts["scheme"] ?? "") !== "https" ||
        empty($parts["host"]) ||
        isset($parts["user"]) ||
        isset($parts["pass"]) ||
        isset($parts["fragment"])
    ) {
        throw new InvalidArgumentException(
            "Use an uploaded file or a direct HTTPS media URL.",
        );
    }
    return $value;
}
function homepageUpload(string $uri, bool $video, bool $optimize = false): array
{
    if (
        strlen($uri) > 21 * 1024 * 1024 ||
        !preg_match(
            '~^data:(image/(?:jpeg|png|webp|gif)|video/(?:mp4|webm));base64,([a-zA-Z0-9+/=\r\n]+)$~D',
            $uri,
            $match,
        )
    ) {
        throw new InvalidArgumentException("Invalid media upload.");
    }
    $mime = $match[1];
    $bytes = base64_decode($match[2], true);
    $isVideo = str_starts_with($mime, "video/");
    $limit = $isVideo ? 15 * 1024 * 1024 : 5 * 1024 * 1024;
    if (
        $bytes === false ||
        strlen($bytes) === 0 ||
        strlen($bytes) > $limit ||
        ($isVideo && !$video)
    ) {
        throw new InvalidArgumentException(
            "Images must be at most 5 MB; hero videos at most 15 MB. Partner logos must be images.",
        );
    }
    $detected = new finfo(FILEINFO_MIME_TYPE)->buffer($bytes);
    if ($detected !== $mime) {
        throw new InvalidArgumentException(
            "File contents do not match the declared media type.",
        );
    }
    if (!$isVideo) {
        $size = @getimagesizefromstring($bytes);
        if (
            !$size ||
            ($size["mime"] ?? "") !== $mime ||
            $size[0] > 8000 ||
            $size[1] > 8000 ||
            $size[0] * $size[1] > 32000000
        ) {
            throw new InvalidArgumentException(
                "Use an image up to 8,000 pixels per side and 32 megapixels.",
            );
        }
    }
    if ($optimize && !$isVideo && $mime!=='image/gif') {
        require_once __DIR__.'/image_optimizer.php';
        return optimizeRasterBytes($bytes);
    }
    return [
        "bytes" => $bytes,
        "extension" => [
            "image/jpeg" => "jpg",
            "image/png" => "png",
            "image/webp" => "webp",
            "image/gif" => "gif",
            "video/mp4" => "mp4",
            "video/webm" => "webm",
        ][$mime],
    ];
}
function homepageSaveAsset(
    string $value,
    string $kind,
    ?string &$created,
): string {
    if (!str_starts_with($value, "data:")) {
        return homepageAssetReference($value, $kind === "hero");
    }
    $upload = homepageUpload($value, $kind === "hero", true);
    $temp = tempnam(sys_get_temp_dir(), "homepage-");
    if ($temp === false) {
        throw new RuntimeException("Cannot prepare media upload.");
    }
    try {
        if (
            file_put_contents($temp, $upload["bytes"]) !==
            strlen($upload["bytes"])
        ) {
            throw new RuntimeException("Cannot write media upload.");
        }
        $created = getStorage()->save(
            $temp,
            $kind === "hero" ? "slider" : "partners",
            "media_" . bin2hex(random_bytes(16)) . "." . $upload["extension"],
        );
        return $created;
    } finally {
        if (is_file($temp)) {
            unlink($temp);
        }
    }
}
function homepageMediaInput(array $body, string $kind): array
{
    if (!is_bool($body["is_active"] ?? null)) {
        throw new InvalidArgumentException(
            "Publication state must be true or false.",
        );
    }
    $field = $kind === "hero" ? "image_url" : "logo_url";
    $asset = $body[$field] ?? null;
    if (!is_string($asset) || $asset === "") {
        throw new InvalidArgumentException("Choose media before saving.");
    }
    // Large uploads are checked before any file is stored.
    if (str_starts_with($asset, "data:")) {
        homepageUpload($asset, $kind === "hero");
    } else {
        homepageAssetReference($asset, $kind === "hero");
    }
    $data = [
        $field => $asset,
        "is_active" => $body["is_active"] ? 1 : 0,
        "media_format_version" => 1,
    ];
    if ($kind === "partners") {
        $data["name"] = homepageText(
            $body["name"] ?? null,
            "partner name",
            255,
            true,
        );
        return $data;
    }
    foreach (
        ["title" => 255, "subtitle" => 255, "button_text" => 50]
        as $key => $max
    ) {
        $data[$key] = homepageText(
            $body[$key] ?? "",
            $key,
            $max,
            $key === "title",
        );
    }
    $data["button_link"] = homepageLink($body["button_link"] ?? "");
    if (($data["button_text"] === "") !== ($data["button_link"] === "")) {
        throw new InvalidArgumentException(
            "Provide both button text and destination, or leave both blank.",
        );
    }
    $data["text_position"] = "left";
    $data["content_blocks"] = "[]";
    return $data;
}
function homepageDecodeLegacy(array $row): array
{
    if ((int) ($row["media_format_version"] ?? 0) === 0) {
        foreach (
            ["title", "subtitle", "button_text", "button_link", "name"]
            as $key
        ) {
            if (is_string($row[$key] ?? null)) {
                $row[$key] = html_entity_decode(
                    $row[$key],
                    ENT_QUOTES | ENT_HTML5,
                    "UTF-8",
                );
            }
        }
    }
    return $row;
}
function homepagePublicRows(PDO $pdo, string $kind): array
{
    $table = $kind === "hero" ? "slider_images" : "partners";
    $columns =
        $kind === "hero"
            ? "id,image_url,title,subtitle,button_text,button_link,text_position,content_blocks,display_order,media_format_version"
            : "id,name,logo_url,display_order,media_format_version";
    $rows = $pdo
        ->query(
            "SELECT $columns FROM $table WHERE is_active=1 ORDER BY display_order ASC,id ASC",
        )
        ->fetchAll(PDO::FETCH_ASSOC);
    foreach ($rows as &$row) {
        $row = homepageDecodeLegacy($row);
        unset($row["media_format_version"]);
        if ($kind !== "hero") {
            continue;
        }
        try {
            $row["button_link"] = homepageLink($row["button_link"] ?? "");
        } catch (InvalidArgumentException) {
            $row["button_link"] = "";
            $row["button_text"] = "";
        }
        $blocks = json_decode($row["content_blocks"] ?? "[]", true);
        $safe = [];
        foreach (
            is_array($blocks) ? array_slice($blocks, 0, 20) : []
            as $block
        ) {
            if (
                !is_array($block) ||
                !in_array(
                    $block["type"] ?? "",
                    ["paragraph", "heading", "subheading", "cta"],
                    true,
                )
            ) {
                continue;
            }
            $item = [
                "type" => $block["type"],
                "text" => mb_substr(
                    is_string($block["text"] ?? null) ? $block["text"] : "",
                    0,
                    2000,
                ),
            ];
            try {
                $item["link"] = homepageLink($block["link"] ?? "");
            } catch (InvalidArgumentException) {
                $item["link"] = "";
            }
            foreach (["top", "left"] as $key) {
                $item[$key] = max(
                    0,
                    min(
                        100,
                        is_numeric($block[$key] ?? null)
                            ? (float) $block[$key]
                            : 50,
                    ),
                );
            }
            $item["color"] = preg_match(
                '/^#[a-fA-F0-9]{6}$/D',
                is_string($block["color"] ?? null) ? $block["color"] : "",
            )
                ? $block["color"]
                : "#ffffff";
            $item["fontSize"] = preg_match(
                '/^(?:[1-6][0-9]|[7-9])px$/D',
                is_string($block["fontSize"] ?? null) ? $block["fontSize"] : "",
            )
                ? $block["fontSize"]
                : "16px";
            $item["textAlign"] = in_array(
                $block["textAlign"] ?? "",
                ["left", "center", "right"],
                true,
            )
                ? $block["textAlign"]
                : "left";
            $safe[] = $item;
        }
        $row["content_blocks"] = json_encode($safe);
        $row["text_position"] = in_array(
            $row["text_position"],
            ["left", "center", "right"],
            true,
        )
            ? $row["text_position"]
            : "left";
    }
    return $rows;
}
function homepageInvalidate(): void
{
    foreach (
        [
            "homepage_boot_policy_v1",
            "homepage_boot_policy_v2",
            "homepage_boot_media_v1",
            "active_hero_slides",
            "active_hero_slides_media_v1",
        ]
        as $key
    ) {
        eh_cache_delete($key, "homepage");
    }
}
