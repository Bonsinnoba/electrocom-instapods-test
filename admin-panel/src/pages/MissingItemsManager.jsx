import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { adminToolRequest } from "../services/api";
import {
  ToolHeading,
  ToolError,
  ToolSearch,
  ToolLoading,
  ToolEmpty,
  ToolDialog,
  Field,
  Badge,
  Pagination,
} from "../components/tools/ToolUI";
export default function MissingItemsManager() {
  const { user } = useAuth(),
    navigate = useNavigate(),
    manager = ["super", "store_manager"].includes(user?.role);
  const [rows, setRows] = useState([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [query, setQuery] = useState(""),
    [status, setStatus] = useState("open"),
    [page, setPage] = useState(1),
    [selected, setSelected] = useState(null),
    [draft, setDraft] = useState({}),
    [busy, setBusy] = useState(false),
    [editError, setEditError] = useState(""),
    [outcome, setOutcome] = useState(null);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(
        (
          await adminToolRequest(
            "/admin_missing_items.php?status=all&limit=500",
          )
        ).data,
      );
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
  const open = (r) => {
    setSelected(r);
    setDraft({
      action: "resolve_found",
      note: "",
      resolution: r.customer_action || "refund_item",
      found_confirmed: false,
      customer_contact_confirmed: false,
      idempotency_key: crypto.randomUUID(),
    });
    setEditError("");
    setOutcome(null);
  };
  const save = async () => {
    setBusy(true);
    setEditError("");
    try {
      const r = await adminToolRequest("/admin_missing_items.php", {
        id: selected.id,
        ...draft,
      });
      setOutcome({ message: r.message, ...r.data });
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
      [r.id, `ORD-${r.order_id}`, r.product_name, r.reason]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <div className="tool-workspace">
      <ToolHeading
        title="Missing-item resolution"
        description="Keep dispatch blocked until goods are found or the customer's agreed resolution is recorded."
        actions={
          <button className="btn" onClick={load}>
            Refresh reports
          </button>
        }
      />
      <ToolError message={error} retry={load} />
      <div className="tool-toolbar">
        <ToolSearch
          value={query}
          onChange={(v) => {
            setQuery(v);
            setPage(1);
          }}
          placeholder="Search report, order, or product"
        />
        <Field label="Report status">
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="open">Open reports</option>
            <option value="resolved">Resolved reports</option>
            <option value="">All reports</option>
          </select>
        </Field>
      </div>
      <div className="tool-panel">
        {loading && !rows.length ? (
          <ToolLoading />
        ) : !filtered.length ? (
          <ToolEmpty title="No matching reports">
            Missing items reported by pickers will appear here.
          </ToolEmpty>
        ) : (
          <>
            <div className="tool-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Report / order</th>
                    <th>Missing item</th>
                    <th>Reported by</th>
                    <th>Customer choice</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.slice((page - 1) * 25, page * 25).map((r) => (
                    <tr key={r.id}>
                      <td>
                        #{r.id}
                        <small>
                          ORD-{r.order_id} · {r.order_status}
                        </small>
                      </td>
                      <td>
                        {r.qty_missing} × {r.product_name}
                        <small>{r.reason}</small>
                      </td>
                      <td>
                        {r.reported_by_name}
                        <small>{r.created_at}</small>
                      </td>
                      <td>
                        {r.customer_action?.replaceAll("_", " ") ||
                          "Not recorded"}
                        <small>
                          {r.confirmation_status || "No app request"}
                        </small>
                      </td>
                      <td>
                        <Badge
                          tone={r.status === "open" ? "warning" : "success"}
                        >
                          {r.status}
                        </Badge>
                      </td>
                      <td>
                        <button className="btn" onClick={() => open(r)}>
                          {manager && r.status === "open"
                            ? "Review resolution"
                            : "View report"}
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
      {selected && (
        <ToolDialog
          title={`Missing-item report #${selected.id}`}
          subtitle={`ORD-${selected.order_id} · ${selected.qty_missing} × ${selected.product_name}`}
          busy={busy}
          onClose={() => !busy && setSelected(null)}
          footer={
            <>
              <span>Financial payouts require the refund workflow.</span>
              <div>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => setSelected(null)}
                >
                  Close
                </button>
                {manager && selected.status === "open" && !outcome && (
                  <button
                    className="btn btn-primary"
                    disabled={
                      busy ||
                      draft.note.trim().length < 5 ||
                      (draft.action === "resolve_found" &&
                        !draft.found_confirmed) ||
                      (draft.action === "apply_customer_resolution" &&
                        selected.customer_action !== draft.resolution &&
                        !draft.customer_contact_confirmed)
                    }
                    onClick={save}
                  >
                    {busy ? "Recording…" : "Record resolution action"}
                  </button>
                )}
              </div>
            </>
          }
        >
          <ToolError message={editError} />
          <p className="tool-note">
            Picker report: {selected.reason}
            <br />
            Customer choice:{" "}
            {selected.customer_action?.replaceAll("_", " ") || "Not recorded"}
          </p>
          {outcome ? (
            <>
              <p className="tool-note" role="status">
                {outcome.message}
              </p>
              {outcome.refund_required && (
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    setSelected(null);
                    navigate(
                      `/sales?tool=returns&orderId=${outcome.order_id}&refund=1`,
                    );
                  }}
                >
                  Review required refund
                </button>
              )}
            </>
          ) : manager && selected.status === "open" ? (
            <>
              <Field label="Resolution action">
                <select
                  value={draft.action}
                  onChange={(e) =>
                    setDraft({ ...draft, action: e.target.value })
                  }
                >
                  <option value="resolve_found">
                    Original goods found and picked
                  </option>
                  <option value="request_customer_confirmation">
                    Ask customer to choose in the app
                  </option>
                  <option value="apply_customer_resolution">
                    Record agreed missing-item resolution
                  </option>
                </select>
              </Field>
              {draft.action === "resolve_found" && (
                <label className="tool-check">
                  <input
                    type="checkbox"
                    checked={draft.found_confirmed}
                    onChange={(e) =>
                      setDraft({ ...draft, found_confirmed: e.target.checked })
                    }
                  />
                  The original goods have been found and picked. No stock
                  adjustment is needed.
                </label>
              )}
              {draft.action === "request_customer_confirmation" && (
                <p className="tool-note">
                  Creates one app notification asking the customer to choose an
                  item refund, available quantity, or full cancellation.
                  Recording their choice keeps the report open until staff apply
                  it.
                </p>
              )}
              {draft.action === "apply_customer_resolution" && (
                <>
                  <Field label="Agreed resolution">
                    <select
                      value={draft.resolution}
                      onChange={(e) =>
                        setDraft({ ...draft, resolution: e.target.value })
                      }
                    >
                      <option value="refund_item">
                        Remove missing quantity; refund that value
                      </option>
                      <option value="accept_available">
                        Send available quantity; refund missing quantity
                      </option>
                      <option value="cancel_order">
                        Cancel remaining order; refund remaining paid value
                      </option>
                    </select>
                  </Field>
                  <label className="tool-check">
                    <input
                      type="checkbox"
                      checked={draft.customer_contact_confirmed}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          customer_contact_confirmed: e.target.checked,
                        })
                      }
                    />
                    I confirmed this resolution directly with the customer and
                    recorded the discussion below.
                  </label>
                  <p className="tool-note">
                    Missing units are never added to stock. Refund entitlement
                    is recorded without rewriting the original paid order. Cash
                    or gateway payment is issued separately.
                  </p>
                </>
              )}
              <Field label="Resolution / customer discussion note">
                <textarea
                  maxLength={255}
                  value={draft.note}
                  onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                />
              </Field>
            </>
          ) : (
            <p className="tool-note">
              {selected.resolution_note ||
                "Your role has read-only access to this report."}
              <br />
              {selected.resolved_by_name} {selected.resolved_at}
            </p>
          )}
        </ToolDialog>
      )}
    </div>
  );
}
