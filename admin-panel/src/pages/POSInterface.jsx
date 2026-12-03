import React, { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { adminToolRequest, formatImageUrl } from "../services/api";
import { variantColor, needsColorVariants, productVariantOptions } from "../utils/productColors";
import { formatPrice } from "../utils/formatPrice";
import { stockDetails } from "../utils/adminTools";
import {
  ToolHeading,
  ToolError,
  ToolSearch,
  ToolLoading,
  ToolEmpty,
  ToolDialog,
  Field,
  Badge,
} from "../components/tools/ToolUI";
const money = (c) => formatPrice(c / 100);
const lineKey = l => `${l.id}-${l.variant_id || 0}`;
function posUnitCents(p, variant = null) {
  const active =
    Number(p.discount_percent) > 0 &&
    (!p.sale_ends_at ||
      Date.parse(p.sale_ends_at.replace(" ", "T") + "Z") > Date.now());
  return Math.round(
    (Number(p.price) + Number(variant?.price_modifier || 0)) * 100 * (active ? 1 - Number(p.discount_percent) / 100 : 1),
  );
}
export default function POSInterface() {
  const { user } = useAuth(),
    navigate = useNavigate(),
    search = useRef(null);
  const [variantProduct, setVariantProduct] = useState(null);
  const [products, setProducts] = useState([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [cart, setCart] = useState([]),
    [shift, setShift] = useState(null),
    [summary, setSummary] = useState(null),
    [shiftReady, setShiftReady] = useState(false),
    [discount, setDiscount] = useState("0"),
    [notes, setNotes] = useState(""),
    [email, setEmail] = useState(""),
    [modal, setModal] = useState(null),
    [draft, setDraft] = useState({}),
    [busy, setBusy] = useState(false),
    [editError, setEditError] = useState(""),
    [recent, setRecent] = useState([]),
    [held, setHeld] = useState([]);
  const [legacyEntries] = useState(() => {
    try {
      const value = JSON.parse(
        localStorage.getItem("ehub_offline_orders") || "[]",
      );
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  });
  const storageKey = `ehub_pos_drafts_${user?.id}`;
  const pendingStorage = `ehub_pos_pending_${user?.id}`;
  useEffect(() => {
    if (!user?.id) return;
    try {
      const saved = JSON.parse(localStorage.getItem(pendingStorage) || "null");
      if (saved?.attempt) {
        setDraft(saved);
        setModal("payment");
        setEditError(
          "A sale outcome is unconfirmed. Retry the same request or check its recorded outcome before starting another sale.",
        );
      }
    } catch {
      setError(
        "Unable to read the previous sale state. Check recent sales before continuing.",
      );
    }
  }, [pendingStorage, user?.id]);

  useEffect(() => {
    try {
      const value = JSON.parse(localStorage.getItem(storageKey) || "[]");
      setHeld(Array.isArray(value) ? value : []);
    } catch {
      setHeld([]);
    }
  }, [storageKey]);
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [p, s] = await Promise.all([
        adminToolRequest("/admin_catalog.php"),
        adminToolRequest("/pos_shift.php"),
      ]);
      setProducts(p.data.filter((x) => x.status === "active"));
      setShift(s.data.shift);
      setSummary(s.data.summary);
      setShiftReady(true);
      setError("");
    } catch (e) {
      setError(e.message);
      setShiftReady(false);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (["super", "store_manager"].includes(user?.role)) refresh();
  }, [refresh, user?.role]);
  const lines = cart.map((line) => ({
    ...line,
    product: products.find((p) => String(p.id) === String(line.id)),
  }));
  const preview = lines.reduce((sum,l)=>sum+(l.product ? posUnitCents(l.product,l.product.variants?.find(v=>Number(v.id)===Number(l.variant_id)))*l.quantity : 0),0);
  const add = (p,variant=null) => {
    if(needsColorVariants(p)){setError("Configure individual color variants in the catalog before selling this product.");return;}
    if(p.variants?.length && !variant){setVariantProduct(p);return;}
    const entry={id:p.id,variant_id:variant?Number(variant.id):null,selected_color:variantColor(variant) || (p.colors?.length===1 ? p.colors[0] : null),quantity:1};
    setCart(prev=>{
      const old=prev.find(l=>lineKey(l)===lineKey(entry));
      const total=prev.filter(l=>l.id===p.id).reduce((n,l)=>n+l.quantity,0);
      if(total>=stockDetails(p).available || (variant && (old?.quantity||0)>=Number(variant.stock_quantity)))return prev;
      return old?prev.map(l=>lineKey(l)===lineKey(entry)?{...l,quantity:l.quantity+1}:l):[...prev,entry];
    });setVariantProduct(null);
  };
  const begin = async () => {
    setBusy(true);
    setError("");
    try {
      const payload = {
        action: "quote",
        items: cart,
        discount_amount: discount,
        notes,
        shift_id: shift.id,
        idempotency_key: crypto.randomUUID(),
      };
      const r = await adminToolRequest("/pos_checkout.php", payload);
      setDraft({
        quote: r.data,
        method: "cash",
        cash: "",
        reference: "",
        confirmed: false,
        key: crypto.randomUUID(),
        attempt: null,
        payload: {
          items: cart,
          discount_amount: discount,
          notes,
          shift_id: shift.id,
          customer_email: email,
        },
      });
      setModal("payment");
      setEditError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const complete = async () => {
    setBusy(true);
    setEditError("");
    const payload = draft.attempt || {
      ...draft.payload,
      action: "sale",
      expected_total_cents: draft.quote.total_cents,
      payment_method: draft.method,
      cash_received: draft.cash,
      payment_reference: draft.reference,
      payment_confirmed: draft.confirmed,
      idempotency_key: draft.key,
    };
    setDraft((d) => ({ ...d, attempt: payload }));
    try {
      localStorage.setItem(
        pendingStorage,
        JSON.stringify({ ...draft, attempt: payload }),
      );
    } catch {
      setEditError(
        "The browser could not preserve this operation for safe retries. No payment was submitted.",
      );
      setBusy(false);
      return;
    }

    try {
      const r = await adminToolRequest("/pos_checkout.php", payload);
      localStorage.removeItem(pendingStorage);
      setDraft({ result: r.data, email: payload.customer_email });
      setModal("success");
      setCart([]);
      setDiscount("0");
      setNotes("");
      setEmail("");
      await refresh();
    } catch (e) {
      setEditError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const recover = async () => {
    setBusy(true);
    setEditError("");
    try {
      const r = await adminToolRequest("/pos_checkout.php", {
        action: "recover",
        idempotency_key: draft.key,
      });
      localStorage.removeItem(pendingStorage);
      if (r.data.order_id) {
        setDraft({ result: r.data, email: draft.payload.customer_email });
        setCart([]);
        setModal("success");
      } else {
        setDraft({ result: { message: r.message } });
        setModal("recovered");
      }
      await refresh();
    } catch (e) {
      setEditError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const operation = async () => {
    setBusy(true);
    setEditError("");
    try {
      const body = {
        action: modal,
        idempotency_key: draft.key,
        shift_id: shift?.id,
      };
      if (modal === "open") body.opening_cash = draft.amount;
      else if (modal === "close") body.closing_cash = draft.amount;
      else
        Object.assign(body, {
          action: "cash_movement",
          movement_type: draft.direction,
          amount: draft.amount,
          reason: draft.reason,
        });
      const r = await adminToolRequest(
        modal === "movement" ? "/pos_ledger.php" : "/pos_shift.php",
        body,
      );
      setDraft({ result: r.data });
      setModal("operation-result");
      await refresh();
    } catch (e) {
      setEditError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const openOperation = (kind) => {
    setDraft({
      amount: "",
      direction: "in",
      reason: "",
      key: crypto.randomUUID(),
    });
    setEditError("");
    setModal(kind);
  };
  const saveHeld = (next) => {
    setHeld(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
  };
  const hold = () => {
    saveHeld(
      [
        {
          key: crypto.randomUUID(),
          created_at: new Date().toISOString(),
          cart,
          discount,
          notes,
          email,
        },
        ...held,
      ].slice(0, 20),
    );
    setCart([]);
    setDiscount("0");
    setNotes("");
    setEmail("");
  };
  const showRecent = async () => {
    setBusy(true);
    setError("");
    try {
      setRecent(
        (await adminToolRequest("/admin_orders.php")).data
          .filter((o) => o.order_type === "pos")
          .slice(0, 50),
      );
      setModal("recent");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const sendReceipt = async () => {
    setBusy(true);
    setEditError("");
    try {
      await adminToolRequest("/pos_email_receipt.php", {
        order_id: draft.result.order_id,
        email: draft.email,
      });
      setDraft((d) => ({ ...d, receiptSent: true }));
    } catch (e) {
      setEditError(e.message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    const key = (e) => {
      if (modal) return;
      if (e.key === "F2") {
        e.preventDefault();
        search.current?.focus();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [modal]);
  if (!["super", "store_manager"].includes(user?.role))
    return (
      <ToolError message="POS is available only to authorized sales staff." />
    );
  const filtered = products.filter(
    (p) =>
      (!category || p.category === category) &&
      [p.name, p.product_code]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <div className="tool-workspace">
      <ToolHeading
        title="Point of sale"
        description="Build a draft, review current prices, then record confirmed payment."
        actions={
          <>
            <button className="btn" disabled={busy} onClick={refresh}>
              Refresh POS
            </button>
            <button className="btn" disabled={busy} onClick={showRecent}>
              Recent sales
            </button>
            <button className="btn" onClick={() => setModal("held")}>
              Held drafts ({held.length})
            </button>
          </>
        }
      />
      <ToolError message={error} retry={refresh} />
      {legacyEntries.length > 0 && (
        <p className="tool-note">
          {legacyEntries.length} older unconfirmed offline entries remain stored
          in this browser. Automatic replay is disabled. Review recent server
          sales and reconcile any collected payments before re-entering them.
        </p>
      )}

      <div className="tool-bulkbar">
        <div>
          <Badge
            tone={
              shiftReady && shift?.status === "open" ? "success" : "warning"
            }
          >
            {shiftReady && shift?.status === "open"
              ? `Shift #${shift.id} open`
              : "No confirmed open shift"}
          </Badge>
          {summary && (
            <span>
              {shift?.status === "open"
                ? "Expected drawer"
                : "Last shift expected drawer"}
              : {formatPrice(summary.expected_cash)}
            </span>
          )}
        </div>
        <div>
          {shiftReady && shift?.status === "open" ? (
            <>
              <button className="btn" onClick={() => openOperation("movement")}>
                Cash in / out
              </button>
              <button className="btn" onClick={() => openOperation("close")}>
                Close shift
              </button>
            </>
          ) : (
            <button
              className="btn btn-primary"
              disabled={!shiftReady}
              onClick={() => openOperation("open")}
            >
              Open shift
            </button>
          )}
        </div>
      </div>
      <div className="tool-pos-layout">
        <div className="tool-workspace">
          <div className="tool-toolbar">
            <label className="tool-search">
              <input
                ref={search}
                aria-label="Search POS products"
                placeholder="Search or scan product code · F2"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    const p = products.find(
                      (p) =>
                        p.product_code?.toLowerCase() ===
                        query.trim().toLowerCase(),
                    );
                    if (p) {
                      add(p);
                      setQuery("");
                    }
                  }
                }}
              />
            </label>
            <Field label="POS category">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">All categories</option>
                {[...new Set(products.map((p) => p.category))].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
          </div>
          {loading && !products.length ? (
            <ToolLoading />
          ) : !filtered.length ? (
            <ToolEmpty title="No matching products">
              Search by name or scan an exact product code.
            </ToolEmpty>
          ) : (
            <div className="tool-pos-products">
              {filtered.map((p) => (
                <button
                  className="tool-pos-product"
                  key={p.id}
                  disabled={stockDetails(p).available <= 0}
                  onClick={() => add(p)}
                  aria-label={`Add ${p.name}`}
                >
                  {p.image_url && (
                    <img
                      src={formatImageUrl(p.image_url)}
                      alt=""
                      loading="lazy"
                    />
                  )}
                  <strong>{p.name}</strong>
                  <span>{p.variants?.length ? `From ${money(Math.min(...productVariantOptions(p).map(v=>posUnitCents(p,v))))}` : money(posUnitCents(p))}</span>
                  <small>
                    {p.product_code || `#${p.id}`} · {stockDetails(p).available}{" "}
                    available
                  </small>
                </button>
              ))}
            </div>
          )}
        </div>
        <aside className="tool-panel tool-pos-cart">
          <h3>Current sale</h3>
          {!lines.length ? (
            <p className="tool-note">Choose products to start a sale.</p>
          ) : (
            lines.map((l) => (
              <div className="tool-pick-row" key={lineKey(l)}>
                <div>
                  <strong>
                    {l.product?.name || `Unavailable product #${l.id}`} {l.product?.variants?.find(v=>Number(v.id)===Number(l.variant_id))?.sku} {l.selected_color}
                  </strong>
                  <small>
                    {l.product
                      ? `${stockDetails(l.product).available} available`
                      : "Refresh or remove this product"}
                  </small>
                </div>
                <div className="tool-pos-quantity">
                  <input
                    aria-label={`Quantity for ${l.product?.name || l.id}`}
                    type="number"
                    min={1}
                    step={1}
                    value={l.quantity}
                    onChange={(e) =>
                      setCart(
                        cart.map((x) =>
                          lineKey(x) === lineKey(l)
                            ? { ...x, quantity: Number(e.target.value) }
                            : x,
                        ),
                      )
                    }
                  />
                  <button
                    className="btn"
                    aria-label={`Remove ${l.product?.name || l.id}`}
                    onClick={() => setCart(cart.filter((x) => lineKey(x) !== lineKey(l)))}
                  >
                    ×
                  </button>
                </div>
              </div>
            ))
          )}
          <Field label="Manual discount (GHS)">
            <input
              type="number"
              min={0}
              step="0.01"
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
            />
          </Field>
          <Field label="Sale / discount reason">
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Field>
          <Field label="Receipt email (optional)">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <div className="tool-pos-total">
            <span>Items before tax</span>
            <span>{money(preview)}</span>
          </div>
          <p className="tool-note">
            The review includes current discounts and configured tax. Prices and
            availability are rechecked when recording payment.
          </p>
          <button
            className="btn btn-primary"
            disabled={
              busy || !cart.length || !shiftReady || shift?.status !== "open"
            }
            onClick={begin}
          >
            {busy ? "Reviewing…" : "Review sale & payment"}
          </button>
          <div className="tool-inline-actions">
            <button
              className="btn"
              disabled={!cart.length || busy}
              onClick={hold}
            >
              Hold draft
            </button>
            <button
              className="btn"
              disabled={!cart.length || busy}
              onClick={() => setModal("clear")}
            >
              Clear sale
            </button>
          </div>
        </aside>
      </div>
      {variantProduct && <ToolDialog title="Choose product variant" onClose={()=>setVariantProduct(null)}><p>{variantProduct.name}</p><div className="tool-form-grid">{productVariantOptions(variantProduct).map(v=><button type="button" className="btn" key={v.id} disabled={Number(v.stock_quantity)<=0} onClick={()=>add(variantProduct,v)}>{[v.sku,...Object.values(v.attributes||{})].filter(Boolean).join(' · ') || 'Variant'} · {money(posUnitCents(variantProduct,v))}</button>)}</div></ToolDialog>}
      {modal && (
        <ToolDialog
          title={
            modal === "payment"
              ? "Review payment"
              : modal === "success"
                ? `Sale ORD-${draft.result.order_id} recorded`
                : modal === "open"
                  ? "Open cash shift"
                  : modal === "close"
                    ? "Close cash shift"
                    : modal === "movement"
                      ? "Record cash movement"
                      : modal === "held"
                        ? "Held sale drafts"
                        : modal === "recent"
                          ? "Recent counter sales"
                          : modal === "clear"
                            ? "Clear current sale"
                            : "Shift action recorded"
          }
          subtitle={
            modal === "payment"
              ? "Review the current prices and payment before recording this sale."
              : undefined
          }
          wide={modal === "payment" || modal === "recent"}
          busy={busy || (modal === "payment" && !!draft.attempt)}
          onClose={() =>
            !busy && !(modal === "payment" && draft.attempt) && setModal(null)
          }
          footer={
            <>
              <span>
                {modal === "payment" && draft.attempt
                  ? "This request is locked. Retry it unchanged after a lost response."
                  : "Drafts do not reserve stock or record payment."}
              </span>
              <div>
                <button
                  className="btn"
                  disabled={busy || (modal === "payment" && !!draft.attempt)}
                  onClick={() => setModal(null)}
                >
                  Close
                </button>
                {modal === "payment" && draft.attempt && (
                  <button className="btn" disabled={busy} onClick={recover}>
                    Check outcome / cancel unrecorded attempt
                  </button>
                )}
                {modal === "payment" && (
                  <button
                    className="btn btn-primary"
                    disabled={
                      busy ||
                      !draft.confirmed ||
                      (draft.method === "cash"
                        ? Number(draft.cash) * 100 < draft.quote.total_cents
                        : draft.reference.trim().length < 6)
                    }
                    onClick={complete}
                  >
                    {busy
                      ? "Recording…"
                      : draft.attempt
                        ? "Retry same sale"
                        : "Record confirmed payment"}
                  </button>
                )}
                {["open", "close", "movement"].includes(modal) && (
                  <button
                    className="btn btn-primary"
                    disabled={
                      busy ||
                      draft.amount === "" ||
                      Number(draft.amount) < 0 ||
                      (modal === "movement" &&
                        (Number(draft.amount) <= 0 ||
                          draft.reason.trim().length < 5))
                    }
                    onClick={operation}
                  >
                    {busy
                      ? "Recording…"
                      : modal === "close"
                        ? "Confirm drawer count & close"
                        : "Record cash action"}
                  </button>
                )}
              </div>
            </>
          }
        >
          <ToolError message={editError} />
          {modal === "recovered" && (
            <p className="tool-note" role="status">
              {draft.result.message}
            </p>
          )}
          {modal === "payment" && (
            <>
              <div className="tool-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Quantity</th>
                      <th>Unit price</th>
                    </tr>
                  </thead>
                  <tbody>
                    {draft.quote.lines.map((l) => (
                      <tr key={lineKey(l)}>
                        <td>{l.name}</td>
                        <td>{l.quantity}</td>
                        <td>{money(l.unit_cents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="tool-stat-strip">
                <div>
                  <small>Subtotal</small>
                  <strong>{money(draft.quote.subtotal_cents)}</strong>
                </div>
                <div>
                  <small>Discount</small>
                  <strong>{money(draft.quote.discount_cents)}</strong>
                </div>
                <div>
                  <small>Tax</small>
                  <strong>{money(draft.quote.tax_cents)}</strong>
                </div>
                <div>
                  <small>Total to collect</small>
                  <strong>{money(draft.quote.total_cents)}</strong>
                </div>
              </div>
              <div className="tool-form-grid">
                <Field label="Payment method">
                  <select
                    disabled={!!draft.attempt}
                    value={draft.method}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        method: e.target.value,
                        confirmed: false,
                      })
                    }
                  >
                    <option value="cash">Cash</option>
                    <option value="card_terminal">
                      External card terminal
                    </option>
                    <option value="momo_terminal">
                      External mobile-money terminal
                    </option>
                  </select>
                </Field>
                {draft.method === "cash" ? (
                  <Field label="Cash received (GHS)">
                    <input
                      disabled={!!draft.attempt}
                      type="number"
                      step="0.01"
                      min={0}
                      value={draft.cash}
                      onChange={(e) =>
                        setDraft({ ...draft, cash: e.target.value })
                      }
                    />
                  </Field>
                ) : (
                  <Field label="Terminal transaction reference">
                    <input
                      disabled={!!draft.attempt}
                      value={draft.reference}
                      onChange={(e) =>
                        setDraft({ ...draft, reference: e.target.value })
                      }
                    />
                  </Field>
                )}
              </div>
              <label className="tool-check">
                <input
                  type="checkbox"
                  checked={draft.confirmed}
                  onChange={(e) =>
                    setDraft({ ...draft, confirmed: e.target.checked })
                  }
                />
                {draft.method === "cash"
                  ? "I have counted and received this cash."
                  : "The external terminal confirms that payment was received."}
              </label>
              {draft.method === "cash" && (
                <p className="tool-note">
                  Change due:{" "}
                  {money(
                    Math.max(
                      0,
                      Math.round(Number(draft.cash) * 100) -
                        draft.quote.total_cents,
                    ),
                  )}
                </p>
              )}
            </>
          )}
          {modal === "success" && (
            <>
              <p className="tool-note" role="status">
                Payment recorded: {money(draft.result.total_cents)}. Change due:{" "}
                {money(draft.result.change_cents)}. This sale has been saved on
                the server.
              </p>
              <button
                className="btn"
                onClick={() =>
                  navigate(
                    `/sales?tool=returns&orderId=${draft.result.order_id}`,
                  )
                }
              >
                Returns / refund
              </button>
              {draft.email && (
                <>
                  <p className="tool-note">
                    Send the receipt to {draft.email} only when requested.
                  </p>
                  <button
                    className="btn"
                    disabled={busy || draft.receiptSent}
                    onClick={sendReceipt}
                  >
                    {draft.receiptSent
                      ? "Receipt sent"
                      : "Send receipt to entered email"}
                  </button>
                </>
              )}
            </>
          )}
          {["open", "close", "movement"].includes(modal) && (
            <>
              {modal === "close" && (
                <p className="tool-note">
                  Expected cash: {formatPrice(summary?.expected_cash)}. Count
                  the physical drawer. The server locks the shift while
                  reconciling all recorded sales, refunds, and cash movements.
                </p>
              )}
              {modal === "movement" && (
                <Field label="Movement direction">
                  <select
                    value={draft.direction}
                    onChange={(e) =>
                      setDraft({ ...draft, direction: e.target.value })
                    }
                  >
                    <option value="in">Cash added</option>
                    <option value="out">Cash removed</option>
                  </select>
                </Field>
              )}
              <Field
                label={
                  modal === "open"
                    ? "Opening cash (GHS)"
                    : modal === "close"
                      ? "Counted closing cash (GHS)"
                      : "Movement amount (GHS)"
                }
              >
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={draft.amount}
                  onChange={(e) =>
                    setDraft({ ...draft, amount: e.target.value })
                  }
                />
              </Field>
              {modal === "movement" && (
                <Field label="Cash movement reason">
                  <textarea
                    value={draft.reason}
                    onChange={(e) =>
                      setDraft({ ...draft, reason: e.target.value })
                    }
                  />
                </Field>
              )}
            </>
          )}
          {modal === "operation-result" && (
            <p className="tool-note" role="status">
              Shift #{draft.result.shift_id || shift?.id}.{" "}
              {draft.result.variance !== undefined
                ? `Expected drawer: ${formatPrice(draft.result.expected_cash)}. Counted: ${formatPrice(draft.result.closing_cash)}. Variance: ${formatPrice(draft.result.variance)}.`
                : "The cash action was saved."}
            </p>
          )}
          {modal === "held" &&
            (!held.length ? (
              <ToolEmpty title="No held drafts">
                Hold a draft to resume it later on this browser.
              </ToolEmpty>
            ) : (
              held.map((h) => (
                <div className="tool-pick-row" key={h.key}>
                  <div>
                    <strong>{h.cart.length} product lines</strong>
                    <small>{h.created_at}</small>
                  </div>
                  <button
                    className="btn"
                    disabled={cart.length > 0}
                    onClick={() => {
                      setCart(h.cart);
                      setDiscount(h.discount);
                      setNotes(h.notes);
                      setEmail(h.email);
                      saveHeld(held.filter((x) => x.key !== h.key));
                      setModal(null);
                    }}
                  >
                    Resume draft
                  </button>
                  <button
                    className="btn"
                    onClick={() =>
                      saveHeld(held.filter((x) => x.key !== h.key))
                    }
                  >
                    Delete draft
                  </button>
                </div>
              ))
            ))}
          {modal === "recent" &&
            (recent.length ? (
              <div className="tool-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Sale</th>
                      <th>Date</th>
                      <th>Amount</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((o) => (
                      <tr key={o.id}>
                        <td>{o.id}</td>
                        <td>{o.date}</td>
                        <td>{formatPrice(o.amount)}</td>
                        <td>{o.status}</td>
                        <td>
                          <button
                            className="btn"
                            onClick={() =>
                              navigate(`/sales?tool=returns&orderId=${o.id}`)
                            }
                          >
                            Return / refund
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <ToolEmpty title="No recorded counter sales">
                Completed POS sales appear here.
              </ToolEmpty>
            ))}
          {modal === "clear" && (
            <>
              <p className="tool-note">
                Clear this draft? No payment has been recorded.
              </p>
              <button
                className="btn"
                onClick={() => {
                  setCart([]);
                  setDiscount("0");
                  setNotes("");
                  setEmail("");
                  setModal(null);
                }}
              >
                Clear draft
              </button>
            </>
          )}
        </ToolDialog>
      )}
    </div>
  );
}
