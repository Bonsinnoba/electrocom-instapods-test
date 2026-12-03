import React, { useState, useEffect, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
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
export function RefundEditor({ orderId, onClose, onSaved }) {
  const { user } = useAuth();
  const pendingKey = `ehub_refund_pending_${user?.id}_${String(orderId).replace("ORD-", "")}`;
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(pendingKey) || "null");
      if (saved) {
        setAttempt(saved);
        setAmount(saved.amount);
        setMethod(saved.method);
        setNote(saved.note);
        setConfirmed(true);
      }
    } catch {
      setError(
        "Unable to load the previous refund request. Review its server history.",
      );
    }
  }, [pendingKey]);

  const [info, setInfo] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [amount, setAmount] = useState(""),
    [method, setMethod] = useState("cash"),
    [note, setNote] = useState(""),
    [confirmed, setConfirmed] = useState(false),
    [attempt, setAttempt] = useState(null),
    [result, setResult] = useState(null);
  const load = useCallback(async () => {
    try {
      const r = await adminToolRequest(
        "/admin_refund.php?order_id=" +
          encodeURIComponent(String(orderId).replace("ORD-", "")),
      );
      setInfo(r.data);
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }, [orderId]);
  useEffect(() => {
    load();
  }, [load]);
  const submit = async () => {
    setBusy(true);
    setError("");
    const payload = attempt || {
      order_id: String(orderId).replace("ORD-", ""),
      amount,
      method,
      note,
      idempotency_key: crypto.randomUUID(),
    };
    setAttempt(payload);
    try {
      localStorage.setItem(pendingKey, JSON.stringify(payload));
    } catch {
      setError(
        "Unable to preserve this refund for safe retries. No payout request was submitted.",
      );
      setBusy(false);
      return;
    }

    try {
      const r = await adminToolRequest("/admin_refund.php", payload);
      localStorage.removeItem(pendingKey);
      setResult({ message: r.message, ...r.data });
      await load();
      onSaved?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const reconcile = async (id) => {
    setBusy(true);
    setError("");
    try {
      await adminToolRequest("/admin_refund.php", {
        action: "reconcile",
        refund_id: id,
      });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <ToolDialog
      title={`Refund ORD-${String(orderId).replace("ORD-", "")}`}
      subtitle="Return approval and payment are separate recorded actions."
      busy={busy}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <span>
            {attempt && !result
              ? "Keep this request unchanged when retrying."
              : "Amounts are checked against the current balance."}
          </span>
          <div>
            <button className="btn" disabled={busy} onClick={onClose}>
              Close
            </button>
            {!result && (
              <button
                className="btn btn-primary"
                disabled={
                  busy ||
                  !info ||
                  Number(amount) <= 0 ||
                  (!attempt && Number(amount) > Number(info.refundable)) ||
                  note.trim().length < 5 ||
                  !confirmed
                }
                onClick={submit}
              >
                {busy
                  ? "Recording…"
                  : attempt
                    ? "Retry same refund"
                    : method === "cash"
                      ? "Record cash payout"
                      : "Submit gateway refund"}
              </button>
            )}
          </div>
        </>
      }
    >
      <ToolError message={error} retry={load} />
      {!info ? (
        <ToolLoading />
      ) : (
        <>
          <div className="tool-stat-strip">
            <div>
              <small>Confirmed return value</small>
              <strong>{formatPrice(info.confirmed_return_value)}</strong>
            </div>
            <div>
              <small>Refunded or pending</small>
              <strong>{formatPrice(info.already_refunded)}</strong>
            </div>
            <div>
              <small>Remaining</small>
              <strong>{formatPrice(info.refundable)}</strong>
            </div>
          </div>
          {result ? (
            <p className="tool-note" role="status">
              Refund #{result.refund_id}: {result.status}. {result.message}
            </p>
          ) : (
            <>
              <p className="tool-note">
                Cash refunds require your open shift and sufficient recorded
                drawer funds. Gateway refunds stay pending until confirmed. A
                pending or uncertain request reserves its balance; retry this
                same request to check it.
              </p>
              <div className="tool-form-grid">
                <Field label="Refund amount (GHS)">
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    max={info.refundable}
                    value={amount}
                    disabled={!!attempt}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </Field>
                <Field label="Refund method">
                  <select
                    disabled={!!attempt}
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                  >
                    <option value="cash">Cash payout from my shift</option>
                    <option value="paystack">Original Paystack payment</option>
                  </select>
                </Field>
                <Field label="Refund reason">
                  <textarea
                    disabled={!!attempt}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </Field>
              </div>
              <label className="tool-check">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                {method === "cash"
                  ? "I have verified the customer and am recording the physical cash payout."
                  : "I have reviewed the amount and original payment before submitting this refund."}
              </label>
            </>
          )}
          <section className="tool-section">
            <h3>Refund history</h3>
            {!info.history.length ? (
              <p className="tool-note">No refunds have been recorded.</p>
            ) : (
              info.history.map((r) => (
                <div className="tool-pick-row" key={r.id}>
                  <div>
                    <strong>
                      #{r.id} · {formatPrice(r.amount)}
                    </strong>
                    <small>
                      {r.method} · {r.created_at}
                      {r.gateway_request_ref
                        ? ` · Request ${r.gateway_request_ref}`
                        : ""}
                    </small>
                  </div>
                  {r.status === "pending" &&
                    r.method === "paystack" &&
                    r.gateway_ref && (
                      <button
                        className="btn"
                        disabled={busy}
                        onClick={() => reconcile(r.id)}
                      >
                        Check gateway status
                      </button>
                    )}
                  <Badge
                    tone={
                      r.status === "processed"
                        ? "success"
                        : r.status === "failed"
                          ? "danger"
                          : "warning"
                    }
                  >
                    {r.status}
                  </Badge>
                </div>
              ))
            )}
          </section>
        </>
      )}
    </ToolDialog>
  );
}
export default function ReturnManager() {
  const [params] = useSearchParams(),
    [rows, setRows] = useState([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [query, setQuery] = useState(""),
    [status, setStatus] = useState(""),
    [page, setPage] = useState(1),
    [modal, setModal] = useState(null),
    [orderId, setOrderId] = useState(""),
    [busy, setBusy] = useState(false),
    [editError, setEditError] = useState(""),
    [draft, setDraft] = useState({});
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows((await adminToolRequest("/admin_returns.php")).data);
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
  const lookup = useCallback(async (id) => {
    setBusy(true);
    setEditError("");
    try {
      const r = await adminToolRequest(
        "/admin_returns.php?order_id=" +
          encodeURIComponent(String(id).replace("ORD-", "")),
      );
      setModal({ kind: "create", ...r.data });
      setDraft({
        quantities: {},
        reason: "",
        restock: false,
        received_confirmed: false,
        key: crypto.randomUUID(),
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    const id = params.get("orderId");
    if (id) {
      setOrderId(id);
      if (params.get("refund") === "1")
        setModal({ kind: "refund", orderId: id });
      else lookup(id);
    }
  }, [params, lookup]);
  const review = async (row, kind) => {
    setBusy(true); setEditError('');
    try {
      const detail = kind === 'approve' ? (await adminToolRequest(`/admin_returns.php?order_id=${row.order_id}&return_id=${row.id}`)).data : {};
      setModal({ kind, row, ...detail });
      const candidates = detail.items?.filter(i => Number(i.product_id) === Number(row.product_id)) || [];
      setDraft({ reason: '', restock: false, received_confirmed: false, order_item_id: row.order_item_id || (candidates.length === 1 ? candidates[0].order_item_id : ''), key: crypto.randomUUID() });
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const save = async () => {
    setBusy(true);
    setEditError("");
    try {
      const payload = {
        action: modal.kind,
        idempotency_key: draft.key,
        reason: draft.reason,
        restock: draft.restock,
        received_confirmed: draft.received_confirmed,
      };
      if (modal.kind === "create") {
        payload.order_id = modal.order.id;
        payload.items = Object.entries(draft.quantities)
          .filter(([, q]) => Number(q) > 0)
          .map(([id, q]) => ({ ...(id.startsWith('product-') ? { product_id: Number(id.slice(8)) } : { order_item_id: Number(id) }), quantity: Number(q) }));
      } else { payload.return_id = modal.row.id; if (draft.order_item_id) payload.order_item_id = Number(draft.order_item_id); }
      const r = await adminToolRequest("/admin_returns.php", payload);
      setModal(
        modal.kind === "reject"
          ? null
          : { kind: "refund", orderId: r.data.order_id },
      );
      load();
    } catch (e) {
      setEditError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const filtered = rows.filter(
    (r) =>
      (!status || r.status === status) &&
      [r.product_name, r.customer_name, r.order_display_id, r.id]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <div className="tool-workspace">
      <ToolHeading
        title="Returns & refunds"
        description="Review requests, record received goods, and issue refunds against confirmed return value."
        actions={
          <button className="btn" onClick={load}>
            Refresh returns
          </button>
        }
      />
      <ToolError message={error} retry={load} />
      <form
        className="tool-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          lookup(orderId);
        }}
      >
        <Field label="Find order for a return">
          <input
            placeholder="ORD-123"
            value={orderId}
            onChange={(e) => setOrderId(e.target.value)}
          />
        </Field>
        <button className="btn btn-primary" disabled={busy || !orderId.trim()}>
          Look up order
        </button>
      </form>
      <div className="tool-toolbar">
        <ToolSearch
          value={query}
          onChange={(v) => {
            setQuery(v);
            setPage(1);
          }}
          placeholder="Search return, order, customer, or product"
        />
        <Field label="Return status">
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {["pending", "processed", "inspected", "rejected"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </Field>
      </div>
      <div className="tool-panel">
        {loading && !rows.length ? (
          <ToolLoading />
        ) : !filtered.length ? (
          <ToolEmpty title="No matching returns">
            Look up an order to record a return.
          </ToolEmpty>
        ) : (
          <>
            <div className="tool-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Return / order</th>
                    <th>Product</th>
                    <th>Customer</th>
                    <th>Status</th>
                    <th>Stock treatment</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.slice((page - 1) * 25, page * 25).map((r) => (
                    <tr key={r.id}>
                      <td>
                        #{r.id}
                        <small>{r.order_display_id}</small>
                      </td>
                      <td>
                        {r.quantity} × {r.product_name}{r.variant_sku ? ` · ${r.variant_sku}` : ''}{r.selected_color ? ` · ${r.selected_color}` : ''}
                        <small>{r.reason}</small>
                      </td>
                      <td>{r.customer_name}</td>
                      <td>
                        <Badge
                          tone={
                            r.status === "pending"
                              ? "warning"
                              : r.status === "rejected"
                                ? "danger"
                                : "success"
                          }
                        >
                          {r.status}
                        </Badge>
                      </td>
                      <td>
                        {r.status === "pending"
                          ? "Awaiting inspection"
                          : Number(r.restock)
                            ? "Restocked"
                            : "No stock added"}
                      </td>
                      <td>
                        <div className="tool-inline-actions">
                          {r.status === "pending" ? (
                            <>
                              <button
                                className="btn"
                                onClick={() => review(r, "approve")}
                              >
                                Review approval
                              </button>
                              <button
                                className="btn"
                                onClick={() => review(r, "reject")}
                              >
                                Reject
                              </button>
                            </>
                          ) : (
                            r.status !== "rejected" && (
                              <button
                                className="btn"
                                onClick={() =>
                                  setModal({
                                    kind: "refund",
                                    orderId: r.order_id,
                                  })
                                }
                              >
                                Review refund
                              </button>
                            )
                          )}
                        </div>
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
      {modal?.kind === "refund" ? (
        <RefundEditor
          orderId={modal.orderId}
          onClose={() => setModal(null)}
          onSaved={load}
        />
      ) : (
        modal && (
          <ToolDialog
            title={
              modal.kind === "create"
                ? `Return ORD-${modal.order.id}`
                : modal.kind === "approve"
                  ? `Review return #${modal.row.id}`
                  : `Reject return #${modal.row.id}`
            }
            busy={busy}
            onClose={() => !busy && setModal(null)}
            footer={
              <>
                <span>Refunds are issued separately after approval.</span>
                <button
                  className="btn btn-primary"
                  disabled={
                    busy ||
                    draft.reason.trim().length < 5 ||
                    (modal.kind !== "reject" && !draft.received_confirmed) ||
                    (modal.kind === "approve" && modal.items?.some(i => Number(i.product_id) === Number(modal.row.product_id) && i.order_item_id) && !draft.order_item_id) ||
                    (modal.kind === "create" &&
                      (!modal.eligible ||
                        !Object.values(draft.quantities).some(
                          (q) => Number(q) > 0,
                        )))
                  }
                  onClick={save}
                >
                  {busy
                    ? "Recording…"
                    : modal.kind === "reject"
                      ? "Reject request"
                      : "Record received return"}
                </button>
              </>
            }
          >
            <ToolError message={editError} />
            {modal.kind === "create" && (
              <>
                <p className="tool-note">
                  {modal.eligible
                    ? `Eligible within ${modal.return_window_hours === 48 ? "48 hours of sale" : "7 days of delivery"}. Enter received quantities. Pending requests and earlier returns already reduce the remaining quantity.`
                    : "This order is not eligible for a new physical return."}
                </p>
                {modal.items.map((i) => (
                  <div className="tool-pick-row" key={i.order_item_id ?? `product-${i.product_id}`}>
                    <div>
                      <strong>{i.line_label || i.product_name}</strong>
                      <small>
                        {i.returnable_qty} remaining of {i.purchased_qty}{" "}
                        purchased
                      </small>
                    </div>
                    <Field label={`Return quantity for ${i.line_label || i.product_name}`}>
                      <input
                        type="number"
                        min={0}
                        max={i.returnable_qty}
                        step={1}
                        value={draft.quantities[i.order_item_id ?? `product-${i.product_id}`] ?? 0}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            quantities: {
                              ...draft.quantities,
                              [i.order_item_id ?? `product-${i.product_id}`]: e.target.value,
                            },
                          })
                        }
                      />
                    </Field>
                  </div>
                ))}
              </>
            )}
            {modal.row && (
              <p className="tool-note">
                {modal.row.quantity} × {modal.row.product_name} ·{" "}
                {modal.row.order_display_id}
                <br />
                {modal.row.reason}
              </p>
            )}
            {modal.kind === 'approve' && modal.items?.some(i => Number(i.product_id) === Number(modal.row.product_id) && i.order_item_id) && (
              <Field label="Purchased variant received">
                <select value={draft.order_item_id || ''} disabled={Boolean(modal.row.order_item_id)} onChange={e => setDraft({ ...draft, order_item_id: e.target.value })}>
                  <option value="">Select the inspected order line</option>
                  {modal.items.filter(i => Number(i.product_id) === Number(modal.row.product_id)).map(i => <option key={i.order_item_id} value={i.order_item_id} disabled={Number(i.returnable_qty) < Number(modal.row.quantity)}>{i.line_label || i.product_name} — {i.returnable_qty} available to return</option>)}
                </select>
              </Field>
            )}
            {modal.kind === 'approve' && !modal.row.order_item_id && modal.items?.filter(i => Number(i.product_id) === Number(modal.row.product_id)).every(i => Number(i.returnable_qty) < Number(modal.row.quantity)) && (
              <p className="tool-note">This older request cannot fit one purchased line. Reject it with an explanation, then use the order lookup to record the inspected variants separately. The original request remains in the history.</p>
            )}
            <Field
              label={
                modal.kind === "reject"
                  ? "Reason for rejection"
                  : "Inspection / return reason"
              }
            >
              <textarea
                value={draft.reason}
                onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
              />
            </Field>
            {modal.kind !== "reject" && (
              <>
                <label className="tool-check">
                  <input
                    type="checkbox"
                    checked={draft.received_confirmed}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        received_confirmed: e.target.checked,
                      })
                    }
                  />
                  I have physically received and checked these goods.
                </label>
                <label className="tool-check">
                  <input
                    type="checkbox"
                    checked={draft.restock}
                    onChange={(e) =>
                      setDraft({ ...draft, restock: e.target.checked })
                    }
                  />
                  These goods are resellable; add them back to available
                  inventory.
                </label>
                <p className="tool-note">
                  Leave restocking unchecked for damaged or quarantined goods.
                  Missing goods are resolved through Missing Items.
                </p>
              </>
            )}
          </ToolDialog>
        )
      )}
    </div>
  );
}
