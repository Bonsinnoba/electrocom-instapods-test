<?php
require_once __DIR__ . "/admin_tool_rules.php";
function workflowReason(array $body): string
{
    $reason = $body["reason"] ?? null;
    if (
        !is_string($reason) ||
        strlen(trim($reason)) < 8 ||
        strlen($reason) > 1000
    ) {
        throw new InvalidArgumentException(
            "Give a reason between 8 and 1,000 characters.",
        );
    }
    return trim($reason);
}
function workflowAudit(
    PDO $pdo,
    int $actor,
    string $action,
    string $entity,
    int $id,
    array $changes,
): void {
    $pdo->prepare(
        "INSERT INTO admin_audit_logs (actor_user_id,actor_role,action,entity_type,entity_id,changes_json) VALUES (?,?,?,?,?,?)",
    )->execute([
        $actor,
        getUserRole($actor, $pdo),
        $action,
        $entity,
        (string) $id,
        json_encode($changes),
    ]);
}
function reviewVersion(array $row): string
{
    return hash(
        "sha256",
        json_encode([array_column($row["images"]??[],"id"),
            array_map(fn($k) => (string) ($row[$k] ?? ""), [
                "id",
                "rating",
                "comment",
                "created_at",
                "is_hidden",
            ]),
        ]),
    );
}
function pickupInput(array $body): array
{
    $out = [];
    foreach (
        [
            "name" => 150,
            "address" => 2000,
            "city" => 100,
            "contact_person" => 150,
            "contact_phone" => 20,
            "pickup_instructions" => 4000,
            "what_to_bring" => 2000,
            "id_requirements" => 2000,
        ]
        as $key => $max
    ) {
        $v = $body[$key] ?? "";
        if (
            !is_string($v) ||
            mb_strlen($v) > $max ||
            (in_array($key, ["name", "address"], true) && trim($v) === "")
        ) {
            throw new InvalidArgumentException("Invalid " . $key . ".");
        }
        $out[$key] = trim($v);
    }
    $fee = $body["fee"] ?? null;
    if (
        is_bool($fee) ||
        !is_numeric($fee) ||
        !is_finite((float) $fee) ||
        (float) $fee < 0 ||
        (float) $fee > 99999999 ||
        abs((float) $fee * 100 - round((float) $fee * 100)) > 0.00001
    ) {
        throw new InvalidArgumentException(
            "Fee must be a nonnegative amount with at most two decimal places.",
        );
    }
    $out["fee"] = number_format((float) $fee, 2, ".", "");
    foreach (["latitude" => 90, "longitude" => 180] as $key => $max) {
        $v = $body[$key] ?? null;
        if ($v === null || $v === "") {
            $out[$key] = null;
        } elseif (
            is_bool($v) ||
            !is_numeric($v) ||
            !is_finite((float) $v) ||
            abs((float) $v) > $max
        ) {
            throw new InvalidArgumentException("Invalid " . $key . ".");
        } else {
            $out[$key] = (float) $v;
        }
    }
    if (($out["latitude"] === null) !== ($out["longitude"] === null)) {
        throw new InvalidArgumentException(
            "Provide both map coordinates or leave both blank.",
        );
    }
    $out["pickup_deadline_days"] = adminWholeNumber(
        $body["pickup_deadline_days"] ?? null,
        "Pickup deadline",
        1,
    );
    if ($out["pickup_deadline_days"] > 90) {
        throw new InvalidArgumentException(
            "Pickup deadline must be between 1 and 90 days.",
        );
    }
    if (!is_bool($body["is_active"] ?? null)) {
        throw new InvalidArgumentException(
            "Availability must be true or false.",
        );
    }
    $out["is_active"] = $body["is_active"] ? 1 : 0;
    return $out;
}
