<?php
function reportCell(mixed $value): string
{
    $text = mb_convert_encoding((string) ($value ?? ""), "UTF-8", "UTF-8");
    $text = preg_replace(
        "/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/",
        "[redacted JWT]",
        $text,
    );
    $text = preg_replace(
        "/((?:password|token|secret|authorization)[=:]\s*)\S+/i",
        '$1[redacted]',
        $text,
    );
    if (preg_match("/^[\s\x{FEFF}]*[=+@-]/u", $text)) {
        $text = "'" . $text;
    }
    return $text;
}
function streamReportCsv(string $file, string $filename): never
{
    if (filesize($file) > 10 * 1024 * 1024) {
        http_response_code(413);
        exit("This archive exceeds the 10 MiB browser download limit.");
    }
    $input = fopen($file, "r");
    header("Content-Type: text/csv; charset=utf-8");
    header('Content-Disposition: attachment; filename="' . $filename . '"');
    header("Cache-Control: no-store");
    $output = fopen("php://output", "w");
    fwrite($output, "\xEF\xBB\xBF");
    while (($row = fgetcsv($input, 0, ",", '"', "")) !== false) {
        fputcsv($output, array_map("reportCell", $row), ",", '"', "");
    }
    fclose($input);
    fclose($output);
    exit();
}
