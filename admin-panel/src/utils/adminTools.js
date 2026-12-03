export const stockDetails = (p) => ({
  physical: Number(p.physical_stock ?? p.stock_quantity ?? 0),
  available: Number(p.available_stock ?? p.stock_quantity ?? 0),
  reserved: Number(p.reserved_stock ?? 0),
});
export const catalogVisibility = (p) =>
  p.status === "archived"
    ? "archived"
    : p.status === "inactive"
      ? "inactive"
      : p.status === "out_of_stock"
        ? "out_of_stock"
        : "active";
export const numberValue = (
  value,
  label,
  { whole = false, max = 99999999 } = {},
) => {
  if (
    value === "" ||
    !Number.isFinite(Number(value)) ||
    Number(value) < 0 ||
    Number(value) > max ||
    (whole && !Number.isInteger(Number(value)))
  )
    throw new Error(`${label} must be a valid ${whole ? "whole " : ""}number.`);
  return Number(value);
};
export const splitList = (value) =>
  String(value || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
export const specsFromText = (value) =>
  Object.fromEntries(
    String(value || "")
      .split("\n")
      .filter((s) => s.trim())
      .map((line) => {
        const colon = line.indexOf(":");
        if (colon < 1)
          throw new Error("Use one specification per line: Name: value.");
        return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
      }),
  );
export function csvText(rows) {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map((value) => {
            let text = String(value ?? "");
            if (typeof value !== 'number' && /^[\s\uFEFF]*[=+@-]/.test(text)) text = "'" + text;
            return '"' + text.replaceAll('"', '""') + '"';
          })
          .join(","),
      )
      .join("\r\n")
  );
}
export function downloadText(name, text, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const orderStatus = (o) => String(o.status || "pending").toLowerCase();
export const nextPickerStage = (o) =>
  orderStatus(o) !== "processing"
    ? null
    : ({
        received: "picked",
        picked: "dispatched",
        shipped: null,
        dispatched: null,
      }[o.picker_stage] ?? (o.picker_stage ? null : "received"));
export const pickLocation = (i) =>
  [i.aisle, i.rack, i.bin].filter(Boolean).join(" / ") ||
  i.location ||
  "Unassigned";
