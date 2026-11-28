<?php
// Invoked only by the regression runner, against its temporary application.
require $argv[1] . '/app/db.php';
require $argv[1] . '/app/order_utils.php';
if (($argv[3] ?? '') === 'hold') {
    $pdo->beginTransaction();
    $lock = $pdo->prepare('SELECT id FROM orders WHERE id = ? FOR UPDATE');
    $lock->execute([(int)$argv[2]]);
    echo "LOCKED\n";
    flush();
    usleep(500000);
}
$result = completeOrder((int)$argv[2], $pdo);
if ($pdo->inTransaction()) $pdo->commit();
echo json_encode(['completed' => $result]);
