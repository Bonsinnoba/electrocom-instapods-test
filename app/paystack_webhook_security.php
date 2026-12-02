<?php
/** Verify the raw Paystack body with the active signing secret, or its legacy secret-key header. */
function validPaystackWebhook(
    string $body,
    string $modern,
    string $legacy,
    string $apiSecret,
    string $webhookSecret,
    int $now = 0,
): bool {
    if ($webhookSecret !== "" && $modern !== "") {
        $timestamp = null;
        $signatures = [];
        foreach (explode(",", $modern) as $part) {
            $pair = explode("=", trim($part), 2);
            if (count($pair) !== 2) {
                continue;
            }
            if ($pair[0] === "t") {
                if ($timestamp !== null || !ctype_digit($pair[1])) {
                    return false;
                }
                $timestamp = (int) $pair[1];
            } elseif ($pair[0] === "v1") {
                $value = explode(":", $pair[1], 2);
                if (count($value) === 2) {
                    $signatures[] = $value[1];
                }
            }
        }
        if ($timestamp === null || abs(($now ?: time()) - $timestamp) > 300) {
            return false;
        }
        $expected = hash_hmac(
            "sha512",
            $timestamp . "." . $body,
            $webhookSecret,
        );
        foreach ($signatures as $sig) {
            if (
                preg_match('/^[a-f0-9]{128}$/D', $sig) &&
                hash_equals($expected, $sig)
            ) {
                return true;
            }
        }
        return false;
    }
    return $apiSecret !== "" &&
        preg_match('/^[a-f0-9]{128}$/D', $legacy) &&
        hash_equals(hash_hmac("sha512", $body, $apiSecret), $legacy);
}
