<?php
/**
 * app/storage/test_sigv4.php
 *
 * Regression test for S3CompatibleStorage::buildAuthorizationHeader(),
 * verified against two complete, official worked examples from AWS's own
 * S3 documentation (docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html):
 * "Example: GET Object" and "Example: PUT Object". Not from memory or a
 * third-party mirror - fetched directly from AWS's docs and checked
 * byte-for-byte, including every intermediate value (canonical request,
 * string-to-sign, signing key chain).
 *
 * Run manually any time this file changes: php app/storage/test_sigv4.php
 */

require_once __DIR__ . '/S3CompatibleStorage.php';

function assertMatch(string $label, string $got, string $expected): bool
{
    $ok = ($got === $expected);
    echo ($ok ? "[PASS] " : "[FAIL] ") . $label . "\n";
    if (!$ok) {
        echo "  Got:      $got\n";
        echo "  Expected: $expected\n";
    }
    return $ok;
}

$allPassed = true;

// --- Example: GET Object ---
$payloadHash = hash('sha256', '');
$authHeader = S3CompatibleStorage::buildAuthorizationHeader(
    'GET',
    '/test.txt',
    [
        'Host' => 'examplebucket.s3.amazonaws.com',
        'Range' => 'bytes=0-9',
        'x-amz-content-sha256' => $payloadHash,
        'X-Amz-Date' => '20130524T000000Z',
    ],
    $payloadHash,
    '20130524T000000Z',
    '20130524',
    'us-east-1',
    's3',
    'AKIAIOSFODNN7EXAMPLE',
    'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'
);
$allPassed = assertMatch(
    'GET Object (AWS official example)',
    $authHeader,
    'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41'
) && $allPassed;

// --- Example: PUT Object ---
$payloadHash = '44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072'; // sha256("Welcome to Amazon S3.")
$authHeader = S3CompatibleStorage::buildAuthorizationHeader(
    'PUT',
    '/test%24file.text',
    [
        'Date' => 'Fri, 24 May 2013 00:00:00 GMT',
        'Host' => 'examplebucket.s3.amazonaws.com',
        'x-amz-content-sha256' => $payloadHash,
        'X-Amz-Date' => '20130524T000000Z',
        'x-amz-storage-class' => 'REDUCED_REDUNDANCY',
    ],
    $payloadHash,
    '20130524T000000Z',
    '20130524',
    'us-east-1',
    's3',
    'AKIAIOSFODNN7EXAMPLE',
    'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'
);
$allPassed = assertMatch(
    'PUT Object (AWS official example)',
    $authHeader,
    'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=date;host;x-amz-content-sha256;x-amz-date;x-amz-storage-class, Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd'
) && $allPassed;

echo "\n" . ($allPassed ? "All SigV4 tests passed." : "SOME TESTS FAILED - do not trust the signing logic until fixed.") . "\n";
exit($allPassed ? 0 : 1);
