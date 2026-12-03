<?php
require_once __DIR__ . "/admin_review_pickup.php";
function staffThread(array $row): string
{
    if ($row["receiver_id"] === null) {
        return "global";
    }
    $pair = [(int) $row["sender_id"], (int) $row["receiver_id"]];
    sort($pair);
    return implode(":", $pair);
}
function staffCanRead(array $row, int $actor): bool
{
    return $row["receiver_id"] === null ||
        (int) $row["sender_id"] === $actor ||
        (int) $row["receiver_id"] === $actor;
}
function staffOperation(PDO $pdo, int $actor, array $body, string $kind): array
{
    $key = $body["operation_key"] ?? null;
    if (!is_string($key) || !preg_match('/^[a-zA-Z0-9-]{20,64}$/D', $key)) {
        throw new InvalidArgumentException(
            "A stable operation key is required.",
        );
    }
    $hash = hash("sha256", $kind . json_encode($body));
    $pdo->beginTransaction();
    $pdo->prepare("SELECT id FROM users WHERE id=? FOR UPDATE")->execute([
        $actor,
    ]);
    $stmt = $pdo->prepare(
        "SELECT * FROM staff_workflow_operations WHERE operation_key=?",
    );
    $stmt->execute([$key]);
    $old = $stmt->fetch(PDO::FETCH_ASSOC);
    if ($old) {
        if (
            (int) $old["actor_id"] !== $actor ||
            !hash_equals($old["request_hash"], $hash)
        ) {
            throw new InvalidArgumentException(
                "This operation key is already in use. Retry the original reviewed action.",
            );
        }
        $pdo->commit();
        sendResponse(
            true,
            "This operation was already recorded.",
            json_decode($old["result_json"], true),
        );
    }
    return [$key, $hash];
}
function staffFinish(
    PDO $pdo,
    int $actor,
    array $operation,
    array $result,
    string $message,
): never {
    $pdo->prepare(
        "INSERT INTO staff_workflow_operations(operation_key,actor_id,request_hash,result_json) VALUES(?,?,?,?)",
    )->execute([$operation[0], $actor, $operation[1], json_encode($result)]);
    $pdo->commit();
    sendResponse(true, $message, $result);
}
