<?php
/** Fetch a successful GHS transaction; callers still enforce order ownership. */
function verifyPaystackTransaction(string $reference, array $config): array
{
    $secret = $config['PAYSTACK_SECRET'] ?? '';
    if ($secret === '') throw new RuntimeException('Payment gateway is not configured.');
    $ch = curl_init('https://api.paystack.co/transaction/verify/' . rawurlencode($reference));
    try {
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_TIMEOUT, 30);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 10);
        curl_setopt($ch, CURLOPT_HTTPHEADER, ['Authorization: Bearer ' . $secret, 'Cache-Control: no-cache']);
        $raw = curl_exec($ch);
        if ($raw === false) throw new RuntimeException('Unable to contact the payment gateway.');
        $response = json_decode($raw, true);
    } finally {
        curl_close($ch);
    }
    $payment = $response['data'] ?? [];
    if (empty($response['status']) || ($payment['status'] ?? '') !== 'success') {
        throw new InvalidArgumentException('Payment verification failed.');
    }
    if (($payment['currency'] ?? '') !== 'GHS' || !is_numeric($payment['amount'] ?? null) || $payment['amount'] <= 0) {
        throw new InvalidArgumentException('Invalid payment currency or amount.');
    }
    return $payment;
}
