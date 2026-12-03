import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { adminToolRequest } from "../../services/api";
import {
  ToolHeading,
  ToolError,
  ToolLoading,
  ToolEmpty,
  Badge,
} from "../../components/tools/ToolUI";
export default function SuperDashboard() {
  const [data, setData] = useState(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData((await adminToolRequest("/super_dashboard.php")).data);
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
  return (
    <div className="tool-workspace">
      <ToolHeading
        eyebrow="Store operations"
        title="System overview"
        description="A current operational snapshot, with explicit measurements and links to the tools that resolve issues."
        actions={
          <button className="btn" disabled={loading} onClick={load}>
            Refresh system snapshot
          </button>
        }
      />
      <ToolError message={error} retry={load} />
      {loading ? (
        <ToolLoading />
      ) : !data ? (
        <ToolEmpty title="Snapshot unavailable">
          Retry the system overview.
        </ToolEmpty>
      ) : (
        <>
          <div className="tool-note">
            {data.definition}
            <p>Snapshot: {data.as_of}</p>
          </div>
          <div className="tool-stat-strip">
            <div>
              <small>Database</small>
              <strong>
                {data.runtime.database_connected ? "Connected" : "Unavailable"}
              </strong>
            </div>
            <div>
              <small>Application filesystem free</small>
              <strong>
                {data.runtime.filesystem_free_gib ?? "Unknown"} GiB
              </strong>
            </div>
            <div>
              <small>PHP memory for this request</small>
              <strong>{data.runtime.php_request_memory_mib} MiB</strong>
            </div>
          </div>
          <div className="tool-actions">
            <Link className="btn" to="/super/logs">
              Logs and backup inventory
            </Link>
            <Link className="btn" to="/reports">
              Financial and staff reports
            </Link>
            <Link className="btn" to="/broadcast">
              Communication operations
            </Link>
          </div>
          <div className="system-overview-grid">
            {[
              ["Orders by current state", data.orders, ["status", "count"]],
              [
                "Accounts by role and state",
                data.accounts,
                ["role", "status", "count"],
              ],
              ["Catalog by visibility", data.catalog, ["status", "count"]],
            ].map(([title, rows, keys]) => (
              <section className="tool-panel" key={title}>
                <h3 className="workflow-panel-title">{title}</h3>
                <div className="tool-table-scroll">
                  <table className="tool-table">
                    <thead>
                      <tr>
                        {keys.map((k) => (
                          <th key={k}>{k}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row, i) => (
                        <tr key={i}>
                          {keys.map((k) => (
                            <td key={k}>{row[k]}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>
          <section className="tool-panel">
            <h3 className="workflow-panel-title">
              Delivery queue — worker outcomes
            </h3>
            <div className="tool-table-scroll">
              <table className="tool-table">
                <thead>
                  <tr>
                    <th>Channel</th>
                    <th>Worker status</th>
                    <th>Jobs</th>
                    <th>Last processing time (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  {data.queue.map((row, i) => (
                    <tr key={i}>
                      <td>{row.type}</td>
                      <td>
                        <Badge>{row.status}</Badge>
                      </td>
                      <td>{row.count}</td>
                      <td>
                        {row.last_processed || "No processing time recorded"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <div className="tool-note">
            Email credentials:{" "}
            {data.channels.email ? "present" : "not configured"}. SMS
            credentials: {data.channels.sms ? "present" : "not configured"}.
            In-app notices are written directly to eligible inboxes. Credential
            presence is not a provider connection or delivery test. Runtime: PHP{" "}
            {data.runtime.php_version}.
          </div>
        </>
      )}
    </div>
  );
}
