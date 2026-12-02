import React, { useState } from "react";
import Papa from "papaparse";
import { adminToolRequest } from "../../services/api";
import { ToolDialog, ToolError, Field } from "./ToolUI";
import { productDraft, productPayload } from "./ProductEditor";
export default function CatalogImport({ products, onClose, onSaved }) {
  const [rows, setRows] = useState([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [done, setDone] = useState(false);
  const read = (file) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setError("Choose a CSV smaller than 2 MB.");
      return;
    }
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (result) => {
        if (result.errors.length) {
          setError(
            "The CSV has invalid rows. Check quoting and column counts.",
          );
          return;
        }
        if (result.data.length > 500) {
          setError("Import up to 500 rows at a time.");
          return;
        }
        const seen = new Set();
        setRows(
          result.data.map((r, i) => {
            let original;
            try {
              const code = String(r.ProductCode || "").trim();
              if (code && seen.has(code.toLowerCase()))
                throw new Error("Duplicate product code in this file.");
              if (code) seen.add(code.toLowerCase());
              original = products.find(
                (p) =>
                  code &&
                  String(p.product_code || "").toLowerCase() ===
                    code.toLowerCase(),
              );
              const d = productDraft(original);
              for (const [csv, key] of Object.entries({
                Name: "name",
                Category: "category",
                Price: "price",
                Stock: "stock",
                ProductCode: "product_code",
                Description: "description",
                Colors: "colors",
                Included: "included",
                Location: "location",
                Aisle: "aisle",
                Rack: "rack",
                Bin: "bin",
                DiscountPercent: "discount_percent",
                SaleEndsAt: "sale_ends_at",
              }))
                if (r[csv] !== undefined && r[csv] !== "") d[key] = r[csv];
              if (!d.name || !d.category)
                throw new Error("Name and Category are required.");
              return {
                line: i + 2,
                name: d.name,
                original,
                payload: productPayload(d, original),
                status: "ready",
              };
            } catch (e) {
              return {
                line: i + 2,
                name: r.Name || "Unnamed product",
                status: "invalid",
                error: e.message,
              };
            }
          }),
        );
        setError("");
      },
      error: (e) => setError(e.message),
    });
  };
  const apply = async () => {
    setBusy(true);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row.status !== "ready") continue;
      try {
        await adminToolRequest("/admin_products.php", {
          ...row.payload,
          action: row.original ? "update" : "create",
          id: row.original?.id,
        });
        setRows((r) =>
          r.map((x, j) => (i === j ? { ...x, status: "saved" } : x)),
        );
      } catch (e) {
        setRows((r) =>
          r.map((x, j) =>
            i === j ? { ...x, status: "failed", error: e.message } : x,
          ),
        );
      }
    }
    setDone(true);
    setBusy(false);
  };
  return (
    <ToolDialog
      title="Import product CSV"
      subtitle="Review changes before applying them. Match existing products by ProductCode."
      wide
      busy={busy}
      onClose={() => {
        if (!busy) {
          if (done) onSaved();
          else onClose();
        }
      }}
      footer={
        <>
          <span>
            {rows.filter((r) => r.status === "ready").length} ready ·{" "}
            {rows.filter((r) => r.status === "saved").length} saved ·{" "}
            {
              rows.filter((r) => ["invalid", "failed"].includes(r.status))
                .length
            }{" "}
            need attention
          </span>
          <button
            className="btn btn-primary"
            disabled={
              busy || (!done && !rows.some((r) => r.status === "ready"))
            }
            onClick={done ? onSaved : apply}
          >
            {busy ? "Importing…" : done ? "Finish" : "Apply reviewed rows"}
          </button>
        </>
      }
    >
      <ToolError message={error} />
      {!rows.length ? (
        <Field
          label="Choose CSV"
          hint="Columns: Name, Category, Price, Stock (physical), ProductCode. Other export columns are optional."
        >
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => read(e.target.files[0])}
          />
        </Field>
      ) : (
        <>
          <p className="tool-note">
            Only valid rows are applied. Existing values remain when optional
            cells are blank. A conflict fails that row without overwriting newer
            changes.
          </p>
          {rows.map((r) => (
            <div className="tool-import-row" key={r.line}>
              <span>
                Row {r.line} · {r.name}
              </span>
              <span>
                {r.status === "ready"
                  ? r.original
                    ? "Update"
                    : "Create"
                  : r.status}
              </span>
              <small>{r.error || ""}</small>
            </div>
          ))}
        </>
      )}
    </ToolDialog>
  );
}
