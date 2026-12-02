import React, { useEffect, useState } from "react";
import AccountWorkspace from "../../components/tools/AccountWorkspace";
import {
  ToolHeading,
  ToolError,
  ToolLoading,
  ToolEmpty,
} from "../../components/tools/ToolUI";
import { adminToolRequest, API_BASE_URL } from "../../services/api";
export default function AdminControl() {
  const [tab, setTab] = useState("accounts"),
    [archives, setArchives] = useState([]),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [download, setDownload] = useState("");
  useEffect(() => {
    if (tab !== "archives") return;
    let active = true;
    setLoading(true);
    setError("");
    adminToolRequest("/admin_reports_list.php")
      .then((r) => {
        if (active) setArchives(r.data);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tab]);
  const prepare = async (file) => {
    setError("");
    setDownload("");
    try {
      const r = await adminToolRequest("/generate_report_token.php", {});
      setDownload(
        API_BASE_URL +
          "/admin_staff_report.php?" +
          (file ? "file=" + encodeURIComponent(file) + "&" : "") +
          "dl_token=" +
          encodeURIComponent(r.dl_token),
      );
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <div className="tool-workspace">
      <div className="tool-editor-tabs">
        <button
          className={tab === "accounts" ? "active" : ""}
          onClick={() => setTab("accounts")}
        >
          Accounts & access
        </button>
        <button
          className={tab === "archives" ? "active" : ""}
          onClick={() => setTab("archives")}
        >
          Archived reports
        </button>
      </div>
      {tab === "accounts" ? (
        <AccountWorkspace staff />
      ) : (
        <>
          <ToolHeading
            eyebrow="Administration"
            title="Staff report archive"
            description="Download existing reports or prepare the current report. Download links expire after 90 seconds."
            actions={
              <button className="btn" onClick={() => prepare("")}>
                Prepare current report
              </button>
            }
          />
          <ToolError message={error} />
          {download && (
            <div className="tool-note" role="status">
              <a href={download} target="_blank" rel="noreferrer">
                Download prepared report
              </a>
            </div>
          )}
          {loading ? (
            <ToolLoading />
          ) : archives.length ? (
            <div className="tool-panel tool-table-scroll">
              <table className="tool-table">
                <thead>
                  <tr>
                    <th>Report</th>
                    <th>Created</th>
                    <th>Size</th>
                    <th>Download</th>
                  </tr>
                </thead>
                <tbody>
                  {archives.map((a) => (
                    <tr key={a.filename}>
                      <td>{a.filename}</td>
                      <td>{a.created_at}</td>
                      <td>{Math.ceil(a.size / 1024)} KB</td>
                      <td>
                        <button
                          className="btn"
                          onClick={() => prepare(a.filename)}
                        >
                          Prepare download
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            !error && (
              <ToolEmpty title="No archived reports">
                Saved staff reports will appear here.
              </ToolEmpty>
            )
          )}
        </>
      )}
    </div>
  );
}
