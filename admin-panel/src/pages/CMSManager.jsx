import React, { useCallback, useEffect, useState } from "react";
import { adminToolRequest } from "../services/api";
import { useAuth } from "../context/AuthContext";
import { sanitizeEditorHtml } from "../utils/sanitizeEditorHtml";
import RichTextEditor from "../components/RichTextEditor";
import {
  ToolHeading,
  ToolError,
  ToolSearch,
  ToolLoading,
  ToolEmpty,
  ToolDialog,
  Field,
  Badge,
} from "../components/tools/ToolUI";
export default function CMSManager() {
  const { user } = useAuth();
  const allowed = ["super", "store_manager"].includes(user?.role);
  const [rows, setRows] = useState([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(null),
    [form, setForm] = useState(null),
    [initial, setInitial] = useState(""),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [review, setReview] = useState(null),
    [confirmed, setConfirmed] = useState(false),
    [notice, setNotice] = useState(""),
    [leaving, setLeaving] = useState(false);
  const dirty = !!form && JSON.stringify(form) !== initial;
  const load = useCallback(async () => {
    if (!allowed) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      setRows((await adminToolRequest("/cms.php")).data);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [allowed]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const before = (e) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [dirty]);
  const assign = (data) => {
    setPage(data);
    const f = {
      id: data.id,
      title: data.draft_title ?? data.title,
      slug: data.draft_slug ?? data.slug,
      content: data.draft_content ?? data.content ?? "",
      expected_version: Number(data.admin_version),
    };
    setForm(f);
    setInitial(JSON.stringify(f));
    setReason("");
    setReview(null);
  };
  const open = async (id) => {
    setBusy(true);
    setError("");
    try {
      assign((await adminToolRequest("/cms.php?id=" + id)).data);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const create = () => {
    const f = { title: "", slug: "", content: "" };
    setPage(null);
    setForm(f);
    setInitial("");
    setReason("");
    setError("");
  };
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await adminToolRequest("/cms.php", {
        action: "save_draft",
        ...form,
        reason,
      });
      await open(result.data.id);
      setNotice("Draft saved. Published content has not changed.");
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const act = async () => {
    setBusy(true);
    setError("");
    try {
      await adminToolRequest("/cms.php", {
        action: review.action,
        id: page.id,
        expected_version: Number(page.admin_version),
        reason,
        reviewed: true,
        revision_id: review.id,
      });
      await open(page.id);
      await load();
      setNotice(
        review.action === "publish"
          ? "Reviewed draft published."
          : review.action === "unpublish"
            ? "Custom page unpublished."
            : "Revision copied into the draft for review.",
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    if (dirty) {
      setLeaving(true);
      return;
    }
    setForm(null);
    setPage(null);
    setReview(null);
  };
  if (!allowed)
    return (
      <ToolEmpty title="Access restricted">
        Content editing requires store-manager or super-administrator access.
      </ToolEmpty>
    );
  return (
    <div className="tool-workspace">
      <ToolHeading
        eyebrow="Content"
        title={form ? "Page editor" : "Content pages"}
        description="Save drafts without changing the live site. Publish only after reviewing the saved content."
        actions={
          form ? (
            <button className="btn" disabled={busy} onClick={close}>
              Back to pages
            </button>
          ) : (
            <>
              <button className="btn" onClick={load}>
                Refresh pages
              </button>
              <button className="btn btn-primary" onClick={create}>
                New page
              </button>
            </>
          )
        }
      />
      <ToolError
        message={!review ? error : ""}
        retry={!form ? load : undefined}
      />
      {notice && (
        <div className="tool-note" role="status">
          {notice}
        </div>
      )}
      {form ? (
        <>
          <div className="tool-panel tool-compose">
            <div className="tool-form-grid">
              <Field label="Page title">
                <input
                  maxLength={200}
                  value={form.title}
                  disabled={busy}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                />
              </Field>
              <Field
                label="Page URL slug"
                hint={
                  page?.protected || Number(page?.is_published)
                    ? "Published and policy URLs stay permanent."
                    : "Lowercase letters, numbers and hyphens."
                }
              >
                <input
                  value={form.slug}
                  disabled={
                    busy || page?.protected || !!Number(page?.is_published)
                  }
                  maxLength={100}
                  onChange={(e) => setForm({ ...form, slug: e.target.value })}
                />
              </Field>
            </div>
            <Field label="Page content">
              <RichTextEditor
                value={form.content}
                onChange={(content) => setForm((f) => ({ ...f, content }))}
                readOnly={busy}
                modules={{
                  toolbar: [
                    [{ header: [2, 3, false] }],
                    ["bold", "italic", "underline", "blockquote"],
                    [{ list: "ordered" }, { list: "bullet" }],
                    ["link", "image"],
                    ["clean"],
                  ],
                }}
              />
            </Field>
            <Field
              label="Reason for page change"
              hint="8-500 characters. Recorded in revision history."
            >
              <textarea
                value={reason}
                maxLength={500}
                disabled={busy}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <div className="tool-inline-actions">
              <button
                className="btn btn-primary"
                disabled={busy || reason.trim().length < 8 || !dirty}
                onClick={save}
              >
                Save draft
              </button>
              {page?.draft_title !== null && page && (
                <button
                  className="btn"
                  disabled={busy || dirty}
                  onClick={() => {
                    setReview({ action: "publish" });
                    setConfirmed(false);
                    setReason("");
                    setError("");
                  }}
                >
                  Review publication
                </button>
              )}
              {page && !page.protected && !!Number(page.is_published) && (
                <button
                  className="btn"
                  disabled={busy || dirty}
                  onClick={() => {
                    setReview({ action: "unpublish" });
                    setConfirmed(false);
                    setReason("");
                    setError("");
                  }}
                >
                  Review unpublishing
                </button>
              )}
            </div>
            <div className="tool-note">
              {dirty
                ? "Unsaved changes. Save this draft before reviewing publication."
                : page?.draft_title !== null && page
                  ? "Saved draft is ready for review."
                  : "No pending draft."}{" "}
              Scripts, unsafe links and untrusted embeds are removed on the
              server. Page deletion is retired.
            </div>
          </div>
          {page && (
            <>
              <h3>Recent revisions</h3>
              <p>
                A restoration copies prior content into a draft; it never
                publishes automatically.
              </p>
              {page.revisions.length ? (
                <div className="tool-panel tool-table-scroll">
                  <table className="tool-table">
                    <thead>
                      <tr>
                        <th>Action</th>
                        <th>Reason</th>
                        <th>Recorded</th>
                        <th>Restore</th>
                      </tr>
                    </thead>
                    <tbody>
                      {page.revisions.map((r) => (
                        <tr key={r.id}>
                          <td>
                            {r.action}
                            <small>Administrator #{r.actor_id}</small>
                          </td>
                          <td>{r.reason}</td>
                          <td>{r.created_at} UTC</td>
                          <td>
                            <button
                              className="btn"
                              disabled={
                                busy || dirty || r.can_restore === false
                              }
                              onClick={() => {
                                setReview({
                                  action: "restore_draft",
                                  id: r.id,
                                });
                                setConfirmed(false);
                                setReason("");
                                setError("");
                              }}
                            >
                              Review restoration
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <ToolEmpty title="No revision history">
                  Future changes will be recorded here.
                </ToolEmpty>
              )}
            </>
          )}
        </>
      ) : loading ? (
        <ToolLoading />
      ) : (
        <>
          <ToolSearch
            label="Search pages"
            value={search}
            onChange={setSearch}
            placeholder="Search page title or URL"
          />
          {rows.filter((r) =>
            (r.title + " " + r.slug + " " + r.draft_title)
              .toLowerCase()
              .includes(search.toLowerCase()),
          ).length ? (
            <div className="tool-panel tool-table-scroll">
              <table className="tool-table">
                <thead>
                  <tr>
                    <th>Page</th>
                    <th>Public URL</th>
                    <th>Live state</th>
                    <th>Draft</th>
                    <th>Edit</th>
                  </tr>
                </thead>
                <tbody>
                  {rows
                    .filter((r) =>
                      (r.title + " " + r.slug + " " + r.draft_title)
                        .toLowerCase()
                        .includes(search.toLowerCase()),
                    )
                    .map((r) => (
                      <tr key={r.id}>
                        <td>
                          <strong>{r.draft_title ?? r.title}</strong>
                          {r.protected && <small>Protected policy page</small>}
                        </td>
                        <td>/p/{r.slug}</td>
                        <td>
                          <Badge
                            tone={
                              Number(r.is_published) ? "success" : "neutral"
                            }
                          >
                            {Number(r.is_published)
                              ? "Published"
                              : "Not published"}
                          </Badge>
                        </td>
                        <td>
                          {r.draft_title !== null ? "Pending draft" : "None"}
                        </td>
                        <td>
                          <button
                            className="btn"
                            disabled={busy}
                            onClick={() => open(r.id)}
                          >
                            Edit page
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : (
            !error && (
              <ToolEmpty title="No matching pages">
                Create a draft or change the search.
              </ToolEmpty>
            )
          )}
        </>
      )}
      {review && (
        <ToolDialog
          title={
            review.action === "publish"
              ? "Review publication"
              : review.action === "unpublish"
                ? "Review unpublishing"
                : "Review draft restoration"
          }
          subtitle={page.title}
          wide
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
                disabled={busy || !confirmed || reason.trim().length < 8}
                onClick={act}
              >
                {busy
                  ? "Applying..."
                  : review.action === "publish"
                    ? "Publish reviewed draft"
                    : review.action === "unpublish"
                      ? "Unpublish reviewed page"
                      : "Restore into draft"}
              </button>
            </>
          }
        >
          <div className="tool-account-review">
            <ToolError message={error} />
            {review.action === "publish" ? (
              <>
                <div className="tool-note">
                  Publishing replaces the live content at /p/
                  {page.draft_slug}.
                </div>
                <div
                  className="tool-cms-preview"
                  dangerouslySetInnerHTML={{
                    __html: sanitizeEditorHtml(page.draft_content),
                  }}
                />
              </>
            ) : (
              <div className="tool-note">
                {review.action === "unpublish"
                  ? "This custom page will stop appearing publicly. Its content and history are retained."
                  : "The selected revision will replace the current draft. Review it before publishing."}
              </div>
            )}
            <Field label="Reason for reviewed action">
              <textarea
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={busy}
              />
            </Field>
            <label className="tool-check">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={busy}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              I reviewed the content and effect on the live site.
            </label>
          </div>
        </ToolDialog>
      )}
      {leaving && (
        <ToolDialog
          title="Leave unsaved page changes?"
          onClose={() => setLeaving(false)}
          footer={
            <>
              <button className="btn" onClick={() => setLeaving(false)}>
                Keep editing
              </button>
              <button
                className="btn"
                onClick={() => {
                  setLeaving(false);
                  setForm(null);
                  setPage(null);
                }}
              >
                Discard local changes
              </button>
            </>
          }
        >
          <p>Your saved draft and published page will be retained.</p>
        </ToolDialog>
      )}
    </div>
  );
}
