<?php
require_once __DIR__ . "/../app/http.php";
requireCli();
require_once __DIR__ . "/../app/db.php";
$cutoff = gmdate("Y-m-d H:i:s", time() - 7200);
$pdo->prepare(
    "UPDATE abandoned_carts SET status='abandoned',last_updated=last_updated WHERE status='active' AND last_updated<? AND CAST(cart_data AS CHAR) NOT IN ('[]','null')",
)->execute([$cutoff]);
echo "Inactive cart classification complete. No recovery messages queued; customer communications use reviewed broadcasts.\n";
