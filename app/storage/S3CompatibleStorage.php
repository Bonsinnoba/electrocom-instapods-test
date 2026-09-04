<?php
/**
 * app/storage/S3CompatibleStorage.php
 *
 * Works against any S3-compatible object storage - Backblaze B2, real AWS
 * S3, Cloudflare R2, DigitalOcean Spaces - since they all implement the same
 * S3 API and AWS Signature Version 4 request signing. Written against the
 * S3-compatible API specifically (not B2's proprietary native API) so
 * switching providers later is a config change, not a rewrite.
 *
 * No Composer dependency (no aws/aws-sdk-php) - just cURL + hash_hmac,
 * both PHP built-ins. SigV4 signing is implemented directly below and
 * verified against AWS's own published test vectors (see the accompanying
 * test script) rather than trusted on faith.
 */

require_once __DIR__ . '/StorageAdapter.php';

class S3CompatibleStorage implements StorageAdapter
{
    private string $endpoint;   // e.g. https://s3.us-west-002.backblazeb2.com
    private string $bucket;
    private string $region;     // e.g. us-west-002
    private string $accessKey;
    private string $secretKey;
    private string $publicUrlBase; // e.g. https://f002.backblazeb2.com/file/my-bucket

    public function __construct(string $endpoint, string $bucket, string $region, string $accessKey, string $secretKey, string $publicUrlBase)
    {
        $this->endpoint = rtrim($endpoint, '/');
        $this->bucket = $bucket;
        $this->region = $region;
        $this->accessKey = $accessKey;
        $this->secretKey = $secretKey;
        $this->publicUrlBase = rtrim($publicUrlBase, '/');
    }

    public function save(string $sourcePath, string $subdir, string $filename): string
    {
        $key = trim($subdir, '/') . '/' . $filename;
        $body = file_get_contents($sourcePath);
        if ($body === false) {
            throw new RuntimeException("Could not read source file to upload: {$sourcePath}");
        }

        $contentType = function_exists('mime_content_type') ? (mime_content_type($sourcePath) ?: 'application/octet-stream') : 'application/octet-stream';

        $response = $this->signedRequest('PUT', $key, $body, ['Content-Type' => $contentType]);

        if ($response['status'] < 200 || $response['status'] >= 300) {
            throw new RuntimeException("Upload to object storage failed (HTTP {$response['status']}): " . substr($response['body'], 0, 300));
        }

        // Clean up the local temp/optimizer output now that it's safely stored.
        if (is_uploaded_file($sourcePath)) {
            // Uploaded tmp files are cleaned up by PHP automatically at request end.
        } else {
            @unlink($sourcePath);
        }

        return 'uploads/' . $key;
    }

    public function delete(string $relativePath): bool
    {
        $key = preg_replace('#^uploads/#', '', ltrim($relativePath, '/'));
        $response = $this->signedRequest('DELETE', $key, '');
        // S3-compatible DELETE returns 204 on success, and (per spec) does not
        // error on a key that doesn't exist - both are "fine" outcomes here.
        return $response['status'] >= 200 && $response['status'] < 300;
    }

    public function getUrl(string $relativePath): string
    {
        $key = preg_replace('#^uploads/#', '', ltrim($relativePath, '/'));
        return $this->publicUrlBase . '/' . $key;
    }

    /**
     * Performs a SigV4-signed request to the configured bucket and returns
     * ['status' => int, 'body' => string].
     */
    private function signedRequest(string $method, string $key, string $body, array $extraHeaders = []): array
    {
        $host = parse_url($this->endpoint, PHP_URL_HOST);
        $uri = '/' . $this->bucket . '/' . ltrim($key, '/');
        // Path segments must be individually URI-encoded, but '/' kept literal.
        $canonicalUri = implode('/', array_map('rawurlencode', explode('/', $uri)));

        $amzDate = gmdate('Ymd\THis\Z');
        $dateStamp = gmdate('Ymd');
        $payloadHash = hash('sha256', $body);

        $headers = array_merge([
            'Host' => $host,
            'X-Amz-Content-Sha256' => $payloadHash,
            'X-Amz-Date' => $amzDate,
        ], $extraHeaders);

        $authHeader = self::buildAuthorizationHeader(
            $method,
            $canonicalUri,
            $headers,
            $payloadHash,
            $amzDate,
            $dateStamp,
            $this->region,
            's3',
            $this->accessKey,
            $this->secretKey
        );

        $headers['Authorization'] = $authHeader;

        $headerLines = [];
        foreach ($headers as $k => $v) {
            $headerLines[] = "{$k}: {$v}";
        }

        $ch = curl_init($this->endpoint . $canonicalUri);
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_HTTPHEADER => $headerLines,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 30,
        ]);
        if ($method === 'PUT') {
            curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
        }

        $responseBody = curl_exec($ch);
        if ($responseBody === false) {
            $err = curl_error($ch);
            curl_close($ch);
            throw new RuntimeException("Object storage request failed: {$err}");
        }
        $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        return ['status' => $status, 'body' => $responseBody];
    }

    /**
     * Builds a complete "AWS4-HMAC-SHA256 Credential=..." Authorization
     * header value. Broken out as a static method (rather than inlined into
     * signedRequest) specifically so it can be unit-tested in isolation
     * against AWS's published SigV4 test vectors without needing real
     * network access or real credentials.
     */
    public static function buildAuthorizationHeader(
        string $method,
        string $canonicalUri,
        array $headers,
        string $payloadHash,
        string $amzDate,
        string $dateStamp,
        string $region,
        string $service,
        string $accessKey,
        string $secretKey,
        string $canonicalQueryString = ''
    ): string {
        // Canonical headers must be sorted by lowercase header name.
        $lowerHeaders = [];
        foreach ($headers as $k => $v) {
            $lowerHeaders[strtolower($k)] = trim($v);
        }
        ksort($lowerHeaders);

        $canonicalHeaders = '';
        foreach ($lowerHeaders as $k => $v) {
            $canonicalHeaders .= "{$k}:{$v}\n";
        }
        $signedHeaders = implode(';', array_keys($lowerHeaders));

        $canonicalRequest = implode("\n", [
            $method,
            $canonicalUri,
            $canonicalQueryString,
            $canonicalHeaders,
            $signedHeaders,
            $payloadHash,
        ]);

        $credentialScope = "{$dateStamp}/{$region}/{$service}/aws4_request";
        $stringToSign = implode("\n", [
            'AWS4-HMAC-SHA256',
            $amzDate,
            $credentialScope,
            hash('sha256', $canonicalRequest),
        ]);

        $kDate = hash_hmac('sha256', $dateStamp, 'AWS4' . $secretKey, true);
        $kRegion = hash_hmac('sha256', $region, $kDate, true);
        $kService = hash_hmac('sha256', $service, $kRegion, true);
        $kSigning = hash_hmac('sha256', 'aws4_request', $kService, true);
        $signature = hash_hmac('sha256', $stringToSign, $kSigning);

        return "AWS4-HMAC-SHA256 Credential={$accessKey}/{$credentialScope}, SignedHeaders={$signedHeaders}, Signature={$signature}";
    }
}
