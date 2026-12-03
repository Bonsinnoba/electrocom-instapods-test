import React, { useCallback, useEffect, useRef, useState } from "react";
import { adminToolRequest } from "../services/api";
import { useAuth } from "../context/AuthContext";
import { useNotifications } from "../context/NotificationContext";
import {
  ToolHeading,
  ToolSearch,
  ToolError,
  ToolEmpty,
  ToolLoading,
  Field,
  Badge,
  Pagination,
} from "../components/tools/ToolUI";
export default function SystemNotifications() {
  const { refresh: refreshHeader, error: inboxAccessError } = useNotifications();
  const {user,pinSession}=useAuth();
  const owner=user && pinSession?.state==='unlocked' ? `staff:${user.id}:${user.role}` : null;
  const [storedData, setData] = useState(null),
    [scope, setScope] = useState("inbox"),
    [type, setType] = useState(""),
    [q, setQ] = useState(""),
    [page, setPage] = useState(1),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const data=owner && !inboxAccessError && storedData?.owner===owner ? storedData : null;
  const generation = useRef(0);
  const load = useCallback(async () => {
    const run = ++generation.current;
    if(!owner){setData(null);setLoading(false);return;}
    setLoading(true);
    setData(null);
    try {
      const result = await adminToolRequest(
        "/get_notifications.php?" +
          new URLSearchParams({ admin: "true", scope, type, q, page }),
      );
      if (run === generation.current) {
        setData({...result,owner});
        setError("");
      }
    } catch (e) {
      if (run === generation.current) setError(e.message);
    } finally {
      if (run === generation.current) setLoading(false);
    }
  }, [scope, type, q, page, owner]);
  useEffect(() => {
    const ref = generation,
      timer = setTimeout(load, 200);
    return () => {
      clearTimeout(timer);
      ref.current++;
    };
  }, [load]);
  const act = async (action, body) => {
    setBusy(true);
    try {
      const res = await adminToolRequest(
        "/get_notifications.php?action=" + action,
        body,
      );
      setNotice(res.message);
      await load();
      await refreshHeader();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="tool-workspace">
      <ToolHeading
        eyebrow="Your workspace"
        title="Notification inbox"
        description="Your own alerts and announcements. Dismissed notices remain in your archive; operational logs are separate."
        actions={
          <>
            <button className="btn" disabled={busy} onClick={load}>
              Refresh inbox
            </button>
            {scope === "inbox" && data?.data.length > 0 && (
              <button
                className="btn btn-primary"
                disabled={busy}
                onClick={() =>
                  act("mark_all_read", {
                    through_id: Math.max(...data.data.map((n) => Number(n.id))),
                  })
                }
              >
                Mark through this snapshot read
              </button>
            )}
          </>
        }
      />
      <ToolError message={error} retry={load} />
      {notice && (
        <div className="tool-note" role="status">
          {notice}
        </div>
      )}
      <nav className="tool-editor-tabs" aria-label="Notification folders">
        {["inbox", "archived"].map((value) => (
          <button
            key={value}
            aria-current={scope === value ? "page" : undefined}
            onClick={() => {
              setScope(value);
              setPage(1);
            }}
          >
            {value === "inbox" ? "Inbox" : "Dismissed"}
          </button>
        ))}
      </nav>
      <div className="tool-toolbar">
        <ToolSearch
          value={q}
          onChange={(value) => {
            setQ(value);
            setPage(1);
          }}
          placeholder="Search titles and messages"
        />
        <Field label="Alert type">
          <select
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All types</option>
            {["order", "promo", "security", "info", "system"].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {data && <p>{data.meta?.unread_count ?? 0} unread in your inbox.</p>}
      {loading ? (
        <ToolLoading />
      ) : !data?.data.length ? (
        <ToolEmpty title="No matching notifications">
          Change your search or check the other folder.
        </ToolEmpty>
      ) : (
        <>
          <div className="notice-list">
            {data.data.map((n) => (
              <article
                key={n.id}
                className={
                  "notice-item" + (!Number(n.is_read) ? " is-unread" : "")
                }
              >
                <div className="notice-item-heading">
                  <h3>{n.title}</h3>
                  <Badge>{n.type}</Badge>
                  <time>{n.created_at} UTC</time>
                </div>
                <p>{n.message}</p>
                <div className="tool-actions">
                  {!Number(n.is_read) && (
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => act("mark_read", { id: n.id })}
                    >
                      Mark read
                    </button>
                  )}
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      act(scope === "archived" ? "restore" : "dismiss", {
                        id: n.id,
                      })
                    }
                  >
                    {scope === "archived"
                      ? "Restore to inbox"
                      : "Dismiss notice"}
                  </button>
                </div>
              </article>
            ))}
          </div>
          <Pagination
            page={page}
            total={data.meta?.total ?? data.data.length}
            pageSize={50}
            onChange={setPage}
          />
        </>
      )}
    </div>
  );
}
