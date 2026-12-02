import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { adminToolRequest } from "../services/api";
import { formatPrice } from "../utils/formatPrice";
import {
  ToolHeading,
  ToolSearch,
  ToolError,
  ToolLoading,
  ToolEmpty,
  ToolDialog,
  Field,
  Badge,
  Pagination,
} from "../components/tools/ToolUI";
const initial = {
  id: null,
  code: "",
  discount_type: "percent",
  discount_value: "",
  min_spend: "0",
  max_uses: "",
  valid_until: "",
  is_active: 0,
  product_ids: [],
  categories: [],
  scope: "all",
  reason: "",
};
export default function CouponManager() {
  const { user } = useAuth();
  const allowed = ["super", "store_manager", "marketing"].includes(user?.role);
  const [rows, setRows] = useState([]),
    [products, setProducts] = useState([]),
    [categories, setCategories] = useState([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [search, setSearch] = useState(""),
    [status, setStatus] = useState("all"),
    [page, setPage] = useState(1),
    [form, setForm] = useState(null),
    [busy, setBusy] = useState(false),
    [editorError, setEditorError] = useState(""),
    [targetSearch, setTargetSearch] = useState(""),
    [reviewed, setReviewed] = useState(false),
    [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    if (!allowed) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const [coupons, catalog, cats] = await Promise.all([
        adminToolRequest("/coupons.php"),
        adminToolRequest("/admin_catalog.php"),
        adminToolRequest("/admin_categories.php"),
      ]);
      setRows(coupons.data);
      setProducts(catalog.data);
      setCategories(cats.data);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [allowed]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => setPage(1), [search, status]);
  const open = (c) => {
    setForm(
      c
        ? {
            ...initial,
            ...c,
            product_ids: c.products.map((p) => Number(p.product_id)),
            categories: c.categories || [],
            scope:
              c.products.length || c.categories?.length ? "selected" : "all",
            valid_until: c.valid_until?.replace(" ", "T").slice(0, 16) || "",
            max_uses: c.max_uses ?? "",
            is_active: Number(c.is_active),
            expected_version: Number(c.admin_version),
            reason: "",
          }
        : { ...initial },
    );
    setTargetSearch("");
    setReviewed(false);
    setEditorError("");
  };
  const change = (key, value) => {
    setForm((f) => ({ ...f, [key]: value }));
    setReviewed(false);
  };
  const toggle = (key, value) =>
    change(
      key,
      form[key].includes(value)
        ? form[key].filter((x) => x !== value)
        : [...form[key], value],
    );
  const state = (c) =>
    !Number(c.is_active)
      ? "Disabled"
      : c.valid_until &&
          Date.parse(c.valid_until.replace(" ", "T") + "Z") <= Date.now()
        ? "Expired"
        : c.max_uses !== null && Number(c.current_uses) >= Number(c.max_uses)
          ? "Exhausted"
          : "Active";
  const filtered = rows.filter(
    (c) =>
      c.code.toLowerCase().includes(search.toLowerCase()) &&
      (status === "all" || state(c) === status),
  );
  const save = async () => {
    setBusy(true);
    setEditorError("");
    try {
      await adminToolRequest("/coupons.php", {
        ...form,
        valid_until: form.valid_until
          ? form.valid_until.replace("T", " ") + ":00"
          : null,
        product_ids: form.scope === "all" ? [] : form.product_ids,
        categories: form.scope === "all" ? [] : form.categories,
      });
      setForm(null);
      setNotice("Coupon saved. Existing usage and order history retained.");
      await load();
    } catch (e) {
      setEditorError(e.message);
    } finally {
      setBusy(false);
    }
  };
  if (!allowed)
    return (
      <ToolEmpty title="Access restricted">
        Coupon controls require a promotions role.
      </ToolEmpty>
    );
  return (
    <div className="tool-workspace">
      <ToolHeading
        eyebrow="Promotions"
        title="Coupon controls"
        description="Set clear eligibility, redemption limits and expiry. Checkout calculates the discount on the server."
        actions={
          <>
            <button className="btn" onClick={load} disabled={loading}>
              Refresh coupons
            </button>
            <button
              className="btn btn-primary"
              onClick={() => open(null)}
              disabled={loading || !!error}
            >
              Create coupon
            </button>
          </>
        }
      />
      <ToolError message={error} retry={load} />
      {notice && (
        <div className="tool-note" role="status">
          {notice}
        </div>
      )}
      <div className="tool-stat-strip">
        <div>
          <small>Coupons</small>
          <strong>{rows.length}</strong>
        </div>
        <div>
          <small>Currently active</small>
          <strong>{rows.filter((c) => state(c) === "Active").length}</strong>
        </div>
        <div>
          <small>Recorded redemptions</small>
          <strong>
            {rows.reduce((a, c) => a + Number(c.current_uses || 0), 0)}
          </strong>
        </div>
      </div>
      <div className="tool-toolbar">
        <ToolSearch
          label="Search coupons"
          value={search}
          onChange={setSearch}
          placeholder="Search coupon code"
        />
        <select
          aria-label="Coupon status filter"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          {["all", "Active", "Disabled", "Expired", "Exhausted"].map((s) => (
            <option key={s} value={s}>
              {s === "all" ? "All statuses" : s}
            </option>
          ))}
        </select>
      </div>
      {loading ? (
        <ToolLoading />
      ) : filtered.length ? (
        <div className="tool-panel">
          <div className="tool-table-scroll">
            <table className="tool-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Discount</th>
                  <th>Eligibility</th>
                  <th>Redemptions</th>
                  <th>Status / expiry</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice((page - 1) * 20, page * 20).map((c) => (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.code}</strong>
                      <small>Min. spend {formatPrice(c.min_spend)}</small>
                    </td>
                    <td>
                      {c.discount_type === "percent"
                        ? Number(c.discount_value) + "%"
                        : formatPrice(c.discount_value)}
                    </td>
                    <td>
                      {c.products.length || c.categories.length
                        ? `${c.products.length} products / ${c.categories.length} categories`
                        : "All products"}
                    </td>
                    <td>
                      {c.current_uses} / {c.max_uses ?? "Unlimited"}
                    </td>
                    <td>
                      <Badge
                        tone={state(c) === "Active" ? "success" : "neutral"}
                      >
                        {state(c)}
                      </Badge>
                      <small>
                        {c.valid_until ? c.valid_until + " UTC" : "No expiry"}
                      </small>
                    </td>
                    <td>
                      <button className="btn" onClick={() => open(c)}>
                        Review coupon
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
            pageSize={20}
            onChange={setPage}
          />
        </div>
      ) : (
        !error && (
          <ToolEmpty title="No matching coupons">
            Create a coupon or change the filters.
          </ToolEmpty>
        )
      )}
      <div className="tool-note">
        Disable a coupon to retire it. Existing orders and redemption counts are
        retained. A code that has been redeemed cannot be renamed.
      </div>
      {form && (
        <ToolDialog
          title={form.id ? "Review " + form.code : "Create coupon"}
          subtitle="Review the discount and eligible products before saving."
          wide
          busy={busy}
          onClose={() => {
            if (!busy) setForm(null);
          }}
          footer={
            <>
              <button
                className="btn"
                onClick={() => setForm(null)}
                disabled={busy}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={save}
                disabled={busy || !reviewed || form.reason.trim().length < 8}
              >
                {busy ? "Saving coupon..." : "Save reviewed coupon"}
              </button>
            </>
          }
        >
          <div className="tool-account-review">
            <ToolError message={editorError} />
            <div className="tool-form-grid">
              <Field
                label="Coupon code"
                hint="3-40 letters, numbers, underscores or hyphens."
              >
                <input
                  value={form.code}
                  maxLength={40}
                  disabled={busy || Number(form.current_uses) > 0}
                  onChange={(e) => change("code", e.target.value.toUpperCase())}
                />
              </Field>
              <Field label="Coupon status">
                <select
                  value={form.is_active}
                  onChange={(e) => change("is_active", Number(e.target.value))}
                  disabled={busy}
                >
                  <option value={0}>Disabled</option>
                  <option value={1}>Active</option>
                </select>
              </Field>
              <Field label="Discount type">
                <select
                  value={form.discount_type}
                  onChange={(e) => change("discount_type", e.target.value)}
                  disabled={busy}
                >
                  <option value="percent">Percentage</option>
                  <option value="fixed">Fixed amount (GHS)</option>
                </select>
              </Field>
              <Field
                label={
                  form.discount_type === "percent"
                    ? "Discount percentage"
                    : "Discount amount (GHS)"
                }
              >
                <input
                  type="number"
                  min="0.01"
                  max={form.discount_type === "percent" ? 100 : 99999999}
                  step="0.01"
                  value={form.discount_value}
                  disabled={busy}
                  onChange={(e) => change("discount_value", e.target.value)}
                />
              </Field>
              <Field
                label="Minimum cart spend (GHS)"
                hint="Measured before the coupon against the current cart subtotal."
              >
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.min_spend}
                  disabled={busy}
                  onChange={(e) => change("min_spend", e.target.value)}
                />
              </Field>
              <Field
                label="Maximum redemptions"
                hint={
                  "Leave blank for unlimited. Already redeemed: " +
                  Number(form.current_uses || 0)
                }
              >
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={form.max_uses}
                  disabled={busy}
                  onChange={(e) => change("max_uses", e.target.value)}
                />
              </Field>
              <Field
                label="Expiry (UTC)"
                hint="Leave blank for no expiry. Enter UTC time."
              >
                <input
                  type="datetime-local"
                  value={form.valid_until}
                  disabled={busy}
                  onChange={(e) => change("valid_until", e.target.value)}
                />
              </Field>
              <Field label="Eligible products">
                <select
                  value={form.scope}
                  disabled={busy}
                  onChange={(e) => change("scope", e.target.value)}
                >
                  <option value="all">All products</option>
                  <option value="selected">
                    Selected products or categories
                  </option>
                </select>
              </Field>
            </div>
            {form.scope === "selected" && (
              <>
                <div className="tool-note">
                  An item qualifies when it matches a selected product OR a
                  selected category. At least one target is required. Sale
                  prices are applied before this coupon.
                </div>
                <ToolSearch
                  value={targetSearch}
                  onChange={setTargetSearch}
                  label="Search coupon targets"
                  placeholder="Find product or category"
                />
                <div className="tool-form-grid">
                  <div className="tool-panel tool-coupon-targets">
                    <h3>Products ({form.product_ids.length} selected)</h3>
                    {products
                      .filter(
                        (p) =>
                          form.product_ids.includes(Number(p.id)) ||
                          p.name
                            .toLowerCase()
                            .includes(targetSearch.toLowerCase()),
                      )
                      .slice(0, 100)
                      .map((p) => (
                        <label key={p.id} className="tool-check">
                          <input
                            type="checkbox"
                            disabled={busy}
                            checked={form.product_ids.includes(Number(p.id))}
                            onChange={() => toggle("product_ids", Number(p.id))}
                          />
                          {p.name}
                          {p.status !== "active" ? " (" + p.status + ")" : ""}
                        </label>
                      ))}
                    {products.length > 100 && (
                      <small>
                        Search to narrow the list. Up to 100 matches shown.
                      </small>
                    )}
                  </div>
                  <div className="tool-panel tool-coupon-targets">
                    <h3>Categories ({form.categories.length} selected)</h3>
                    {[
                      ...new Set([
                        ...form.categories,
                        ...categories.map((c) => c.name),
                      ]),
                    ]
                      .filter(
                        (c) =>
                          form.categories.includes(c) ||
                          c.toLowerCase().includes(targetSearch.toLowerCase()),
                      )
                      .map((c) => (
                        <label key={c} className="tool-check">
                          <input
                            type="checkbox"
                            disabled={busy}
                            checked={form.categories.includes(c)}
                            onChange={() => toggle("categories", c)}
                          />
                          {c}
                        </label>
                      ))}
                  </div>
                </div>
              </>
            )}
            <div className="tool-note">
              {form.is_active ? "Active" : "Disabled"} coupon:{" "}
              {form.discount_type === "percent"
                ? form.discount_value + "%"
                : formatPrice(form.discount_value || 0)}{" "}
              off{" "}
              {form.scope === "all"
                ? "all products"
                : form.product_ids.length +
                  " selected products and " +
                  form.categories.length +
                  " categories"}
              . Fixed discounts are capped at the eligible item subtotal.{" "}
              {form.valid_until
                ? "Expires " + form.valid_until.replace("T", " ") + " UTC."
                : "No expiry."}
            </div>
            <Field label="Reason for coupon change">
              <textarea
                maxLength={500}
                value={form.reason}
                disabled={busy}
                onChange={(e) => change("reason", e.target.value)}
              />
            </Field>
            <label className="tool-check">
              <input
                type="checkbox"
                checked={reviewed}
                disabled={busy}
                onChange={(e) => setReviewed(e.target.checked)}
              />
              I reviewed the discount, eligibility, redemption limit and active
              status.
            </label>
          </div>
        </ToolDialog>
      )}
    </div>
  );
}
