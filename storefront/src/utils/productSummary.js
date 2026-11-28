import DOMPurify from "dompurify";

// Descriptions may come from a rich-text editor; cards show plain text only.
export function productSummary(description, specs) {
  const clean = DOMPurify.sanitize(String(description || ""), {
    ALLOWED_TAGS: [],
    ALLOWED_ATTR: [],
  });
  const decoder = document.createElement("textarea");
  decoder.innerHTML = clean;
  const text = decoder.value.replace(/\s+/g, " ").trim();
  if (text) return text;
  if (!specs || typeof specs !== "object" || Array.isArray(specs)) return "";
  return Object.entries(specs)
    .filter(
      ([, value]) => typeof value === "string" || typeof value === "number",
    )
    .slice(0, 2)
    .map(([key, value]) => `${key.replaceAll("_", " ")}: ${value}`)
    .join(" · ");
}
