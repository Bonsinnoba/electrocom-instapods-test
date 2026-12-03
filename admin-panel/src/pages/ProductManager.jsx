import React, { useState, useEffect, useCallback } from "react";
import { Plus, RefreshCw, Download, Upload, Package } from "lucide-react";
import { adminToolRequest, formatImageUrl } from "../services/api";
import { useAuth } from "../context/AuthContext";
import { useNotifications } from "../context/NotificationContext";
import { needsColorVariants } from "../utils/productColors";
import { formatPrice } from "../utils/formatPrice";
import {
  stockDetails,
  catalogVisibility,
  csvText,
  downloadText,
} from "../utils/adminTools";
import {
  ToolHeading,
  ToolError,
  ToolEmpty,
  ToolLoading,
  ToolSearch,
  Pagination,
  Badge,
  ToolDialog,
  Field,
} from "../components/tools/ToolUI";
import ProductEditor from "../components/tools/ProductEditor";
import CatalogImport from "../components/tools/CatalogImport";
const labels = {
  active: "Published",
  inactive: "Hidden",
  out_of_stock: "Sales paused",
  archived: "Archived",
};
export default function ProductManager() {
  const { user } = useAuth(),
    { addToast } = useNotifications();
  const canStock = ["super", "store_manager"].includes(user?.role);
  const [products, setProducts] = useState([]),
    [categories, setCategories] = useState([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [visibility, setVisibility] = useState(""),
    [stock, setStock] = useState(""),
    [page, setPage] = useState(1),
    [editor, setEditor] = useState(null),
    [importing, setImporting] = useState(false),
    [selected, setSelected] = useState([]),
    [bulk, setBulk] = useState(null),
    [busy, setBusy] = useState(false),
    [actionError, setActionError] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, c] = await Promise.all([
        adminToolRequest("/admin_catalog.php"),
        adminToolRequest("/admin_categories.php"),
      ]);
      setProducts(p.data);
      setCategories(c.data);
      setSelected([]);
      setError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const filtered = products.filter(
    (p) =>
      (!query ||
        [p.name, p.product_code, p.category]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase())) &&
      (!category || p.category === category) &&
      (!visibility
        ? catalogVisibility(p) !== "archived"
        : catalogVisibility(p) === visibility) &&
      (!stock ||
        (stock === "empty"
          ? stockDetails(p).available === 0
          : stockDetails(p).available > 0 && stockDetails(p).available <= 5)),
  );
  const current = filtered.slice((page - 1) * 25, page * 25),
    change = (setter) => (v) => {
      setter(v);
      setPage(1);
    };
  const saved = () => {
    setEditor(null);
    setImporting(false);
    addToast("Catalog saved.", "success");
    load();
  };
  const apply = async () => {
    setBusy(true);
    setActionError("");
    try {
      const versions = Object.fromEntries(
        products
          .filter((p) => bulk.ids.includes(p.id))
          .map((p) => [p.id, p.version]),
      );
      await adminToolRequest("/admin_products.php", {
        action:
          bulk.kind === "archive"
            ? "bulk_archive"
            : bulk.kind === "category"
              ? "bulk_category_update"
              : "bulk_status_update",
        product_ids: bulk.ids,
        expected_versions: versions,
        [bulk.kind === "category" ? "category" : "status"]: bulk.value,
      });
      setBulk(null);
      await load();
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const exportRows = () =>
    downloadText(
      "electrocom-products.csv",
      csvText([
        [
          "Name",
          "Category",
          "Price",
          "Stock",
          "ProductCode",
          "Location",
          "Aisle",
          "Rack",
          "Bin",
          "Description",
          "Colors",
          "Included",
          "DiscountPercent",
          "SaleEndsAt",
        ],
        ...filtered.map((p) => [
          p.name,
          p.category,
          p.price,
          stockDetails(p).physical,
          p.product_code,
          p.location,
          p.aisle,
          p.rack,
          p.bin,
          p.description,
          (p.colors || []).join(", "),
          (p.included || []).join(", "),
          p.discount_percent,
          p.sale_ends_at,
        ]),
      ]),
    );
  return (
    <div className="tool-workspace">
      <ToolHeading
        title="Product catalog"
        description="Publish products, review availability, and manage promotions."
        actions={
          <>
            <button className="btn" onClick={load} disabled={loading}>
              <RefreshCw size={14} /> Refresh
            </button>
            <button className="btn" onClick={exportRows}>
              <Download size={14} /> Export
            </button>
            {canStock && (
              <button className="btn" onClick={() => setImporting(true)}>
                <Upload size={14} /> Import CSV
              </button>
            )}
            <button
              className="btn btn-primary"
              onClick={() => setEditor({ product: null })}
            >
              <Plus size={15} /> Add Product
            </button>
          </>
        }
      />
      <ToolError message={error} retry={load} />
      <div className="tool-toolbar">
        <ToolSearch
          value={query}
          onChange={change(setQuery)}
          placeholder="Search name, code, or category"
        />
        <Field label="Category">
          <select
            value={category}
            onChange={(e) => change(setCategory)(e.target.value)}
          >
            <option value="">All categories</option>
            {[...new Set(products.map((p) => p.category))].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field label="Visibility">
          <select
            value={visibility}
            onChange={(e) => change(setVisibility)(e.target.value)}
          >
            <option value="">Current products</option>
            {Object.entries(labels).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Stock">
          <select
            value={stock}
            onChange={(e) => change(setStock)(e.target.value)}
          >
            <option value="">Any stock</option>
            <option value="empty">No available stock</option>
            <option value="low">Low stock (1–5)</option>
          </select>
        </Field>
      </div>
      {selected.length > 0 && (
        <div className="tool-bulkbar">
          <span>{selected.length} selected</span>
          <div>
            <button
              className="btn"
              onClick={() => {
                setActionError("");
                setBulk({ kind: "status", ids: selected, value: "inactive" });
              }}
            >
              Change visibility
            </button>
            <button
              className="btn"
              onClick={() => {
                setActionError("");
                setBulk({ kind: "category", ids: selected, value: "" });
              }}
            >
              Change category
            </button>
            {canStock && (
              <button
                className="btn"
                onClick={() => {
                  setActionError("");
                  setBulk({ kind: "archive", ids: selected });
                }}
              >
                Archive
              </button>
            )}
            <button className="btn" onClick={() => setSelected([])}>
              Clear selection
            </button>
          </div>
        </div>
      )}
      <div className="tool-panel">
        {loading && !products.length ? (
          <ToolLoading />
        ) : !filtered.length ? (
          <ToolEmpty title="No matching products">
            Adjust filters or add a product to start your catalog.
          </ToolEmpty>
        ) : (
          <>
            <div className="tool-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Select this page"
                        checked={
                          current.length > 0 &&
                          current.every((p) => selected.includes(p.id))
                        }
                        onChange={(e) =>
                          setSelected(
                            e.target.checked
                              ? [
                                  ...new Set([
                                    ...selected,
                                    ...current.map((p) => p.id),
                                  ]),
                                ]
                              : selected.filter(
                                  (id) => !current.some((p) => p.id === id),
                                ),
                          )
                        }
                      />
                    </th>
                    <th>Product</th>
                    <th>Price</th>
                    <th>Stock</th>
                    <th>Visibility</th>
                    <th>Location</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {current.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${p.name}`}
                          checked={selected.includes(p.id)}
                          onChange={(e) =>
                            setSelected(
                              e.target.checked
                                ? [...selected, p.id]
                                : selected.filter((id) => id !== p.id),
                            )
                          }
                        />
                      </td>
                      <td>
                        <div className="tool-product-cell">
                          {p.image_url ? (
                            <img
                              src={formatImageUrl(p.image_url)}
                              alt=""
                              loading="lazy"
                            />
                          ) : (
                            <span className="tool-product-placeholder">
                              <Package size={18} />
                            </span>
                          )}
                          <div>
                            <button
                              className="tool-row-link"
                              onClick={() => setEditor({ product: p })}
                            >
                              {p.name}
                            </button>
                            <small>
                              {p.product_code || `#${p.id}`} · {p.category}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td>
                        {formatPrice(p.price)}
                        {Number(p.discount_percent) > 0 && (
                          <small>
                            {p.discount_percent}% discount configured
                          </small>
                        )}
                      </td>
                      <td>
                        {stockDetails(p).available} available
                        <small>
                          {stockDetails(p).physical} physical ·{" "}
                          {stockDetails(p).reserved} reserved
                        </small>
                      </td>
                      <td>
                        <Badge
                          tone={p.status === "active" ? "success" : "neutral"}
                        >
                          {labels[catalogVisibility(p)]}
                        </Badge>
                        {needsColorVariants(p) && <Badge tone="warning">Configure color variants</Badge>}
                      </td>
                      <td>
                        {[p.aisle, p.rack, p.bin].filter(Boolean).join(" / ") ||
                          p.location ||
                          "—"}
                      </td>
                      <td>
                        <button
                          className="btn"
                          onClick={() => setEditor({ product: p })}
                        >
                          {p.status === "archived" ? "Restore / edit" : "Edit"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={page}
              total={filtered.length}
              pageSize={25}
              onChange={setPage}
            />
          </>
        )}
      </div>
      {editor && (
        <ProductEditor
          product={editor.product}
          categories={categories}
          canStock={canStock}
          onClose={() => setEditor(null)}
          onSaved={saved}
        />
      )}
      {importing && (
        <CatalogImport
          products={products}
          onClose={() => setImporting(false)}
          onSaved={saved}
        />
      )}
      {bulk && (
        <ToolDialog
          title={
            bulk.kind === "archive"
              ? "Archive products"
              : "Update selected products"
          }
          subtitle={`${bulk.ids.length} products will be affected.`}
          busy={busy}
          onClose={() => !busy && setBulk(null)}
          footer={
            <>
              <span>Review before applying.</span>
              <button
                className="btn btn-primary"
                disabled={busy || (!bulk.value && bulk.kind !== "archive")}
                onClick={apply}
              >
                {busy ? "Applying…" : "Apply changes"}
              </button>
            </>
          }
        >
          <ToolError message={actionError} />
          {bulk.kind === "archive" ? (
            <p className="tool-note">
              Products will be removed from the shop. Order history and media
              remain available. Archived products can be restored from the
              visibility filter.
            </p>
          ) : (
            <Field label={bulk.kind === "category" ? "Category" : "Visibility"}>
              <select
                value={bulk.value}
                onChange={(e) => setBulk({ ...bulk, value: e.target.value })}
              >
                {bulk.kind === "category" ? (
                  <>
                    <option value="">Choose category</option>
                    {categories.map((c) => (
                      <option key={c.id}>{c.name}</option>
                    ))}
                  </>
                ) : (
                  Object.entries(labels)
                    .filter(([v]) => v !== "archived")
                    .map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))
                )}
              </select>
            </Field>
          )}
        </ToolDialog>
      )}
    </div>
  );
}
