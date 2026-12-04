<?php
function broadcastChannels(): array
{
    $c = $GLOBALS["config"] ?? [];
    return [
        "in_app" => true,
        "email" =>
            !empty($c["SMTP_HOST"]) &&
            !empty($c["SMTP_USER"]) &&
            !empty($c["SMTP_PASS"]),
        "sms" => !empty($c["SMS_CLIENT_ID"]) && !empty($c["SMS_CLIENT_SECRET"]),
    ];
}
function broadcastPayload(array $input, string $role): array
{
    $title = is_string($input["title"] ?? null) ? trim($input["title"]) : "";
    $message = is_string($input["message"] ?? null)
        ? trim($input["message"])
        : "";
    if (
        $title === "" ||
        mb_strlen($title) > 160 ||
        preg_match('/[\x00-\x1F]/', $title) ||
        $message === "" ||
        mb_strlen($message) > 5000 ||
        str_contains($message, "\0")
    ) {
        throw new InvalidArgumentException(
            "Use a title of 1-160 characters and a message of 1-5000 characters.",
        );
    }
    $roles = $input["role_targets"] ?? [];
    $channels = $input["channels"] ?? [];
    $target = $input["target"] ?? "all";
    $allowed =
        $role === "super"
            ? [
                "customer",
                "store_manager",
                "marketing",
                "accountant",
                "picker",
                "super",
            ]
            : ["customer"];
    if (
        !is_array($roles) ||
        !array_is_list($roles) ||
        !$roles ||
        count($roles) > 6 ||
        array_diff($roles, $allowed)
    ) {
        throw new InvalidArgumentException(
            "This audience is not permitted for your role.",
        );
    }
    if (
        !is_array($channels) ||
        !array_is_list($channels) ||
        !$channels ||
        count($channels) > 3 ||
        array_diff($channels, ["email", "sms", "in_app"])
    ) {
        throw new InvalidArgumentException(
            "Choose at least one supported channel.",
        );
    }
    if (!in_array($target, ["all", "verified", "standard"], true)) {
        throw new InvalidArgumentException(
            "Invalid customer verification filter.",
        );
    }
    $configured = broadcastChannels();
    foreach ($channels as $channel) {
        if (!$configured[$channel]) {
            throw new InvalidArgumentException(
                strtoupper($channel) .
                    " requires provider configuration before a campaign can be reviewed.",
            );
        }
    }
    $roles = array_values(array_unique($roles));
    $channels = array_values(array_unique($channels));
    sort($roles);
    sort($channels);
    return [
        "title" => $title,
        "message" => $message,
        "role_targets" => $roles,
        "channels" => $channels,
        "target" => $target,
    ];
}
function broadcastAudience(PDO $pdo, array $payload, bool $lock = false): array
{
    $marks = implode(",", array_fill(0, count($payload["role_targets"]), "?"));
    $query = "SELECT id,name,role,email,phone,email_notif,sms_tracking,push_notif,is_verified FROM users WHERE status='Active' AND role IN ($marks)";
    if ($payload["target"] === "verified") {
        $query .= " AND (role<>'customer' OR is_verified=1)";
    }
    if ($payload["target"] === "standard") {
        $query .= " AND (role<>'customer' OR COALESCE(is_verified,0)=0)";
    }
    $query .= " ORDER BY id LIMIT 1001";
    if ($lock) {
        $query .= " FOR UPDATE";
    }
    $stmt = $pdo->prepare($query);
    $stmt->execute($payload["role_targets"]);
    $users = $stmt->fetchAll(PDO::FETCH_ASSOC);
    if (count($users) > 1000) {
        throw new InvalidArgumentException(
            "This audience exceeds 1,000 accounts. Narrow the audience before reviewing.",
        );
    }
    $summary = [
        "matched_users" => count($users),
        "eligible_users" => 0,
        "email" => 0,
        "sms" => 0,
        "in_app" => 0,
        "skipped_users" => 0,
        "in_app_storefront" => 0,
        "in_app_workspace" => 0,
        "channel_exclusions" => ["in_app_opted_out" => 0, "email_opted_out" => 0, "email_invalid" => 0, "sms_opted_out" => 0, "sms_invalid" => 0],
    ];
    $targets = [];
    foreach ($users as $user) {
        $routes = [];
        foreach ($payload["channels"] as $channel) {
            if ($channel === "in_app" && (int) $user["push_notif"] !== 1) {
                $summary["channel_exclusions"]["in_app_opted_out"]++;
            }
            if ($channel === "email") {
                if ((int) $user["email_notif"] !== 1) {
                    $summary["channel_exclusions"]["email_opted_out"]++;
                } elseif (!filter_var($user["email"], FILTER_VALIDATE_EMAIL)) {
                    $summary["channel_exclusions"]["email_invalid"]++;
                }
            }
            if ($channel === "sms") {
                if ((int) $user["sms_tracking"] !== 1) {
                    $summary["channel_exclusions"]["sms_opted_out"]++;
                } elseif (!preg_match('/^\+?[0-9][0-9 ()-]{6,20}$/D', $user["phone"] ?? "")) {
                    $summary["channel_exclusions"]["sms_invalid"]++;
                }
            }
            if (
                $channel === "email" &&
                (int) $user["email_notif"] === 1 &&
                filter_var($user["email"], FILTER_VALIDATE_EMAIL)
            ) {
                $routes["email"] = $user["email"];
            }
            if (
                $channel === "sms" &&
                (int) $user["sms_tracking"] === 1 &&
                preg_match('/^\+?[0-9][0-9 ()-]{6,20}$/D', $user["phone"] ?? "")
            ) {
                $routes["sms"] = $user["phone"];
            }
            if ($channel === "in_app" && (int) $user["push_notif"] === 1) {
                $routes["in_app"] = (int) $user["id"];
                $summary[$user["role"] === "customer" ? "in_app_storefront" : "in_app_workspace"]++;
            }
        }
        if ($routes) {
            $summary["eligible_users"]++;
            foreach ($routes as $channel => $_) {
                $summary[$channel]++;
            }
            $targets[] = [
                "id" => (int) $user["id"],
                "role" => $user["role"],
                "routes" => $routes,
            ];
        } else {
            $summary["skipped_users"]++;
        }
    }
    return [
        "summary" => $summary,
        "targets" => $targets,
        "hash" => hash("sha256", json_encode([$summary, $targets])),
    ];
}

function broadcastJobEligible(PDO $pdo, array $item): bool
{
    $tags = json_decode($item["payload"] ?? "{}", true);
    if (empty($tags["broadcast"])) {
        return true;
    }
    $stmt = $pdo->prepare(
        "SELECT status,email,phone,email_notif,sms_tracking FROM users WHERE id=?",
    );
    $stmt->execute([$tags["user_id"] ?? 0]);
    $user = $stmt->fetch(PDO::FETCH_ASSOC);
    $field = $item["type"] === "email" ? "email" : "phone";
    $preference = $item["type"] === "email" ? "email_notif" : "sms_tracking";
    return $user &&
        $user["status"] === "Active" &&
        (int) $user[$preference] === 1 &&
        $user[$field] === $item["recipient"];
}

function broadcastDeliveryState(array $summary): string
{
    return ((int) ($summary['email'] ?? 0) + (int) ($summary['sms'] ?? 0)) > 0
        ? 'external_queued' : 'in_app_available';
}
