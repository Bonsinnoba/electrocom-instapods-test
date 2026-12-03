import React, { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { adminToolRequest, downloadAdminResource } from "../services/api";
import { csvText, downloadText } from "../utils/adminTools";
import {
  ToolHeading,
  ToolError,
  ToolLoading,
  ToolEmpty,
  Field,
  Pagination,
  Badge,
} from "../components/tools/ToolUI";
const today = () => new Date().toISOString().slice(0, 10),
  monthStart = () =>
    new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
export default function AccountantDashboard() {
  const { user } = useAuth(),
    allowed = ["super", "store_manager", "accountant"].includes(user?.role);
  const [kind, setKind] = useState("sales"),
    [range, setRange] = useState({ start: monthStart(), end: today() }),
    [draft, setDraft] = useState({ start: monthStart(), end: today() }),
    [page, setPage] = useState(1),
    [data, setData] = useState(null),
    [archives, setArchives] = useState(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const load = useCallback(async () => {
    if (!allowed) return;
    const run = ++generation.current;
    setLoading(true);
    setData(null);
    try {
      if (kind === "archives") {
        const result = await adminToolRequest("/admin_reports_list.php");
        if (run === generation.current) setArchives(result.data);
      } else {
        const result = await adminToolRequest(
          "/admin_financial_reports.php?" +
            new URLSearchParams({ ...range, kind, page }),
        );
        if (run === generation.current) setData(result.data);
      }
      if (run === generation.current) setError("");
    } catch (e) {
      if (run === generation.current) setError(e.message);
    } finally {
      if (run === generation.current) setLoading(false);
    }
  }, [allowed, range, kind, page]);
  useEffect(() => {
    const ref = generation;
    load();
    return () => {
      ref.current++;
    };
  }, [load]);
  const columns =
    kind === "sales"
      ? [
          ["id", "Order"],
          ["created_at", "Order created (UTC)"],
          ["customer_name", "Customer"],
          ["channel", "Channel"],
          ["status", "Status"],
          ["payment_method", "Payment method"],
          ["total_amount", "Order total (GHS)"],
        ]
      : kind === "refunds"
        ? [
            ["id", "Refund"],
            ["order_id", "Order"],
            ["created_at", "Requested (UTC)"],
            ["processed_at", "Processed (UTC)"],
            ["method", "Method"],
            ["status", "Status"],
            ["amount", "Amount (GHS)"],
          ]
        : kind === "daily"
          ? [
              ["day", "Date (UTC)"],
              ["confirmed_orders", "Confirmed orders"],
              ["order_total", "Order totals (GHS)"],
              ["refund_outflow", "Processed refunds (GHS)"],
            ]
          : [
              ["created_at", "Date (UTC)"],
              ["actor_name", "Staff member"],
              ["actor_role", "Role"],
              ["action", "Audited action"],
              ["entity_type", "Record type"],
              ["entity_id", "Record ID"],
            ];
  const summaryCsv = () => {
    downloadText(
      "electrocom-summary-" + data.start + "-" + data.end + ".csv",
      csvText([
        ["Operational reconciliation summary"],
        ["From (UTC)", data.start],
        ["Through (UTC)", data.end],
        ["Snapshot", data.as_of],
        ["Definition", data.definition],
        ["Metric", "Value"],
        ["Confirmed order count", data.summary.order_count],
        [
          "Confirmed order totals incl. tax/delivery (GHS)",
          data.summary.gross_total,
        ],
        ["POS order totals (GHS)", data.summary.pos_total],
        ["Processed refund count", data.summary.refund_count],
        ["Processed refund outflow (GHS)", data.summary.processed_refunds],
        [
          "Order totals less refund outflow (GHS)",
          data.summary.order_totals_less_refunds,
        ],
      ]),
    );
  };
  const exportPage = () => {
    const items = kind === "daily" ? data.series : data.items;
    downloadText(
      "electrocom-" + kind + "-" + data.start + "-" + data.end + ".csv",
      csvText([
        ["Operational " + kind + " report"],
        ["From (UTC)", data.start],
        ["Through (UTC)", data.end],
        ["Snapshot", data.as_of],
        [
          "Scope",
          kind === "daily"
            ? "All days in selected range"
            : "Page " +
              data.page +
              "; " +
              items.length +
              " rows of " +
              data.total,
        ],
        ["Definition", data.definition],
        [],
        columns.map(([, label]) => label),
        ...items.map((row) =>
          columns.map(([key]) =>
            [
              "total_amount",
              "amount",
              "order_total",
              "refund_outflow",
            ].includes(key)
              ? Number(row[key] || 0)
              : (row[key] ?? ""),
          ),
        ),
      ]),
    );
  };
  const download = async (file) => {
    setBusy(true);
    try {
      await downloadAdminResource(
        "/admin_report_download.php?file=" + encodeURIComponent(file.filename),
        file.filename,
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  if (!allowed)
    return (
      <ToolEmpty title="Reporting access restricted">
        Financial reports require manager or accountant access.
      </ToolEmpty>
    );
  return (
    <div className="tool-workspace">
      <ToolHeading
        eyebrow="Operational reconciliation"
        title="Financial reports"
        description="Inspect dated order totals, refund requests and audited admin actions. Exports state their snapshot and scope."
        actions={
          <button className="btn" disabled={loading} onClick={load}>
            Refresh reports
          </button>
        }
      />
      <ToolError message={error} retry={load} />
      <nav className="tool-editor-tabs" aria-label="Report views">
        {[
          ["sales", "Confirmed orders"],
          ["refunds", "Refund requests"],
          ["daily", "Daily reconciliation"],
          ["activity", "Audited admin actions"],
          ["archives", "Archived staff CSVs"],
        ].map(([value, label]) => (
          <button
            key={value}
            aria-current={kind === value ? "page" : undefined}
            onClick={() => {
              setKind(value);
              setPage(1);
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      {kind !== "archives" && (
        <form
          className="tool-toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            setRange({ ...draft });
            setPage(1);
          }}
        >
          <Field label="From (UTC)">
            <input
              type="date"
              value={draft.start}
              required
              onChange={(e) =>
                setDraft((d) => ({ ...d, start: e.target.value }))
              }
            />
          </Field>
          <Field label="Through (UTC)">
            <input
              type="date"
              value={draft.end}
              required
              onChange={(e) => setDraft((d) => ({ ...d, end: e.target.value }))}
            />
          </Field>
          <button className="btn btn-primary" type="submit">
            Apply date range
          </button>
        </form>
      )}
      {loading ? (
        <ToolLoading />
      ) : kind === "archives" ? (
        <>
          <div className="tool-note">
            Retained operator-generated staff CSVs. Downloads use your current
            staff session and neutralize spreadsheet formulas and
            credential-like log fragments. New activity reports are available in
            the dated audited-actions view.
          </div>
          {!archives?.length ? (
            <ToolEmpty title="No archived staff reports">
              No CSV files have been generated by the operator job.
            </ToolEmpty>
          ) : (
            <div className="tool-panel tool-table-scroll">
              <table className="tool-table">
                <thead>
                  <tr>
                    <th>Archive</th>
                    <th>Archive modified (UTC)</th>
                    <th>Size</th>
                    <th>Download</th>
                  </tr>
                </thead>
                <tbody>
                  {archives.map((file) => (
                    <tr key={file.filename}>
                      <td>{file.filename}</td>
                      <td>{file.created_at}</td>
                      <td>{(Number(file.size) / 1024).toFixed(1)} KiB</td>
                      <td>
                        <button
                          className="btn"
                          disabled={busy}
                          onClick={() => download(file)}
                        >
                          Download CSV
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : !data ? (
        <ToolEmpty title="Report unavailable">
          Retry loading the selected date range.
        </ToolEmpty>
      ) : (
        <>
          <div className="tool-stat-strip">
            {[
              ["Confirmed order totals", data.summary.gross_total],
              ["Processed refund outflows", data.summary.processed_refunds],
              [
                "Order totals less refunds",
                data.summary.order_totals_less_refunds,
              ],
            ].map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <strong>GHS {Number(value).toFixed(2)}</strong>
              </div>
            ))}
          </div>
          <div className="tool-note">
            {data.definition}
            <p>
              Snapshot: {data.as_of}. Confirmed orders:{" "}
              {data.summary.order_count}; processed refunds:{" "}
              {data.summary.refund_count}.
            </p>
          </div>
          <div className="tool-actions">
            <button className="btn" onClick={summaryCsv}>
              Export range summary
            </button>
            <button
              className="btn"
              disabled={!data.items.length}
              onClick={exportPage}
            >
              {kind === "daily"
                ? "Export all daily totals"
                : "Export this page"}
            </button>
          </div>
          {!data.items.length ? (
            <ToolEmpty title="No records in this date range">
              Change the dates or choose another report.
            </ToolEmpty>
          ) : (
            <>
              <div className="tool-panel tool-table-scroll">
                <table className="tool-table">
                  <thead>
                    <tr>
                      {columns.map(([key, label]) => (
                        <th key={key}>{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((row, index) => (
                      <tr key={row.id ?? row.day ?? index}>
                        {columns.map(([key]) => (
                          <td key={key}>
                            {[
                              "total_amount",
                              "amount",
                              "order_total",
                              "refund_outflow",
                            ].includes(key) ? (
                              Number(row[key] || 0).toFixed(2)
                            ) : key === "status" ? (
                              <Badge>{row[key]}</Badge>
                            ) : (
                              String(row[key] ?? "—")
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={page}
                total={data.total}
                pageSize={100}
                onChange={setPage}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
