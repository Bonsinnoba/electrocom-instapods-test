<?php
/** Shared quote used by estimates and order totals. Accept UI codes or names. */
function calculateRegionalShipping(string $userRegion, float $subtotal, PDO $pdo): array
{
    $region = trim($userRegion);
    $isLocal = preg_match('/^(?:GA(?:-|$)|Greater Accra(?:\s|$)|Accra$)/i', $region) === 1;
    $fee = $isLocal ? 15.0 : 35.0;
    return ['fee' => $subtotal >= 1500 ? $fee * 0.5 : $fee, 'city' => 'Accra'];
}
