<?php
/** Shared quote used by estimates and order totals. Accept UI codes or names. */
function calculateRegionalShipping(string $userRegion, float $subtotal, PDO $pdo): array
{
    $region = trim($userRegion);
    $isLocal = preg_match('/^(?:GA(?:-|$)|Greater Accra(?:\s|$)|Accra$)/i', $region) === 1;
    $fee = $isLocal ? 15.0 : 35.0;
    return ['fee' => $subtotal >= 1500 ? $fee * 0.5 : $fee, 'city' => 'Accra'];
}

/** Catalog input is GHS; calculations and saved fees use integer pesewas. */
function shippingFeeCents(mixed $value): int
{
    if ((!is_string($value) && !is_int($value) && !is_float($value)) ||
        !preg_match('/^\d{1,7}(?:\.\d{1,2})?$/D', (string)$value)) {
        throw new InvalidArgumentException('Item shipping fee must be a non-negative GHS amount with at most two decimal places.');
    }
    $parts=explode('.',(string)$value);
    return (int)$parts[0]*100+(int)str_pad($parts[1]??'',2,'0');
}

function addItemShipping(int $total, int $unit, int $quantity): int
{
    if ($unit<0 || $quantity<1 || $unit>2000000000 || ($unit && $quantity>intdiv(2000000000-$total,$unit))) {
        throw new InvalidArgumentException('Item shipping total is too large. Reduce the quantities.');
    }
    return $total+$unit*$quantity;
}

function shippingTotals(float $baseFee, int $itemCents): array
{
    $base=(int)round(max(0,$baseFee)*100);
    if($base>2000000000-$itemCents)throw new InvalidArgumentException('Shipping total is too large.');
    return ['base_fee'=>$base/100,'item_fee'=>$itemCents/100,'fee'=>($base+$itemCents)/100,'is_discounted'=>false];
}

/** Public estimate; IDs and quantities are accepted, submitted item prices are ignored. */
function quoteItemShipping(PDO $pdo, mixed $items, ?float &$catalogSubtotal=null): int
{
    require_once __DIR__.'/checkout.php';
    if(!is_array($items)||count($items)>100)throw new InvalidArgumentException('Provide up to 100 shipping lines.');
    if($items===[])return 0;
    $total=0;$catalogSubtotal=0;
    $q=$pdo->prepare("SELECT shipping_fee_cents,price,discount_percent,sale_ends_at FROM products WHERE id=? AND status='active'");
    foreach(normalizeCheckoutItems($items) as $line){
        $q->execute([$line['id']]);$product=$q->fetch(PDO::FETCH_ASSOC);
        if(!$product)throw new InvalidArgumentException('A selected product is unavailable.');
        $variant=checkoutVariant($pdo,$line);$product['price']=max(0,(float)$product['price']+(float)($variant['price_modifier']??0));
        $catalogSubtotal+=round(getEffectivePrice($product),2)*$line['quantity'];
        $total=addItemShipping($total,(int)$product['shipping_fee_cents'],$line['quantity']);
    }
    return $total;
}
