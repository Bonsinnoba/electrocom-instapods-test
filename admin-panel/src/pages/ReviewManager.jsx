import React, { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { adminToolRequest, fetchReviewPicture } from "../services/api";
import {
  ToolHeading,
  ToolSearch,
  ToolError,
  ToolLoading,
  ToolEmpty,
  ToolDialog,
  Field,
  Badge,
  Pagination,
} from "../components/tools/ToolUI";
function ReviewPictures({ images }) {
  const [urls, setUrls] = useState([]);
  const [failed, setFailed] = useState(false);
  const ids = (images || []).map(image => image.id).join(',');
  useEffect(() => {
    let active = true; const created = []; setFailed(false); setUrls([]);
    Promise.all(ids.split(',').filter(Boolean).map(async id => { const blob = await fetchReviewPicture(id); const url = URL.createObjectURL(blob); if (active) created.push(url); else URL.revokeObjectURL(url); return url; }))
      .then(values => { if (active) setUrls(values); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; created.forEach(url => URL.revokeObjectURL(url)); };
  }, [ids]);
  return <div>{failed && <p role="alert">Pictures could not be loaded. Reopen this review to retry.</p>}<div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:8,marginTop:12}}>{urls.map((url,i) => <a key={url} href={url} target="_blank" rel="noopener noreferrer" aria-label={`Enlarge review picture ${i+1}`}><img src={url} alt={`Review picture ${i+1}`} style={{width:'100%',height:120,objectFit:'cover',borderRadius:8}} /></a>)}</div></div>;
}
export default function ReviewManager() {
  const { user } = useAuth(),
    canEdit = ["super", "store_manager"].includes(user?.role);
  const [photoReview, setPhotoReview] = useState(null);
  const [data, setData] = useState(null),
    [query, setQuery] = useState(""),
    [visibility, setVisibility] = useState("all"),
    [page, setPage] = useState(1),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [selected, setSelected] = useState(null),
    [reason, setReason] = useState(""),
    [checked, setChecked] = useState(false),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true);
  const generation = useRef(0);
  const load = useCallback(async () => {
    const run = ++generation.current;
    setLoading(true);
    setError("");
    try {
      const result = await adminToolRequest(
        "/admin_reviews.php?" +
          new URLSearchParams({ q: query, visibility, page }),
      );
      if (run === generation.current) setData(result.data);
    } catch (e) {
      if (run === generation.current) setError(e.message);
    } finally {
      if (run === generation.current) setLoading(false);
    }
  }, [query, visibility, page]);
  useEffect(() => {
    const timer = setTimeout(load, 250);
    const requestGeneration = generation;
    return () => {
      clearTimeout(timer);
      requestGeneration.current++;
    };
  }, [load]);
  const moderate = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await adminToolRequest("/admin_reviews.php", {
        action: Number(selected.is_hidden) ? "restore" : "hide",
        id: selected.id,
        expected_version: selected.version,
        reviewed: true,
        reason,
      });
      setSelected(null);
      setNotice(result.message);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="tool-workspace">
      <ToolHeading
        eyebrow="Customer feedback"
        title="Review moderation"
        description="Inspect customer feedback. Hiding a review removes it from the storefront and rating calculation; restoration keeps its original text."
        actions={
          <button className="btn" disabled={loading || busy} onClick={load}>
            Refresh
          </button>
        }
      />
      <ToolError message={error} />
      {notice && (
        <div className="tool-note" role="status">
          {notice}
        </div>
      )}
      <div className="tool-actions">
        <ToolSearch
          value={query}
          onChange={(v) => {
            setQuery(v);
            setPage(1);
          }}
          placeholder="Search customer, product or comment"
        />
        <Field label="Visibility">
          <select
            value={visibility}
            onChange={(e) => {
              setVisibility(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All reviews</option>
            <option value="visible">Visible</option>
            <option value="hidden">Hidden</option>
          </select>
        </Field>
      </div>
      {loading ? (
        <ToolLoading />
      ) : !data?.items?.length ? (
        <ToolEmpty title="No matching reviews">
          Try another search or visibility filter.
        </ToolEmpty>
      ) : (
        <>
          <div className="tool-panel tool-table-scroll">
            <table className="tool-table">
              <thead>
                <tr>
                  <th>Product / customer</th>
                  <th>Rating</th>
                  <th>Feedback</th>
                  <th>Visibility</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.product_name}</strong>
                      <small>
                        {r.user_name} · {r.created_at}
                      </small>
                    </td>
                    <td>{r.rating} / 5</td>
                    <td
                      style={{
                        maxWidth: 420,
                        whiteSpace: "pre-wrap",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {r.comment || "No written comment"}
                      {r.images?.length > 0 && <button className="btn" onClick={() => setPhotoReview(r)}>View {r.images.length} picture{r.images.length === 1 ? '' : 's'}</button>}
                    </td>
                    <td>
                      <Badge tone={Number(r.is_hidden) ? "neutral" : "success"}>
                        {Number(r.is_hidden) ? "Hidden" : "Visible"}
                      </Badge>
                    </td>
                    <td>
                      {canEdit ? (
                        <button
                          className="btn"
                          onClick={() => {
                            setSelected(r);
                            setReason("");
                            setChecked(false);
                            setError("");
                          }}
                        >
                          Review{" "}
                          {Number(r.is_hidden) ? "restoration" : "hiding"}
                        </button>
                      ) : (
                        <span>Read only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={page}
            total={data.total}
            pageSize={25}
            onChange={setPage}
          />
        </>
      )}
      {photoReview && <ToolDialog title="Customer review pictures" onClose={() => setPhotoReview(null)}><p>{photoReview.product_name} · {photoReview.user_name}</p><ReviewPictures images={photoReview.images} /></ToolDialog>}
      {selected && (
        <ToolDialog
          title={Number(selected.is_hidden) ? "Restore review" : "Hide review"}
          onClose={() => !busy && setSelected(null)}
          busy={busy}
          footer={
            <>
              <button
                className="btn"
                disabled={busy}
                onClick={() => setSelected(null)}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={busy || !checked || reason.trim().length < 8}
                onClick={moderate}
              >
                {busy ? "Saving…" : "Confirm moderation"}
              </button>
            </>
          }
        >
          <div className="tool-account-review">
            <strong>
              {selected.product_name} · {selected.rating} / 5
            </strong>
            <div className="tool-message-preview">{selected.comment}</div>
            <ReviewPictures images={selected.images} />
            <p>
              The original review is retained. The backend recalculates the
              public average in the same transaction.
            </p>
            <Field label="Moderation reason">
              <textarea
                value={reason}
                maxLength={1000}
                onChange={(e) => setReason(e.target.value)}
                disabled={busy}
              />
            </Field>
            <label className="tool-check">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
                disabled={busy}
              />
              I reviewed this feedback and its visibility change.
            </label>
            <ToolError message={error} />
          </div>
        </ToolDialog>
      )}
    </div>
  );
}
