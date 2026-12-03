import React, { useCallback, useEffect, useRef, useState } from "react";
import { adminToolRequest, downloadAdminResource } from "../services/api";
import { useAuth } from "../context/AuthContext";
import {
  ToolHeading,
  ToolSearch,
  ToolError,
  ToolLoading,
  ToolEmpty,
  ToolDialog,
  Field,
  Badge,
} from "../components/tools/ToolUI";
export default function StaffChat() {
  const { user, pinSession } = useAuth();
  const [people, setPeople] = useState([]),
    [thread, setThread] = useState("global"),
    [cursor, setCursor] = useState(null),
    [data, setData] = useState(null),
    [q, setQ] = useState(""),
    [drafts, setDrafts] = useState({}),
    [reply, setReply] = useState(null),
    [pending, setPending] = useState({}),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [review, setReview] = useState(null),
    [reason, setReason] = useState(""),
    [checked, setChecked] = useState(false);
  const generation = useRef(0);
  const draft = drafts[thread] || {
      message: "",
      attachment_base64: null,
      file_name: "",
    },
    uncertain = pending[thread];
  const recipient = people.find((p) => String(p.id) === thread),
    canSend =
      thread === "global" ||
      (recipient?.status === "Active" &&
        [
          "super",
          "store_manager",
          "marketing",
          "accountant",
          "picker",
        ].includes(recipient?.role));
  const updateDraft = (change) =>
    setDrafts((map) => ({
      ...map,
      [thread]: {
        ...(map[thread] || { message: "", attachment_base64: null }),
        ...change,
      },
    }));
  const directory = useCallback(async () => {
    try {
      setPeople((await adminToolRequest("/admin_chat.php?action=staff")).data);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    directory();
  }, [directory]);
  const load = useCallback(
    async (show = false) => {
      if (pinSession?.state !== "unlocked") return;
      const run = ++generation.current;
      if (show) setLoading(true);
      try {
        const result = await adminToolRequest(
          "/admin_chat.php?" +
            new URLSearchParams({
              action: "history",
              with_user: thread,
              ...(cursor ? { before_id: cursor } : {}),
            }),
        );
        if (run !== generation.current) return;
        setData(result.data);
        setError("");
        if (
          thread !== "global" &&
          !cursor &&
          document.visibilityState === "visible" &&
          result.data.items.length
        )
          adminToolRequest("/admin_chat.php?action=mark_read", {
            with_user: Number(thread),
            through_id: Math.max(...result.data.items.map((m) => Number(m.id))),
          }).catch(() => {});
      } catch (e) {
        if (run === generation.current) setError(e.message);
      } finally {
        if (run === generation.current) setLoading(false);
      }
    },
    [thread, cursor, pinSession?.state],
  );
  useEffect(() => {
    const ref = generation;
    Promise.resolve().then(() => load(true));
    const timer = setInterval(() => {
      if (!cursor && document.visibilityState === "visible") load();
    }, 20000);
    return () => {
      ref.current++;
      clearInterval(timer);
    };
  }, [load, cursor]);
  const choose = (value) => {
    if (busy) return;
    setThread(value);
    setCursor(null);
    setData(null);
    setReply(null);
    setNotice("");
    setError("");
  };
  const send = async () => {
    const body = uncertain || {
      receiver_id: thread,
      message: draft.message,
      attachment_base64: draft.attachment_base64,
      reply_to_id: reply?.id ?? null,
      operation_key: crypto.randomUUID(),
    };
    setPending((map) => ({ ...map, [thread]: body }));
    setBusy(true);
    setError("");
    try {
      await adminToolRequest("/admin_chat.php?action=send", body);
      setPending((map) => ({ ...map, [thread]: null }));
      setDrafts((map) => ({
        ...map,
        [thread]: { message: "", attachment_base64: null, file_name: "" },
      }));
      setReply(null);
      setNotice("Message recorded in this conversation.");
      setCursor(null);
      await load();
    } catch (e) {
      if (e.details?.data?.retryable === false)
        setPending((map) => ({ ...map, [thread]: null }));
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const attach = async (file) => {
    if (!file) return;
    if (
      !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(
        file.type,
      ) ||
      file.size > 5 * 1024 * 1024
    ) {
      setError("Choose a JPG, PNG, GIF or WebP image up to 5 MiB.");
      return;
    }
    setBusy(true);
    try {
      const value = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () =>
          reject(new Error("Unable to read the selected file."));
        reader.readAsDataURL(file);
      });
      updateDraft({ attachment_base64: value, file_name: file.name });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const reviewMessage = (message, action) => {
    setReview({ message, action, operation_key: crypto.randomUUID() });
    setReason("");
    setChecked(false);
    setError("");
  };
  const moderate = async () => {
    setBusy(true);
    try {
      await adminToolRequest("/admin_chat.php?action=" + review.action, {
        message_id: review.message.id,
        is_pinned: !Number(review.message.is_pinned),
        expected_version: review.message.admin_version,
        reason,
        reviewed: true,
        operation_key: review.operation_key,
      });
      setReview(null);
      setNotice("Reviewed message action saved.");
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const image = async (id) => {
    try {
      await downloadAdminResource(
        "/admin_chat.php?action=attachment&message_id=" + id,
        "staff-image",
      );
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <div className="tool-workspace">
      <ToolHeading
        eyebrow="Team communication"
        title="Staff conversations"
        description="Team-channel updates and direct staff conversations. Email/SMS broadcasts use their separate reviewed workspace."
        actions={
          <button
            className="btn"
            disabled={busy}
            onClick={() => {
              directory();
              load(true);
            }}
          >
            Refresh conversations
          </button>
        }
      />
      <ToolError message={error} />
      {notice && (
        <div className="tool-note" role="status">
          {notice}
        </div>
      )}
      <div className="staff-chat-layout">
        <aside className="staff-chat-directory">
          <ToolSearch
            value={q}
            onChange={setQ}
            placeholder="Find a staff member"
          />
          <button
            className={thread === "global" ? "is-selected" : ""}
            disabled={busy}
            onClick={() => choose("global")}
          >
            <strong>Team channel</strong>
            <small>Shared with staff</small>
          </button>
          {people
            .filter((p) => p.name.toLowerCase().includes(q.toLowerCase()))
            .map((person) => (
              <button
                key={person.id}
                className={thread === String(person.id) ? "is-selected" : ""}
                disabled={busy}
                onClick={() => choose(String(person.id))}
              >
                <strong>{person.name}</strong>
                <small>
                  {person.status === "Active"
                    ? person.role
                    : "Inactive account · history only"}
                </small>
              </button>
            ))}
        </aside>
        <section className="staff-chat-conversation">
          <header className="staff-chat-heading">
            <h3>
              {thread === "global"
                ? "Team channel"
                : recipient?.name || "Direct conversation"}
            </h3>
            <div className="tool-actions">
              {cursor && (
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => setCursor(null)}
                >
                  Latest messages
                </button>
              )}
              {data?.next_cursor && (
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => setCursor(data.next_cursor)}
                >
                  Older messages
                </button>
              )}
            </div>
          </header>
          {data?.pinned?.length > 0 && (
            <details className="staff-chat-pinned">
              <summary>Latest {data.pinned.length} pinned team updates</summary>
              {data.pinned.map((m) => (
                <div key={m.id}>
                  <strong>{m.sender_name}</strong>
                  <p>{m.message}</p>
                  {data.can_pin && (
                    <button
                      className="btn"
                      onClick={() => reviewMessage(m, "pin")}
                    >
                      Review unpinning
                    </button>
                  )}
                </div>
              ))}
            </details>
          )}
          <div className="staff-chat-feed" aria-label="Conversation messages">
            {loading ? (
              <ToolLoading />
            ) : !data?.items.length ? (
              <ToolEmpty title="No messages in this view">
                Write a message or choose another conversation.
              </ToolEmpty>
            ) : (
              data.items.map((m) => (
                <article
                  key={m.id}
                  className={
                    "staff-chat-message" +
                    (Number(m.sender_id) === Number(user.id) ? " is-own" : "")
                  }
                >
                  <div className="staff-chat-message-meta">
                    <strong>{m.sender_name || "Former staff member"}</strong>
                    <time>{m.created_at} UTC</time>
                    {Number(m.is_pinned) > 0 && <Badge>Pinned</Badge>}
                  </div>
                  {m.reply && (
                    <blockquote>
                      {m.reply.sender_name}: {m.reply.message}
                    </blockquote>
                  )}
                  <p>{m.message}</p>
                  {m.has_attachment && (
                    <button className="btn" onClick={() => image(m.id)}>
                      Download image
                    </button>
                  )}
                  {!m.deleted_at && (
                    <div className="tool-actions">
                      <button
                        className="btn"
                        disabled={busy || !!uncertain}
                        onClick={() => setReply(m)}
                      >
                        Reply
                      </button>
                      {data.can_pin && (
                        <button
                          className="btn"
                          disabled={busy}
                          onClick={() => reviewMessage(m, "pin")}
                        >
                          {Number(m.is_pinned)
                            ? "Review unpinning"
                            : "Review pinning"}
                        </button>
                      )}
                      {m.can_remove && (
                        <button
                          className="btn"
                          disabled={busy}
                          onClick={() => reviewMessage(m, "remove")}
                        >
                          Review removal
                        </button>
                      )}
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
          <form
            className="staff-chat-compose"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            {uncertain && (
              <div className="tool-note">
                A send is awaiting confirmation. Retry the same message to
                resolve its outcome without posting a duplicate.
              </div>
            )}
            {reply && (
              <div className="staff-chat-reply">
                Replying to {reply.sender_name}: {reply.message.slice(0, 120)}
                <button
                  className="btn"
                  type="button"
                  disabled={busy || !!uncertain}
                  onClick={() => setReply(null)}
                >
                  Cancel reply
                </button>
              </div>
            )}
            <Field label="Message">
              <textarea
                rows={3}
                maxLength={4000}
                value={draft.message}
                disabled={busy || !!uncertain || !canSend}
                onChange={(e) => updateDraft({ message: e.target.value })}
              />
            </Field>
            {draft.attachment_base64 && (
              <div className="staff-chat-attachment">
                <img
                  src={draft.attachment_base64}
                  alt="Selected attachment preview"
                />
                <span>{draft.file_name}</span>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || !!uncertain}
                  onClick={() =>
                    updateDraft({ attachment_base64: null, file_name: "" })
                  }
                >
                  Remove attachment
                </button>
              </div>
            )}
            <div className="staff-chat-compose-actions">
              <Field label="Image attachment">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  disabled={busy || !!uncertain || !canSend}
                  onChange={(e) => attach(e.target.files?.[0])}
                />
              </Field>
              <button
                className="btn btn-primary"
                type="submit"
                disabled={
                  busy ||
                  !canSend ||
                  (!uncertain &&
                    !draft.message.trim() &&
                    !draft.attachment_base64)
                }
              >
                {busy
                  ? "Saving…"
                  : uncertain
                    ? "Retry same send"
                    : "Send message"}
              </button>
            </div>
            {!canSend && (
              <p>
                This account is no longer available for new staff messages.
                Conversation history is retained.
              </p>
            )}
          </form>
        </section>
      </div>
      {review && (
        <ToolDialog
          title={
            review.action === "remove"
              ? "Review message removal"
              : "Review pinned update"
          }
          busy={busy}
          onClose={() => !busy && setReview(null)}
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
                disabled={busy || !checked || reason.trim().length < 8}
                onClick={moderate}
              >
                Save reviewed action
              </button>
            </>
          }
        >
          <div className="tool-account-review">
            <div className="tool-message-preview">{review.message.message}</div>
            <p>
              {review.action === "remove"
                ? "Removal leaves a tombstone and retains the original record and image."
                : "Only the shared team channel supports pinned updates."}
            </p>
            <Field label="Reason for message action">
              <textarea
                value={reason}
                maxLength={1000}
                disabled={busy}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <label className="tool-check">
              <input
                type="checkbox"
                checked={checked}
                disabled={busy}
                onChange={(e) => setChecked(e.target.checked)}
              />
              I reviewed this message action.
            </label>
            <ToolError message={error} />
          </div>
        </ToolDialog>
      )}
    </div>
  );
}
