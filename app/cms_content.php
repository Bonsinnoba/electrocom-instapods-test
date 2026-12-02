<?php
function cmsSafeUrl(string $url, bool $image = false): bool
{
    if (preg_match('/[\x00-\x20\\\\]/', $url) || str_starts_with($url, "//")) {
        return false;
    }
    if (str_starts_with($url, "/") || str_starts_with($url, "#")) {
        return true;
    }
    $scheme = strtolower(parse_url($url, PHP_URL_SCHEME) ?? "");
    return in_array(
        $scheme,
        $image ? ["https"] : ["https", "http", "mailto", "tel"],
        true,
    );
}
function cmsSafeHtml(string $html): string
{
    $doc = new DOMDocument("1.0", "UTF-8");
    $previous = libxml_use_internal_errors(true);
    $doc->loadHTML(
        '<?xml encoding="UTF-8"><html><body>' . $html . "</body></html>",
        LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING,
    );
    libxml_clear_errors();
    libxml_use_internal_errors($previous);
    $allowed = [
        "p",
        "br",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "strong",
        "b",
        "em",
        "i",
        "u",
        "s",
        "blockquote",
        "ol",
        "ul",
        "li",
        "a",
        "img",
        "iframe",
        "pre",
        "code",
        "div",
        "span",
        "table",
        "thead",
        "tbody",
        "tr",
        "th",
        "td",
        "hr",
    ];
    $drop = [
        "script",
        "style",
        "svg",
        "math",
        "object",
        "embed",
        "form",
        "input",
        "button",
        "textarea",
        "select",
        "template",
        "link",
        "meta",
        "base",
    ];
    $clean = function ($node) use (&$clean, $allowed, $drop) {
        foreach (iterator_to_array($node->childNodes) as $child) {
            if (
                $child instanceof DOMComment ||
                $child instanceof DOMProcessingInstruction
            ) {
                $node->removeChild($child);
                continue;
            }
            if (!($child instanceof DOMElement)) {
                continue;
            }
            $tag = strtolower($child->tagName);
            if (in_array($tag, $drop, true)) {
                $node->removeChild($child);
                continue;
            }
            $clean($child);
            if (!in_array($tag, $allowed, true)) {
                while ($child->firstChild) {
                    $node->insertBefore($child->firstChild, $child);
                }
                $node->removeChild($child);
                continue;
            }
            $attrs = [];
            foreach (iterator_to_array($child->attributes) as $attr) {
                $attrs[$attr->name] = $attr->value;
            }
            foreach (array_keys($attrs) as $name) {
                $child->removeAttribute($name);
            }
            if (isset($attrs["class"])) {
                $classes = array_filter(
                    explode(" ", $attrs["class"]),
                    fn($c) => preg_match(
                        '/^ql-(?:align-(?:center|right|justify)|indent-[1-8]|size-(?:small|large|huge))$/D',
                        $c,
                    ),
                );
                if ($classes) {
                    $child->setAttribute("class", implode(" ", $classes));
                }
            }
            if (
                $tag === "a" &&
                isset($attrs["href"]) &&
                cmsSafeUrl($attrs["href"])
            ) {
                $child->setAttribute("href", $attrs["href"]);
                $child->setAttribute("rel", "noopener noreferrer");
            }
            if ($tag === "img") {
                if (!isset($attrs["src"]) || !cmsSafeUrl($attrs["src"], true)) {
                    $node->removeChild($child);
                    continue;
                }
                $child->setAttribute("src", $attrs["src"]);
                $child->setAttribute(
                    "alt",
                    mb_substr($attrs["alt"] ?? "", 0, 300),
                );
                $child->setAttribute("loading", "lazy");
            }
            if ($tag === "iframe") {
                $url = parse_url($attrs["src"] ?? "");
                $host = strtolower($url["host"] ?? "");
                $path = $url["path"] ?? "";
                $valid =
                    ($url["scheme"] ?? "") === "https" &&
                    !isset($url["user"]) &&
                    !isset($url["port"]) &&
                    ((in_array(
                        $host,
                        ["www.youtube.com", "www.youtube-nocookie.com"],
                        true,
                    ) &&
                        str_starts_with($path, "/embed/")) ||
                        ($host === "player.vimeo.com" &&
                            str_starts_with($path, "/video/")));
                if (!$valid) {
                    $node->removeChild($child);
                    continue;
                }
                $child->setAttribute("src", $attrs["src"]);
                $child->setAttribute(
                    "sandbox",
                    "allow-scripts allow-same-origin allow-presentation",
                );
                $child->setAttribute(
                    "referrerpolicy",
                    "strict-origin-when-cross-origin",
                );
                $child->setAttribute("allowfullscreen", "");
            }
        }
    };
    $body = $doc->getElementsByTagName("body")->item(0);
    if (!$body) {
        return "";
    }
    $clean($body);
    $result = "";
    foreach ($body->childNodes as $child) {
        $result .= $doc->saveHTML($child);
    }
    return $result;
}
