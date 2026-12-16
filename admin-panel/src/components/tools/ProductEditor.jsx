import React, { useState } from "react";
import { variantColor } from "../../utils/productColors";
const otherAttributes = v => Object.fromEntries(Object.entries(typeof v.attributes === "string" ? JSON.parse(v.attributes) : v.attributes || {}).filter(([key])=>!["color","colour"].includes(key.trim().toLowerCase())));
import { adminToolRequest, formatImageUrl } from "../../services/api";
import { compressImageAuto } from "../../utils/imageCompression";
import {
  stockDetails,
  numberValue,
  splitList,
  specsFromText,
} from "../../utils/adminTools";
import { ToolDialog, Field, ToolError } from "./ToolUI";
export const productDraft = (p) => ({
  ...p,
  name: p?.name || "",
  category: p?.category || "",
  price: p?.price ?? "",
  shipping_fee: ((Number(p?.shipping_fee_cents)||0)/100).toFixed(2),
  stock: stockDetails(p || {}).physical,
  status: p?.status === "archived" ? "inactive" : p?.status || "active",
  image: p?.image_url || "",
  description: p?.description || "",
  colors: (p?.colors || []).join(", "),
  included: (p?.included || []).join(", "),
  specs: Object.entries(p?.specs || {})
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n"),
  gallery: p?.gallery || [],
  variants: (p?.variants || []).map((v) => ({
    ...v,
    unit_price: Math.round((Number(p?.price || 0) + Number(v.price_modifier || 0)) * 100) / 100,
    color: variantColor(v) || "",
    color_key: Object.keys(typeof v.attributes === "string" ? JSON.parse(v.attributes) : v.attributes || {}).find(key=>["color","colour"].includes(key.trim().toLowerCase())) || "color",
    attributes: otherAttributes(v),
  })),
  discount_percent: p?.discount_percent || 0,
  sale_ends_at: (p?.sale_ends_at || "").replace(" ", "T").slice(0, 16),
});
export function productPayload(d, original) {
  return {
    ...d,
    variants: d.variants.map((v) => {
      const attributes =
        typeof v.attributes === "string"
          ? JSON.parse(v.attributes)
          : v.attributes;
      if (
        !attributes ||
        Array.isArray(attributes) ||
        typeof attributes !== "object"
      )
        throw new Error("Variant attributes must be a JSON object.");
      const cleanAttributes = otherAttributes({attributes});
      if(v.color?.trim())cleanAttributes[v.color_key || "color"]=v.color.trim();
      return {
        ...v,
        attributes: cleanAttributes,
        stock_quantity: numberValue(v.stock_quantity, "Variant stock", {
          whole: true,
        }),
        price_modifier: Math.round((numberValue(v.unit_price, "Variant price") - Number(d.price)) * 100) / 100,
      };
    }),
    price: numberValue(d.price, "Price"),
    shipping_fee: String(d.shipping_fee),
    stock: numberValue(d.stock, "Physical stock", { whole: true }),
    rating: numberValue(d.rating ?? 0, "Rating", { max: 5 }),
    discount_percent: numberValue(d.discount_percent, "Discount", {
      whole: true,
      max: 100,
    }),
    colors: JSON.stringify(d.variants.some(v=>v.color?.trim()) ? [...new Set(d.variants.map(v=>v.color?.trim()).filter(Boolean))] : splitList(d.colors)),
    included: JSON.stringify(splitList(d.included)),
    specs: JSON.stringify(specsFromText(d.specs)),
    expected_version: original?.version,
    expected_physical_stock: stockDetails(original || {}).physical,
  };
}
export default function ProductEditor({
  product,
  categories,
  canStock,
  onClose,
  onSaved,
}) {
  const [draft, setDraft] = useState(() => productDraft(product)),
    [tab, setTab] = useState("Details"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [discard, setDiscard] = useState(false);
  const set = (k, v) => setDraft((d) => ({ ...d, [k]: v }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(productDraft(product));
  const close = () => {
    if (busy) return;
    if (dirty && !discard) setDiscard(true);
    else onClose();
  };
  const save = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const payload = productPayload(draft, product);
      await adminToolRequest("/admin_products.php", {
        ...payload,
        action: product ? "update" : "create",
        id: product?.id,
      });
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const upload = async (file, key, index) => {
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > 10 * 1024 * 1024)
        throw new Error("Choose a file smaller than 10 MB.");
      const data =
        key === "directions"
          ? await new Promise((resolve, reject) => {
              const r = new FileReader();
              r.onload = () => resolve(r.result);
              r.onerror = reject;
              r.readAsDataURL(file);
            })
          : await compressImageAuto(file);
      if (key === "gallery") {
        const next = [...draft.gallery];
        next[index] = data;
        set(key, next);
      } else set(key, data);
    } catch (e) {
      setError(e.message || "Unable to read file.");
    } finally {
      setBusy(false);
    }
  };
  const field = (label, key, type = "text", extra = {}) => (
    <Field label={label}>
      <input
        type={type}
        value={draft[key] ?? ""}
        onChange={(e) => set(key, e.target.value)}
        {...extra}
      />
    </Field>
  );
  return (
    <ToolDialog
      title={product ? "Edit product" : "Add product"}
      subtitle={
        product
          ? `Product #${product.id} · Changes are checked against the latest stock and version.`
          : "Create a product, then publish it when it is ready."
      }
      wide
      busy={busy}
      onClose={close}
      footer={
        <>
          <span>
            {discard
              ? "Discard your unsaved changes?"
              : error
                ? "Review the message above before saving."
                : "Changes apply only when you save."}
          </span>
          <div>
            {discard ? (
              <>
                <button className="btn" onClick={() => setDiscard(false)}>
                  Keep editing
                </button>
                <button className="btn" onClick={onClose}>
                  Discard changes
                </button>
              </>
            ) : (
              <>
                <button className="btn" disabled={busy} onClick={close}>
                  Cancel
                </button>
                <button
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={save}
                >
                  {busy ? "Saving…" : "Save product"}
                </button>
              </>
            )}
          </div>
        </>
      }
    >
      <ToolError message={error} />
      <form onSubmit={save}>
        <div className="tool-editor-tabs" role="tablist">
          {[
            "Details",
            "Media",
            "Inventory",
            "Promotion",
            "Specifications",
            "Variants",
          ].map((t) => (
            <button
              type="button"
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </div>
        {tab === "Details" && (
          <div className="tool-form-grid">
            {field("Product name", "name", "text", {
              required: true,
              maxLength: 255,
            })}
            <Field label="Category">
              <select
                value={draft.category}
                onChange={(e) => set("category", e.target.value)}
                required
              >
                <option value="">Select category</option>
                {[
                  ...new Set(
                    [...categories.map((c) => c.name), draft.category].filter(
                      Boolean,
                    ),
                  ),
                ].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            {field("Price (GHS)", "price", "number", {
              min: 0,
              step: ".01",
              required: true,
            })}
            {field("Product code / SKU", "product_code")}
            <div>
              {field("Item shipping fee per unit (GHS)", "shipping_fee", "number", {min:0,max:9999999.99,step:".01",required:true})}
              <p className="tool-note">Added for each unit on delivery and pickup orders. Enter 0 for free item shipping; the zone or pickup-location fee still applies. All variants use this fee.</p>
            </div>
            <Field label="Visibility">
              <select
                value={draft.status}
                onChange={(e) => set("status", e.target.value)}
              >
                <option value="active">Published</option>
                <option value="inactive">Hidden from shop</option>
                <option value="out_of_stock">Sales paused</option>
              </select>
            </Field>
            {field("Rating (0–5)", "rating", "number", {
              min: 0,
              max: 5,
              step: ".1",
            })}
            <Field label="Description">
              <textarea
                rows={5}
                value={draft.description}
                onChange={(e) => set("description", e.target.value)}
              />
            </Field>
          </div>
        )}
        {tab === "Media" && (
          <div className="tool-form-grid">
            <div>
              <Field label="Primary image URL">
                <input
                  value={draft.image}
                  onChange={(e) => set("image", e.target.value)}
                />
              </Field>
              <div className="tool-upload-preview">
                {draft.image ? (
                  <img
                    src={formatImageUrl(draft.image)}
                    alt="Product preview"
                  />
                ) : (
                  "No image"
                )}
              </div>
              <Field label="Upload primary image">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => upload(e.target.files[0], "image")}
                />
              </Field>
            </div>
            <div>
              <Field label="Instructions PDF">
                <input
                  value={draft.directions || ""}
                  onChange={(e) => set("directions", e.target.value)}
                />
              </Field>
              <Field label="Upload instructions">
                <input
                  type="file"
                  accept="application/pdf"
                  onChange={(e) => upload(e.target.files[0], "directions")}
                />
              </Field>
              {field("Datasheet URL", "datasheet_url")}
            </div>
            {Array.from(
              { length: Math.max(4, draft.gallery.length) },
              (_, i) => (
                <div key={i}>
                  <Field label={`Gallery image ${i + 1}`}>
                    <input
                      value={draft.gallery[i] || ""}
                      onChange={(e) => {
                        const a = [...draft.gallery];
                        a[i] = e.target.value;
                        set("gallery", a);
                      }}
                    />
                  </Field>
                  <input
                    aria-label={`Upload gallery image ${i + 1}`}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => upload(e.target.files[0], "gallery", i)}
                  />
                </div>
              ),
            )}
          </div>
        )}
        {tab === "Inventory" && (
          <>
            <div className="tool-stat-strip">
              <div>
                <small>Reserved</small>
                <strong>{stockDetails(product || {}).reserved}</strong>
              </div>
              <div>
                <small>Available now</small>
                <strong>{stockDetails(product || {}).available}</strong>
              </div>
            </div>
            <p className="tool-note">
              Physical stock is the counted quantity on the shelf, including
              reserved units. The server prevents a reduction below active
              reservations.
            </p>
            <div className="tool-form-grid">
              {field("Physical stock", "stock", "number", {
                min: 0,
                step: 1,
                disabled: !canStock,
              })}
              {field("Location", "location", "text", { disabled: !canStock })}
              {["aisle", "rack", "bin"].map((k) => (
                <React.Fragment key={k}>
                  {field(k[0].toUpperCase() + k.slice(1), k, "text", {
                    disabled: !canStock,
                    maxLength: 16,
                  })}
                </React.Fragment>
              ))}
            </div>
          </>
        )}
        {tab === "Promotion" && (
          <div className="tool-form-grid">
            {field("Discount (%)", "discount_percent", "number", {
              min: 0,
              max: 100,
              step: 1,
            })}
            {field(
              "Sale ends at (UTC, optional)",
              "sale_ends_at",
              "datetime-local",
            )}
            <p className="tool-note">
              A discount is active until its end time. Leave the end time empty
              for an ongoing promotion.
            </p>
          </div>
        )}
        {tab === "Specifications" && (
          <div className="tool-form-grid">
            {field("Fixed product color", "colors")}
            {field("Included items (comma separated)", "included")}
            <Field label="Specifications" hint="One per line: Name: value">
              <textarea
                rows={9}
                value={draft.specs}
                onChange={(e) => set("specs", e.target.value)}
              />
            </Field>
          </div>
        )}
        {tab === "Variants" && (
          <>
            <p className="tool-note">
              Set each variant’s full selling price, stock and image. For products offered in different colors, enter a color on every variant (for example, Blue with capacity 128 GB). Use the fixed product color only when all options have the same color. Active product discounts apply to each variant price.
            </p>
            {draft.variants.map((v, i) => (
              <div className="tool-section" key={v.id || `new-${i}`}>
                <div className="tool-form-grid">
                  {[
                    ["SKU", "sku"],
                    ["Color", "color"],
                    ["Variant price (GHS)", "unit_price"],
                    ["Variant stock", "stock_quantity"],
                    ["Image URL", "image_url"],
                  ].map(([label, k]) => (
                    <Field key={k} label={label}>
                      <input
                        type={
                          ["unit_price", "stock_quantity"].includes(k)
                            ? "number"
                            : "text"
                        }
                        step={k === "stock_quantity" ? 1 : ".01"}
                        disabled={!canStock && k === "stock_quantity"}
                        value={v[k] ?? ""}
                        onChange={(e) =>
                          set(
                            "variants",
                            draft.variants.map((x, j) =>
                              j === i ? { ...x, [k]: e.target.value } : x,
                            ),
                          )
                        }
                      />
                    </Field>
                  ))}
                  <Field label="Other attributes (JSON object)">
                    <textarea
                      value={
                        typeof v.attributes === "string"
                          ? v.attributes
                          : JSON.stringify(v.attributes || {})
                      }
                      onChange={(e) =>
                        set(
                          "variants",
                          draft.variants.map((x, j) =>
                            j === i ? { ...x, attributes: e.target.value } : x,
                          ),
                        )
                      }
                    />
                  </Field>
                </div>
                <button
                  type="button"
                  className="btn"
                  disabled={!canStock}
                  onClick={() =>
                    set(
                      "variants",
                      draft.variants.filter((_, j) => i !== j),
                    )
                  }
                >
                  Remove variant
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn"
              disabled={!canStock}
              onClick={() =>
                set("variants", [
                  ...draft.variants,
                  {
                    sku: "",
                    color: "",
                    attributes: {},
                    price_modifier: 0,
                    unit_price: Number(draft.price) || 0,
                    stock_quantity: 0,
                    image_url: "",
                  },
                ])
              }
            >
              Add variant
            </button>
          </>
        )}
        <button type="submit" hidden>
          Save
        </button>
      </form>
    </ToolDialog>
  );
}
