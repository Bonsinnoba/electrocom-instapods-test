import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { adminToolRequest } from "../../services/api";
import { formatPrice } from "../../utils/formatPrice";
import {
  ToolHeading,
  ToolSearch,
  ToolError,
  ToolEmpty,
  ToolLoading,
  ToolDialog,
  Field,
  Badge,
  Pagination,
} from "./ToolUI";
const roles = {
  customer: "Customer",
  picker: "Picker",
  marketing: "Marketing",
  accountant: "Accountant",
  store_manager: "Store manager",
  super: "Super administrator",
};
export default function AccountWorkspace({ staff = false }) {
  const { user } = useAuth();
  const [rows, setRows] = useState([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [search, setSearch] = useState(""),
    [status, setStatus] = useState("all"),
    [role, setRole] = useState("all"),
    [page, setPage] = useState(1);
  const [detail, setDetail] = useState(null),
    [review, setReview] = useState(null),
    [value, setValue] = useState(""),
    [reason, setReason] = useState(""),
    [email, setEmail] = useState(""),
    [busy, setBusy] = useState(false),
    [actionError, setActionError] = useState(""),
    [notice, setNotice] = useState("");
  const allowed = staff
    ? user?.role === "super"
    : ["super", "store_manager", "accountant"].includes(user?.role);
  const canModerate = ["super", "store_manager"].includes(user?.role);
  const scope = staff ? "?scope=all" : "";
  const load = useCallback(async () => {
    if (!allowed) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      setRows((await adminToolRequest("/admin_customers.php" + scope)).data);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [allowed, scope]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    setPage(1);
  }, [search, status, role]);
  const filtered = rows.filter(
    (r) =>
      (status === "all" || r.status === status) &&
      (role === "all" || r.role === role) &&
      [r.name, r.email, r.phone]
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const openDetail = async (r) => {
    setDetail({ ...r, loading: true });
    setActionError("");
    try {
      const result = await adminToolRequest(
        "/admin_customers.php" + (staff ? "?scope=all&" : "?") + "id=" + r.id,
      );
      setDetail((current) => (current?.id === r.id ? result.data : current));
    } catch (e) {
      setDetail((current) =>
        current?.id === r.id ? { ...r, failed: true } : current,
      );
      setActionError(e.message);
    }
  };
  const openReview = (r, action) => {
    setReview({ target: r, action });
    setValue(
      action === "set_role"
        ? r.role
        : r.status === "Active"
          ? "Suspended"
          : "Active",
    );
    setReason("");
    setEmail("");
    setActionError("");
  };
  const save = async () => {
    setBusy(true);
    setActionError("");
    try {
      await adminToolRequest("/admin_customers.php", {
        action: review.action,
        id: review.target.id,
        expected_version: Number(review.target.admin_version),
        [review.action === "set_role" ? "role" : "status"]: value,
        reason,
        confirm_email: email,
      });
      setNotice("Account access updated. Refresh sessions revoked.");
      setReview(null);
      setDetail(null);
      await load();
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  };
  if (!allowed)
    return (
      <ToolEmpty title="Access restricted">
        This workspace is available to authorized account administrators.
      </ToolEmpty>
    );
  return (
    <div className="tool-workspace">
      <ToolHeading
        eyebrow={staff ? "Administration" : "Customers"}
        title={staff ? "Accounts & access" : "Customer directory"}
        description={
          staff
            ? "Review staff permissions and account access with a recorded reason."
            : "Customers include staff who have placed orders. Paid value excludes pending, cancelled and simulation orders; it is before refunds."
        }
        actions={
          <button className="btn" disabled={loading} onClick={load}>
            Refresh accounts
          </button>
        }
      />
      {notice && (
        <div className="tool-note" role="status">
          {notice}
        </div>
      )}
      <ToolError message={error} retry={load} />
      <div className="tool-stat-strip">
        <div>
          <small>Accounts loaded</small>
          <strong>{rows.length}</strong>
        </div>
        <div>
          <small>Active</small>
          <strong>{rows.filter((r) => r.status === "Active").length}</strong>
        </div>
        <div>
          <small>Suspended</small>
          <strong>{rows.filter((r) => r.status === "Suspended").length}</strong>
        </div>
        {staff && (
          <div>
            <small>Staff accounts</small>
            <strong>{rows.filter((r) => r.role !== "customer").length}</strong>
          </div>
        )}
      </div>
      <div className="tool-toolbar">
        <ToolSearch
          value={search}
          onChange={setSearch}
          placeholder="Search name, email or phone"
          label="Search accounts"
        />
        <select
          aria-label="Account status filter"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="all">All statuses</option>
          <option>Active</option>
          <option>Suspended</option>
          <option>Purged</option>
          <option>Deleted</option>
        </select>
        {staff && (
          <select
            aria-label="Account role filter"
            value={role}
            onChange={(e) => setRole(e.target.value)}
          >
            <option value="all">All roles</option>
            {Object.entries(roles).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        )}
      </div>
      {loading ? (
        <ToolLoading />
      ) : filtered.length ? (
        <div className="tool-panel">
          <div className="tool-table-scroll">
            <table className="tool-table">
              <thead>
                <tr>
                  <th>Account</th>
                  {staff && <th>Role</th>}
                  <th>Status</th>
                  <th>Orders</th>
                  <th>Paid order value</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice((page - 1) * 20, page * 20).map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.name}</strong>
                      <div>{r.email}</div>
                      <small>{r.phone || "No phone provided"}</small>{!staff && r.role!=="customer" && <Badge>Staff shopper</Badge>}
                    </td>
                    {staff && <td>{roles[r.role] || r.role}</td>}
                    <td>
                      <Badge
                        tone={r.status === "Active" ? "success" : "warning"}
                      >
                        {r.status}
                      </Badge>
                    </td>
                    <td>{r.orders_count}</td>
                    <td>{formatPrice(r.paid_order_value || 0)}</td>
                    <td>
                      <div className="tool-inline-actions">
                        <button className="btn" onClick={() => openDetail(r)}>
                          View account
                        </button>
                        {canModerate && (staff || r.role === "customer") &&
                          Number(r.id) !== Number(user?.id) &&
                          ["Active", "Suspended"].includes(r.status) && (
                            <>
                              <button
                                className="btn"
                                onClick={() => openReview(r, "set_status")}
                              >
                                {r.status === "Active"
                                  ? "Review suspension"
                                  : "Review reactivation"}
                              </button>
                              {staff && (
                                <button
                                  className="btn"
                                  onClick={() => openReview(r, "set_role")}
                                >
                                  Review role
                                </button>
                              )}
                            </>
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
            pageSize={20}
            onChange={setPage}
          />
        </div>
      ) : (
        !error && (
          <ToolEmpty title="No matching accounts">
            Change your search or filters to find an account.
          </ToolEmpty>
        )
      )}
      <div className="tool-note">
        {staff
          ? "Role assignments require super administrator access. Your own account cannot be changed here."
          : "Staff shopping activity appears here too. Staff access changes belong in Staff & access. Managers can moderate customer-only accounts."}{" "}
        Account deletion and personal data erasure require a separate privacy
        review.
      </div>
      {detail && (
        <ToolDialog
          title={detail.name || "Account details"}
          subtitle={detail.email}
          onClose={() => setDetail(null)}
          wide
        >
          <ToolError message={actionError} />
          {detail.loading ? (
            <ToolLoading />
          ) : (
            !detail.failed && (
              <div className="tool-account-detail">
                <div className="tool-stat-strip">
                  <div>
                    <small>Role</small>
                    <strong>{roles[detail.role] || detail.role}</strong>
                  </div>
                  <div>
                    <small>Status</small>
                    <strong>{detail.status}</strong>
                  </div>
                  <div>
                    <small>Paid order value, before refunds</small>
                    <strong>{formatPrice(detail.paid_order_value || 0)}</strong>
                  </div>
                </div>
                <p>{detail.phone || "No phone provided"}</p>
                <p>{detail.address || "No address provided"}</p>
                <h3>Latest orders</h3>
                <p>
                  Up to 50 recent orders. Amounts are the original order totals.
                </p>
                {detail.orders?.length ? (
                  <div className="tool-table-scroll">
                    <table className="tool-table">
                      <thead>
                        <tr>
                          <th>Order</th>
                          <th>Status</th>
                          <th>Original total</th>
                          <th>Created</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.orders.map((o) => (
                          <tr key={o.id}>
                            <td>{o.order_number || "ORD-" + o.id}</td>
                            <td>{o.status}</td>
                            <td>{formatPrice(o.total_amount || 0)}</td>
                            <td>{o.created_at}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <ToolEmpty title="No orders yet">
                    This account has no order records.
                  </ToolEmpty>
                )}
                <h3>Recent access changes</h3>
                {detail.access_history?.length ? (
                  <div className="tool-table-scroll">
                    <table className="tool-table">
                      <thead>
                        <tr>
                          <th>Change</th>
                          <th>Reason</th>
                          <th>Recorded</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.access_history.map((a, i) => (
                          <tr key={i}>
                            <td>
                              {a.previous_value} to {a.new_value}
                              <small> by administrator #{a.actor_id}</small>
                            </td>
                            <td>{a.reason}</td>
                            <td>{a.created_at}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p>No access changes recorded in this workspace.</p>
                )}
              </div>
            )
          )}
        </ToolDialog>
      )}
      {review && (
        <ToolDialog
          title={
            review.action === "set_role"
              ? "Review account role"
              : "Review account status"
          }
          subtitle={review.target.name + " / " + review.target.email}
          busy={busy}
          onClose={() => {
            if (!busy) setReview(null);
          }}
          footer={
            <>
              <button
                className="btn"
                disabled={busy}
                onClick={() => setReview(null)}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={
                  busy ||
                  email !== review.target.email ||
                  reason.trim().length < 8 ||
                  (review.action === "set_role" && value === review.target.role)
                }
                onClick={save}
              >
                {busy ? "Saving access change..." : "Confirm access change"}
              </button>
            </>
          }
        >
          <div className="tool-account-review">
            <ToolError message={actionError} />
            <div className="tool-note">
              Current{" "}
              {review.action === "set_role"
                ? "role: " + (roles[review.target.role] || review.target.role)
                : "status: " + review.target.status}
              . This change takes effect on the server and revokes refresh
              sessions. Order and payment history is retained.
            </div>
            <Field
              label={review.action === "set_role" ? "New role" : "New status"}
            >
              <select
                value={value}
                onChange={(e) => setValue(e.target.value)}
                disabled={busy}
              >
                {review.action === "set_role"
                  ? Object.entries(roles).map(([key, label]) => (
                      <option value={key} key={key}>
                        {label}
                      </option>
                    ))
                  : ["Active", "Suspended"].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
              </select>
            </Field>
            {review.action === "set_role" && (
              <div className="tool-note">
                {value === "super"
                  ? "Super administrators can manage staff access and system operations."
                  : value === "store_manager"
                    ? "Store managers can manage catalog, sales and customer status."
                    : value === "accountant"
                      ? "Accountants can access customer and financial records."
                      : value === "marketing"
                        ? "Marketing staff can manage promotions and campaigns."
                        : value === "picker"
                          ? "Pickers can access assigned fulfilment tools."
                          : "Customers have storefront access only."}
              </div>
            )}
            <Field
              label="Reason for access change"
              hint="8-500 characters. This is stored in the access history."
            >
              <textarea
                value={reason}
                maxLength={500}
                disabled={busy}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <Field
              label="Confirm target email"
              hint={"Type " + review.target.email + " to confirm the account."}
            >
              <input
                autoComplete="off"
                value={email}
                disabled={busy}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
          </div>
        </ToolDialog>
      )}
    </div>
  );
}
