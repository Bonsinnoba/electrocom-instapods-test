import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { adminToolRequest } from "../services/api";
import {
  ToolHeading,
  ToolError,
  ToolLoading,
  ToolEmpty,
  Badge,
} from "../components/tools/ToolUI";
export default function BroadcastDeliveryAnalytics() {
  const { user } = useAuth();
  const [days, setDays] = useState(30),
    [data, setData] = useState(null),
    [rows, setRows] = useState([]),
    [status, setStatus] = useState("failed"),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const canInspect = ["super", "store_manager"].includes(user?.role);
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const metrics = await adminToolRequest(
        "/admin_delivery_analytics.php?days=" + days,
      );
      setData(metrics.data);
      if (canInspect)
        setRows(
          (
            await adminToolRequest(
              "/admin_notification_queue.php?status=" + status,
            )
          ).data,
        );
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [days, status, canInspect]);
  useEffect(() => {
    load();
  }, [load]);
  return (
    <div className="tool-workspace">
      <ToolHeading
        eyebrow="Communications"
        title="Broadcast queue outcomes"
        description="Sent means the provider accepted the worker request. Recipient delivery and opens are not tracked."
        actions={
          <>
            <select
              aria-label="Reporting period"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              {[7, 30, 90].map((d) => (
                <option key={d} value={d}>
                  Last {d} days
                </option>
              ))}
            </select>
            <button className="btn" onClick={load}>
              Refresh outcomes
            </button>
          </>
        }
      />
      <ToolError message={error} retry={load} />
      {loading ? (
        <ToolLoading />
      ) : (
        data && (
          <>
            <div className="tool-stat-strip">
              <div>
                <small>Queued campaigns</small>
                <strong>{data.campaign_count}</strong>
              </div>
              <div>
                <small>In-app notices created</small>
                <strong>{data.in_app_broadcast_rows}</strong>
              </div>
            </div>
            <div className="tool-panel tool-table-scroll">
              <table className="tool-table">
                <thead>
                  <tr>
                    <th>Channel</th>
                    <th>Pending</th>
                    <th>Sent by worker</th>
                    <th>Failed / unconfirmed</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(data.by_channel).map(([c, s]) => (
                    <tr key={c}>
                      <td>{c.toUpperCase()}</td>
                      <td>{s.pending}</td>
                      <td>{s.sent}</td>
                      <td>{s.failed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="tool-note">
              {user?.role === "marketing"
                ? "Reports include your own reviewed campaigns."
                : "Reports include reviewed campaigns."}{" "}
              Queue counts inspect the latest{" "}
              {data.window_limit.toLocaleString()} jobs within the period.
              {data.truncated
                ? " The scan limit was reached; older jobs are excluded."
                : ""}{" "}
              In-app counts record notification creation, not reading.
            </div>
            {canInspect && (
              <>
                <div className="tool-toolbar">
                  <h3>Delivery job inspection</h3>
                  <select
                    aria-label="Job status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                  >
                    {["failed", "pending", "sent"].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <p>
                  Most recent 200 matching jobs across campaign and
                  transactional notifications. Contact details are masked.
                </p>
                {rows.length ? (
                  <div className="tool-panel tool-table-scroll">
                    <table className="tool-table">
                      <thead>
                        <tr>
                          <th>Job</th>
                          <th>Recipient</th>
                          <th>Subject</th>
                          <th>Status</th>
                          <th>Last outcome</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r) => (
                          <tr key={r.id}>
                            <td>
                              #{r.id}
                              <small>{r.type}</small>
                            </td>
                            <td>{r.recipient}</td>
                            <td>{r.subject}</td>
                            <td>
                              <Badge>{r.status}</Badge>
                              <small>{r.attempts} attempts</small>
                            </td>
                            <td>{r.last_error || "No error recorded"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <ToolEmpty title="No matching delivery jobs">
                    Choose a different status.
                  </ToolEmpty>
                )}
                <div className="tool-note">
                  Bulk retries are retired. Failed or unconfirmed attempts need
                  a provider check before any new campaign is reviewed.
                </div>
              </>
            )}
          </>
        )
      )}
    </div>
  );
}
