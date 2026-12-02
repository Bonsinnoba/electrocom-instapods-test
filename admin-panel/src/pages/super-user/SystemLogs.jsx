import React, { useCallback, useEffect, useState } from "react";
import {
  adminToolRequest,
  API_BASE_URL,
  getGlobalAccessToken,
} from "../../services/api";
import { csvText, downloadText } from "../../utils/adminTools";
import {
  ToolHeading,
  ToolError,
  ToolSearch,
  ToolLoading,
  ToolEmpty,
  ToolDialog,
  Field,
  Badge,
} from "../../components/tools/ToolUI";
export default function SystemLogs() {
  const [tab, setTab] = useState("logs"),
    [rows, setRows] = useState([]),
    [backups, setBackups] = useState([]),
    [next, setNext] = useState(null),
    [level, setLevel] = useState("all"),
    [query, setQuery] = useState(""),
    [search, setSearch] = useState(""),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [detail, setDetail] = useState(null),
    [download, setDownload] = useState(null),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false);
  const load = useCallback(
    async (cursor = null) => {
      setLoading(true);
      setError("");
      try {
        if (tab === "logs") {
          const d = (
            await adminToolRequest(
              "/super_logs.php?level=" +
                level +
                "&search=" +
                encodeURIComponent(search) +
                (cursor ? "&before=" + cursor : ""),
            )
          ).data;
          setRows((previous) => (cursor ? [...previous, ...d.rows] : d.rows));
          setNext(d.next_cursor);
        } else
          setBackups(
            (await adminToolRequest("/super_backup.php")).data.backups,
          );
      } catch (e) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    },
    [tab, level, search],
  );
  useEffect(() => {
    load();
  }, [load]);
  const saveBackup = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(API_BASE_URL + "/super_backup.php", {
        method: "POST",
        credentials: "include",
        headers: {
          Authorization: "Bearer " + getGlobalAccessToken(),
          "X-App-ID": "admin",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "download",
          file: download.name,
          password,
        }),
      });
      if (!r.ok) {
        const d = await r.json();
        if (r.status === 423)
          window.dispatchEvent(
            new CustomEvent("admin_pin_required", { detail: d }),
          );
        throw Error(d.message || "Unable to download backup.");
      }
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = download.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDownload(null);
      setPassword("");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="tool-workspace">
      <ToolHeading
        eyebrow="Administration"
        title="System operations"
        description="Inspect operational events and retained backup files. Destructive database actions belong in a reviewed operator workflow."
        actions={
          <button className="btn" onClick={() => load()} disabled={loading}>
            Refresh operations
          </button>
        }
      />
      <div className="tool-editor-tabs">
        <button
          className={tab === "logs" ? "active" : ""}
          onClick={() => setTab("logs")}
        >
          Operational logs
        </button>
        <button
          className={tab === "backups" ? "active" : ""}
          onClick={() => setTab("backups")}
        >
          Backup inventory
        </button>
      </div>
      <ToolError message={!download ? error : ""} retry={() => load()} />
      {tab === "logs" ? (
        <>
          <form
            className="tool-toolbar"
            onSubmit={(e) => {
              e.preventDefault();
              setSearch(query);
            }}
          >
            <ToolSearch
              label="Search operational logs"
              value={query}
              onChange={setQuery}
              placeholder="Search message or source"
            />
            <select
              aria-label="Log level"
              value={level}
              onChange={(e) => setLevel(e.target.value)}
            >
              {[
                "all",
                "error",
                "warn",
                "warning",
                "info",
                "ok",
                "success",
                "debug",
              ].map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
            <button className="btn">Apply search</button>
            <button
              type="button"
              className="btn"
              disabled={!rows.length}
              onClick={() =>
                downloadText(
                  "operational-logs.csv",
                  csvText([
                    ["UTC time", "Level", "Source", "Context", "Message"],
                    ...rows.map((r) => [
                      r.ts,
                      r.level,
                      r.source,
                      r.context,
                      r.msg,
                    ]),
                  ]),
                )
              }
            >
              Export loaded rows
            </button>
          </form>
          {loading && !rows.length ? (
            <ToolLoading />
          ) : rows.length ? (
            <div className="tool-panel tool-table-scroll">
              <table className="tool-table">
                <thead>
                  <tr>
                    <th>Time (UTC)</th>
                    <th>Level</th>
                    <th>Source</th>
                    <th>Message</th>
                    <th>Inspect</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>{r.ts}</td>
                      <td>
                        <Badge
                          tone={r.level === "error" ? "warning" : "neutral"}
                        >
                          {r.level}
                        </Badge>
                      </td>
                      <td>{r.source}</td>
                      <td className="tool-log-message">{r.msg}</td>
                      <td>
                        <button className="btn" onClick={() => setDetail(r)}>
                          View event
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            !error && (
              <ToolEmpty title="No matching events">
                Change the source/message search or log level.
              </ToolEmpty>
            )
          )}
          {next && (
            <button
              className="btn"
              disabled={loading}
              onClick={() => load(next)}
            >
              {loading ? "Loading..." : "Load older events"}
            </button>
          )}
          <div className="tool-note">
            100 events per page. Exports contain only loaded rows.
            Credential-like query parameters are redacted. Log deletion controls
            have been retired.
          </div>
        </>
      ) : loading ? (
        <ToolLoading />
      ) : (
        <>
          <div className="tool-note">
            Backups may contain personal data and credentials. Download requires
            your account password. File presence does not prove that a restore
            has been tested.
          </div>
          {backups.length ? (
            <div className="tool-panel tool-table-scroll">
              <table className="tool-table">
                <thead>
                  <tr>
                    <th>File</th>
                    <th>Created (UTC)</th>
                    <th>Size</th>
                    <th>Download</th>
                  </tr>
                </thead>
                <tbody>
                  {backups.map((b) => (
                    <tr key={b.name}>
                      <td>{b.name}</td>
                      <td>{b.date}</td>
                      <td>{(b.size / 1024).toFixed(1)} KB</td>
                      <td>
                        <button
                          className="btn"
                          disabled={b.downloadable === false}
                          onClick={() => {
                            setDownload(b);
                            setPassword("");
                            setError("");
                          }}
                        >
                          Review download
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <ToolEmpty title="No retained backup files">
              An operator can create a database snapshot using the deployment
              CLI.
            </ToolEmpty>
          )}
          <div className="tool-note">
            Backup creation and restoration use deployment tooling. Browser
            restore, deletion and automatic retention controls are retired.
            Existing backup files are retained.
          </div>
        </>
      )}
      {detail && (
        <ToolDialog
          title={"Operational event #" + detail.id}
          onClose={() => setDetail(null)}
        >
          <div className="tool-account-review">
            <p>
              {detail.ts} UTC / {detail.level} / {detail.source}
            </p>
            <p>
              Account: {detail.uid ?? "None"} / IP:{" "}
              {detail.ip || "Not recorded"}
            </p>
            <div className="tool-message-preview">{detail.context}</div>
            <div className="tool-message-preview">{detail.msg}</div>
          </div>
        </ToolDialog>
      )}
      {download && (
        <ToolDialog
          title="Review backup download"
          subtitle={download.name}
          busy={busy}
          onClose={() => {
            if (!busy) setDownload(null);
          }}
          footer={
            <>
              <button
                className="btn"
                disabled={busy}
                onClick={() => setDownload(null)}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={busy || !password}
                onClick={saveBackup}
              >
                {busy ? "Preparing..." : "Download private backup"}
              </button>
            </>
          }
        >
          <div className="tool-account-review">
            <ToolError message={error} />
            <p>
              This file contains a database snapshot. Store it securely and do
              not share it through ordinary messages.
            </p>
            <Field label="Account password">
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                disabled={busy}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          </div>
        </ToolDialog>
      )}
    </div>
  );
}
