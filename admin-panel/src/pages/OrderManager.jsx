import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import {
  adminToolRequest,
  API_BASE_URL,
  getGlobalAccessToken,
} from "../services/api";
import { useAuth } from "../context/AuthContext";
import { formatPrice } from "../utils/formatPrice";
import {
  orderStatus,
  nextPickerStage,
  pickLocation,
} from "../utils/adminTools";
import {
  ToolHeading,
  ToolError,
  ToolLoading,
  ToolEmpty,
  ToolSearch,
  Pagination,
  ToolDialog,
  Field,
  Badge,
} from "../components/tools/ToolUI";
const stageLabels = {
  received: "Receive order",
  picked: "Confirm items picked",
  dispatched: "Dispatch order",
};
export default function OrderManager() {
  const { user } = useAuth(),
    navigate = useNavigate(),
    manager = ["super", "store_manager"].includes(user?.role),
    picker = manager || user?.role === "picker";
  const [orders, setOrders] = useState([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [query, setQuery] = useState(""),
    [status, setStatus] = useState(""),
    [type, setType] = useState(""),
    [start, setStart] = useState(""),
    [end, setEnd] = useState(""),
    [page, setPage] = useState(1),
    [selected, setSelected] = useState(null),
    [busy, setBusy] = useState(false),
    [actionError, setActionError] = useState(""),
    [code, setCode] = useState(""),
    [report, setReport] = useState(null),
    [confirmAction, setConfirmAction] = useState(null),
    [notice, setNotice] = useState("");
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      setOrders((await adminToolRequest("/admin_orders.php")).data);
      setError("");
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") load(true);
    }, 30000);
    return () => clearInterval(interval);
  }, [load]);
  const filtered = orders.filter(
    (o) =>
      (!query ||
        [o.id, o.customer, o.email]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase())) &&
      (!status || orderStatus(o) === status) &&
      (!type || o.delivery_method === type) &&
      (!start || o.date?.slice(0, 10) >= start) &&
      (!end || o.date?.slice(0, 10) <= end),
  );
  const order = orders.find((o) => o.id === selected),
    next = order ? nextPickerStage(order) : null,
    openMissing = Number(order?.open_missing_items_count || 0);
  const open = (o) => {
    setSelected(o.id);
    setActionError("");
    setNotice("");
    setCode("");
    setReport(null);
    setConfirmAction(null);
  };
  const act = async (body, message) => {
    setBusy(true);
    setActionError("");
    try {
      await adminToolRequest("/admin_orders.php", { id: order.id, ...body });
      setConfirmAction(null);
      setReport(null);
      setCode("");
      setNotice(message);
      await load(true);
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const invoice = async () => {
    setBusy(true);
    setActionError("");
    try {
      const res = await fetch(
        `${API_BASE_URL}/invoice.php?order_id=${encodeURIComponent(order.id.replace("ORD-", ""))}`,
        {
          headers: { Authorization: `Bearer ${getGlobalAccessToken()}` },
          credentials: "include",
        },
      );
      if (!res.ok) throw new Error("Unable to download invoice.");
      const blob = await res.blob();
      if (!res.headers.get("content-type")?.includes("text/html"))
        throw new Error("The server did not return an invoice.");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${order.id}-invoice.html`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const filter = (fn, v) => {
    fn(v);
    setPage(1);
  };
  return (
    <div className="tool-workspace">
      <ToolHeading
        title={
          user?.role === "picker" ? "Picking queue" : "Orders & fulfilment"
        }
        description="Follow paid orders from receiving to verified handover. Refreshes every 30 seconds."
        actions={
          <button className="btn" disabled={loading} onClick={() => load()}>
            <RefreshCw size={14} /> Refresh orders
          </button>
        }
      />
      <div className="tool-stat-strip">
        {[
          ["Awaiting payment", "pending"],
          ["To fulfil", "processing"],
          ["Dispatched", "shipped"],
          ["Completed", "delivered"],
        ].map(([l, s]) => (
          <div key={s}>
            <small>{l}</small>
            <strong>{orders.filter((o) => orderStatus(o) === s).length}</strong>
          </div>
        ))}
      </div>
      <ToolError message={error} retry={() => load()} />
      <div className="tool-toolbar">
        <ToolSearch
          value={query}
          onChange={(v) => filter(setQuery, v)}
          placeholder="Search order, customer, or email"
        />
        <Field label="Status">
          <select
            value={status}
            onChange={(e) => filter(setStatus, e.target.value)}
          >
            <option value="">All statuses</option>
            {[
              "pending",
              "processing",
              "shipped",
              "delivered",
              "cancelled",
              "refunded",
            ].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
        <Field label="Method">
          <select
            value={type}
            onChange={(e) => filter(setType, e.target.value)}
          >
            <option value="">All methods</option>
            <option value="pickup">Pickup</option>
            <option value="delivery">Delivery</option>
          </select>
        </Field>
        <Field label="From">
          <input
            type="date"
            value={start}
            onChange={(e) => filter(setStart, e.target.value)}
          />
        </Field>
        <Field label="To">
          <input
            type="date"
            min={start}
            value={end}
            onChange={(e) => filter(setEnd, e.target.value)}
          />
        </Field>
      </div>
      <div className="tool-panel">
        {loading && !orders.length ? (
          <ToolLoading />
        ) : !filtered.length ? (
          <ToolEmpty title="No matching orders">
            Orders that match these filters will appear here.
          </ToolEmpty>
        ) : (
          <>
            <div className="tool-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Customer</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Fulfilment</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.slice((page - 1) * 25, page * 25).map((o) => (
                    <tr key={o.id}>
                      <td>
                        <button
                          className="tool-row-link"
                          onClick={() => open(o)}
                        >
                          {o.id}
                        </button>
                        <small>{o.date}</small>
                      </td>
                      <td>
                        {o.customer}
                        <small>{o.email}</small>
                      </td>
                      <td>{formatPrice(o.amount)}</td>
                      <td>
                        <Badge
                          tone={
                            orderStatus(o) === "delivered"
                              ? "success"
                              : orderStatus(o) === "pending"
                                ? "warning"
                                : "info"
                          }
                        >
                          {o.status}
                        </Badge>
                      </td>
                      <td>
                        {o.type || o.delivery_method}
                        <small>
                          {Number(o.open_missing_items_count) > 0
                            ? `${o.open_missing_items_count} open missing-item reports`
                            : o.picker_stage || "Not started"}
                        </small>
                      </td>
                      <td>
                        <button className="btn" onClick={() => open(o)}>
                          View order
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
      {order && (
        <ToolDialog
          title={order.id}
          subtitle={`${order.customer} · ${order.date}`}
          wide
          busy={busy}
          onClose={() => !busy && setSelected(null)}
          footer={
            <>
              <Badge tone="info">{order.status}</Badge>
              <button
                className="btn"
                disabled={busy}
                onClick={() => setSelected(null)}
              >
                Close order
              </button>
            </>
          }
        >
          <ToolError message={actionError} />
          {notice && (
            <p className="tool-note" role="status">
              {notice}
            </p>
          )}
          <div className="tool-order-layout">
            <div>
              <section className="tool-detail-group">
                <h3>Items to fulfil</h3>
                {[...(order.items || [])]
                  .sort((a, b) =>
                    pickLocation(a).localeCompare(pickLocation(b), undefined, {
                      numeric: true,
                    }),
                  )
                  .map((item, i) => (
                    <div
                      className="tool-pick-row"
                      key={`${item.product_id}-${i}`}
                    >
                      <div>
                        <strong>
                          {item.qty} × {item.name}
                        </strong>
                        <small>
                          {item.product_code || `#${item.product_id}`} ·{" "}
                          {pickLocation(item)}
                        </small>
                        <small>{formatPrice(item.price)} each</small>
                      </div>
                      {picker && orderStatus(order) === "processing" && (
                        <button
                          className="btn"
                          disabled={busy}
                          onClick={() => {
                            setReport({
                              product_id: item.product_id,
                              name: item.name,
                              qty: 1,
                              max: item.qty,
                              reason: "",
                            });
                            setActionError("");
                          }}
                        >
                          Report missing
                        </button>
                      )}
                    </div>
                  ))}
              </section>
              <section className="tool-detail-group">
                <h3>Customer & destination</h3>
                <p>{order.customer}</p>
                <p>{order.email}</p>
                <p>
                  {order.delivery_method === "pickup"
                    ? "Customer pickup"
                    : order.address || "No delivery address recorded"}
                </p>
                <small>{order.user_region}</small>
              </section>
              <section className="tool-detail-group">
                <h3>Order total</h3>
                <p>{formatPrice(order.amount)}</p>
                <div className="tool-inline-actions">
                  <button className="btn" disabled={busy} onClick={invoice}>
                    Download invoice
                  </button>
                  {manager && (
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => setConfirmAction("receipt")}
                    >
                      Resend receipt
                    </button>
                  )}
                  {manager &&
                    ["processing", "shipped", "delivered"].includes(
                      orderStatus(order),
                    ) && (
                      <button
                        className="btn"
                        onClick={() => {
                          setSelected(null);
                          navigate(
                            `/sales?tool=returns&orderId=${encodeURIComponent(order.id)}`,
                          );
                        }}
                      >
                        Returns / refund
                      </button>
                    )}
                </div>
              </section>
            </div>
            <div>
              <section className="tool-detail-group">
                <h3>Fulfilment progress</h3>
                {["received", "picked", "dispatched"].map((s, i) => {
                  const index = ["received", "picked", "shipped"].indexOf(
                    order.picker_stage,
                  );
                  return (
                    <div
                      className={`tool-step ${index >= i || orderStatus(order) === "delivered" ? "is-complete" : ""}`}
                      key={s}
                    >
                      <span>{i + 1}</span>
                      <span>{stageLabels[s]}</span>
                    </div>
                  );
                })}
                {openMissing > 0 && (
                  <p className="tool-note">
                    {openMissing} open missing-item report(s). Resolve these in
                    Missing Items before dispatch.
                  </p>
                )}
                {picker && next && (
                  <button
                    className="btn btn-primary"
                    disabled={
                      busy || (next === "dispatched" && openMissing > 0)
                    }
                    onClick={() => setConfirmAction(next)}
                  >
                    {stageLabels[next]}
                  </button>
                )}
                {orderStatus(order) === "pending" && (
                  <p className="tool-note">
                    Payment has not been confirmed. This order cannot enter the
                    picking queue.
                  </p>
                )}
                {manager && orderStatus(order) === "pending" && (
                  <button
                    className="btn"
                    onClick={() => setConfirmAction("cancel")}
                  >
                    Cancel unpaid order
                  </button>
                )}
                {!picker && (
                  <p className="tool-note">
                    Your role has read-only access to fulfilment.
                  </p>
                )}
              </section>
              {manager && orderStatus(order) === "shipped" && (
                <section className="tool-detail-group">
                  <h3>Verify customer handover</h3>
                  <Field
                    label={
                      order.delivery_method === "pickup"
                        ? "Customer pickup code"
                        : "Customer delivery code"
                    }
                    hint="Ask the customer for their code after handover."
                  >
                    <input
                      value={code}
                      inputMode="numeric"
                      autoComplete="off"
                      onChange={(e) => setCode(e.target.value.trim())}
                    />
                  </Field>
                  <button
                    className="btn btn-primary"
                    disabled={busy || !code}
                    onClick={() =>
                      act(
                        { action: "verify_delivery", otp: code },
                        "Customer handover verified.",
                      )
                    }
                  >
                    Verify & complete
                  </button>
                </section>
              )}
              {confirmAction && (
                <section className="tool-detail-group">
                  <h3>Confirm action</h3>
                  <p>
                    {confirmAction === "receipt"
                      ? `Send another receipt to ${order.email}?`
                      : confirmAction === "cancel"
                        ? "Cancel this unpaid order?"
                        : `${stageLabels[confirmAction]} for ${order.id}?`}
                  </p>
                  <div className="tool-inline-actions">
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => setConfirmAction(null)}
                    >
                      Go back
                    </button>
                    <button
                      className="btn btn-primary"
                      disabled={busy}
                      onClick={() =>
                        act(
                          confirmAction === "receipt"
                            ? { action: "resend_receipt" }
                            : confirmAction === "cancel"
                              ? { action: "update_status", status: "cancelled" }
                              : {
                                  action: "picker_update",
                                  stage: confirmAction,
                                },
                          confirmAction === "receipt"
                            ? "Receipt queued."
                            : "Order updated.",
                        )
                      }
                    >
                      {busy ? "Applying…" : "Confirm"}
                    </button>
                  </div>
                </section>
              )}
              {report && (
                <section className="tool-detail-group">
                  <h3>Report missing: {report.name}</h3>
                  <Field label="Missing quantity">
                    <input
                      type="number"
                      min={1}
                      max={report.max}
                      step={1}
                      value={report.qty}
                      onChange={(e) =>
                        setReport({ ...report, qty: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="Reason">
                    <textarea
                      value={report.reason}
                      onChange={(e) =>
                        setReport({ ...report, reason: e.target.value })
                      }
                    />
                  </Field>
                  <div className="tool-inline-actions">
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => setReport(null)}
                    >
                      Cancel report
                    </button>
                    <button
                      className="btn btn-primary"
                      disabled={
                        busy ||
                        !report.reason.trim() ||
                        Number(report.qty) < 1 ||
                        Number(report.qty) > Number(report.max) ||
                        !Number.isInteger(Number(report.qty))
                      }
                      onClick={() =>
                        act(
                          {
                            action: "picker_report_missing",
                            items: [
                              {
                                product_id: report.product_id,
                                name: report.name,
                                qty: Number(report.qty),
                                reason: report.reason,
                              },
                            ],
                          },
                          "Missing item reported. Dispatch remains blocked until resolved.",
                        )
                      }
                    >
                      Submit report
                    </button>
                  </div>
                </section>
              )}
            </div>
          </div>
        </ToolDialog>
      )}
    </div>
  );
}
