import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { adminToolRequest } from "../services/api";
import {
  ToolHeading,
  ToolError,
  ToolLoading,
  ToolEmpty,
  ToolDialog,
  Field,
  Badge,
} from "../components/tools/ToolUI";
export default function BroadcastManager() {
  const { user } = useAuth();
  const allowed = ["super", "store_manager", "marketing"].includes(user?.role);
  const [options, setOptions] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [review, setReview] = useState(null),
    [checked, setChecked] = useState(false),
    [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    title: "",
    message: "",
    role_targets: ["customer"],
    channels: ["in_app"],
    target: "all",
  });
  const key = "ehub_broadcast_review_" + user?.id;
  const load = useCallback(async () => {
    if (!allowed) return;
    try {
      setError("");
      const data = (await adminToolRequest("/admin_broadcast.php")).data;
      setOptions(data);
      const pending = localStorage.getItem(key);
      if (pending) {
        const found = data.history.find((x) => x.id === pending);
        if (found)
          setNotice(
            found.status === "queued"
              ? "Your last reviewed broadcast has already been submitted. Check its channel status below."
              : "An unfinished preview is retained in recent reviews.",
          );
      }
    } catch (e) {
      setError(e.message);
    }
  }, [key, allowed]);
  useEffect(() => {
    load();
  }, [load]);
  const toggle = (field, value) =>
    setForm((f) => ({
      ...f,
      [field]: f[field].includes(value)
        ? f[field].filter((x) => x !== value)
        : [...f[field], value],
    }));
  const preview = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = (
        await adminToolRequest("/admin_broadcast.php", {
          action: "preview",
          ...form,
        })
      ).data;
      setReview(data);
      setChecked(false);
      localStorage.setItem(key, data.id);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const queue = async () => {
    setBusy(true);
    setError("");
    try {
      const result = (
        await adminToolRequest("/admin_broadcast.php", {
          action: "queue",
          id: review.id,
          reviewed: true,
        })
      ).data;
      setReview({ ...review, ...result });
      setNotice(
        result.delivery_state === "in_app_available"
          ? "In-app notices have been saved to eligible inboxes. Customers use the storefront; staff use the admin workspace."
          : "Any selected in-app notices are available. Email/SMS jobs are queued; provider delivery is not confirmed.",
      );
      localStorage.removeItem(key);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  if (!allowed)
    return (
      <ToolEmpty title="Access restricted">
        Communications require a manager or marketing role.
      </ToolEmpty>
    );
  return (
    <div className="tool-workspace">
      <ToolHeading
        eyebrow="Communications"
        title="Reviewed broadcasts"
        description="Preview eligible active accounts and notification preferences before queueing a campaign."
        actions={
          <button className="btn" onClick={load}>
            Refresh reviews
          </button>
        }
      />
      <ToolError message={!review ? error : ""} retry={load} />
      {notice && (
        <div className="tool-note" role="status">
          {notice}
        </div>
      )}
      {!options ? (
        <ToolLoading />
      ) : (
        <>
          <form className="tool-panel tool-compose" onSubmit={preview}>
            <div className="tool-form-grid">
              <Field label="Broadcast title">
                <input
                  required
                  maxLength={160}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                />
              </Field>
              <Field label="Customer verification filter">
                <select
                  value={form.target}
                  onChange={(e) => setForm({ ...form, target: e.target.value })}
                >
                  <option value="all">All verification levels</option>
                  <option value="verified">Verified customers</option>
                  <option value="standard">Unverified customers</option>
                </select>
              </Field>
            </div>
            <Field
              label="Message"
              hint="Plain text, up to 5,000 characters. Email line breaks are preserved."
            >
              <textarea
                rows={7}
                maxLength={5000}
                required
                value={form.message}
                onChange={(e) => setForm({ ...form, message: e.target.value })}
              />
            </Field>
            <fieldset>
              <legend>Selected channels</legend>
              <div className="tool-inline-actions">
                {["in_app", "email", "sms"].map((c) => (
                  <label className="tool-check" key={c}>
                    <input
                      type="checkbox"
                      disabled={busy || options.channels?.[c] !== true}
                      checked={form.channels.includes(c)}
                      onChange={() => toggle("channels", c)}
                    />
                    {c === "in_app" ? "In-app notification" : c.toUpperCase()}
                    {options.channels?.[c] !== true
                      ? " (provider setup required)"
                      : ""}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>Audience roles</legend>
              <div className="tool-inline-actions">
                {options.roles.map((r) => (
                  <label className="tool-check" key={r}>
                    <input
                      type="checkbox"
                      checked={form.role_targets.includes(r)}
                      onChange={() => toggle("role_targets", r)}
                    />
                    {r.replaceAll("_", " ")}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="tool-note">
              Selecting every role still respects each account's channel preferences. Customer notices appear in the storefront; staff notices appear in the admin workspace. A preview expires after 15 minutes and supports up to 1,000
              matching accounts. Each selected channel honors that account's
              notification preferences. Email and SMS are queued for the
              delivery worker.
            </div>
            <button
              className="btn btn-primary"
              disabled={
                busy || !form.channels.length || !form.role_targets.length
              }
            >
              {busy ? "Preparing preview..." : "Preview audience"}
            </button>
          </form>
          <h3>Recent reviews</h3>
          {options.history.length ? (
            <div className="tool-panel tool-table-scroll">
              <table className="tool-table">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th>Channels</th>
                    <th>Eligible accounts</th>
                    <th>Status</th>
                    <th>Review</th>
                  </tr>
                </thead>
                <tbody>
                  {options.history.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.payload.title}</strong>
                        <small>{r.created_at} UTC</small>
                      </td>
                      <td>{r.payload.channels.join(", ")}</td>
                      <td>{r.summary.eligible_users}</td>
                      <td>
                        <Badge
                          tone={r.status === "queued" ? "success" : "neutral"}
                        >
                          {r.status === "queued"
                            ? r.delivery_state === "in_app_available"
                              ? "In-app available"
                              : "External jobs queued"
                            : r.status}
                        </Badge>
                      </td>
                      <td>
                        <button
                          className="btn"
                          onClick={() => {
                            setReview(r);
                            setChecked(false);
                            setError("");
                          }}
                        >
                          View review
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <ToolEmpty title="No broadcast reviews">
              Preview your first campaign to see its audience.
            </ToolEmpty>
          )}
        </>
      )}
      {review && (
        <ToolDialog
          title="Review broadcast"
          subtitle={review.payload.title}
          onClose={() => {
            if (!busy) setReview(null);
          }}
          busy={busy}
          wide
          footer={
            <>
              <button
                className="btn"
                disabled={busy}
                onClick={() => setReview(null)}
              >
                Close review
              </button>
              {review.status !== "queued" && (
                <button
                  className="btn btn-primary"
                  disabled={busy || !checked}
                  onClick={queue}
                >
                  {busy ? "Queueing..." : "Queue reviewed broadcast"}
                </button>
              )}
            </>
          }
        >
          <div className="tool-account-review">
            <ToolError message={error} />
            <div className="tool-stat-strip">
              {[
                ["Matched accounts", "matched_users"],
                ["Eligible accounts", "eligible_users"],
                ["Skipped accounts", "skipped_users"],
                ["Email jobs", "email"],
                ["SMS jobs", "sms"],
                ["In-app notices", "in_app"],
              ].map(([label, k]) => (
                <div key={k}>
                  <small>{label}</small>
                  <strong>{review.summary[k]}</strong>
                </div>
              ))}
            </div>
            <div className="tool-note">
              {review.summary.in_app_storefront !== undefined ? <p>In-app destination: {review.summary.in_app_storefront} storefront inboxes; {review.summary.in_app_workspace} admin workspace inboxes.</p> : <p>Customer notices appear in storefront inboxes; staff notices appear in admin workspace inboxes.</p>}
              {Object.entries(review.summary.channel_exclusions || {}).filter(([, count]) => count > 0).map(([reason, count]) => <p key={reason}>{({in_app_opted_out: "In-app promotions disabled", email_opted_out: "Email notifications disabled", email_invalid: "Missing or invalid email", sms_opted_out: "SMS notifications disabled", sms_invalid: "Missing or invalid phone"})[reason]}: {count} accounts.</p>)}
              <p>Skipped accounts had no eligible selected channel when this preview was created. All verification levels includes verified and unverified active accounts in the selected roles. It does not override notification preferences. Channel exclusions can overlap.</p>
            </div>
            <div className="tool-message-preview">{review.payload.message}</div>
            <p>
              Roles: {review.payload.role_targets.join(", ")}. Expires{" "}
              {review.expires_at} UTC.
            </p>
            {review.status === "queued" ? (
              <div className="tool-note" role="status">
                Any selected in-app notices are available in eligible accounts.
                Email/SMS, if selected, use the delivery queue. Reopening this
                review will not send anything again.
              </div>
            ) : (
              <label className="tool-check">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={busy}
                  onChange={(e) => setChecked(e.target.checked)}
                />
                I reviewed the message, selected channels and eligible audience.
              </label>
            )}
          </div>
        </ToolDialog>
      )}
    </div>
  );
}
