<?php
/** Lock the complete read-modify-write cycle, including one-time consumption. */
function updateSocialCodes(callable $change): mixed
{
    $path = dirname(__DIR__) . "/api/data/social_auth_codes.json";
    if (!is_dir(dirname($path))) {
        mkdir(dirname($path), 0700, true);
    }
    $fp = fopen($path, "c+");
    if (!$fp || !flock($fp, LOCK_EX)) {
        throw new RuntimeException("Social exchange unavailable");
    }
    try {
        $codes = json_decode(stream_get_contents($fp), true) ?: [];
        $codes = array_filter(
            $codes,
            fn($c) => ($c["expires_at"] ?? 0) > time(),
        );
        $result = $change($codes);
        $json = json_encode($codes, JSON_THROW_ON_ERROR);
        rewind($fp);
        if (
            !ftruncate($fp, 0) ||
            fwrite($fp, $json) !== strlen($json) ||
            !fflush($fp)
        ) {
            throw new RuntimeException("Social exchange unavailable");
        }
        return $result;
    } finally {
        flock($fp, LOCK_UN);
        fclose($fp);
    }
}
