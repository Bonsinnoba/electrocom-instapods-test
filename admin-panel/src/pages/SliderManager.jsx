import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, ArrowDown, ImagePlus, Film } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { adminToolRequest, formatImageUrl } from "../services/api";
import {
  ToolHeading,
  ToolError,
  ToolLoading,
  ToolEmpty,
  ToolDialog,
  Field,
  Badge,
} from "../components/tools/ToolUI";
const endpoints = {
  hero: "/admin_slider.php",
  partners: "/admin_partners.php",
};
const video = (url) =>
  /^(?:data:video\/)/i.test(url || "") ||
  /\.(mp4|webm)(?:[?#]|$)/i.test(url || "");
function Preview({ item, kind, compact = false }) {
  const src = item[kind === "hero" ? "image_url" : "logo_url"];
  return (
    <div
      className={
        "media-preview " +
        (kind === "partners" ? "is-logo" : "is-hero") +
        (compact ? " is-compact" : "")
      }
    >
      {src ? (
        video(src) ? (
          <video
            src={formatImageUrl(src)}
            controls={!compact}
            muted
            playsInline
            preload="metadata"
          />
        ) : (
          <img
            src={formatImageUrl(src)}
            alt={
              kind === "partners"
                ? item.name || "Partner logo"
                : item.title || "Hero media"
            }
          />
        )
      ) : (
        <span className="media-placeholder">
          <ImagePlus size={28} />
          Choose {kind === "hero" ? "hero media" : "a logo"}
        </span>
      )}
      {kind === "hero" && src && (
        <div className="media-preview-copy">
          <strong>{item.title || "Your headline"}</strong>
          {item.subtitle && <p>{item.subtitle}</p>}
          {item.button_text && <span>{item.button_text}</span>}
        </div>
      )}
      {src && video(src) && compact && (
        <span className="media-video-label">
          <Film size={13} />
          Video
        </span>
      )}
    </div>
  );
}
function AutomaticPromotions() {
  const [form, setForm] = useState(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [review, setReview] = useState(false),
    [checked, setChecked] = useState(false);
  const load = useCallback(async () => {
    try {
      const d = (
        await adminToolRequest("/flash_sale_banner_settings.php?admin=true")
      ).data;
      setForm(
        Object.fromEntries(
          [
            "is_enabled",
            "flash_sale_enabled",
            "new_arrivals_enabled",
            "popular_enabled",
            "promotion_items_limit",
          ].map((k) => [
            k,
            k === "promotion_items_limit"
              ? Number(d[k])
              : Boolean(Number(d[k])),
          ]),
        ),
      );
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const save = async () => {
    setBusy(true);
    try {
      await adminToolRequest("/flash_sale_banner_settings.php", form);
      setReview(false);
      setNotice("Automatic promotions saved.");
      setError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const switches = [
    ["is_enabled", "Show automatic product promotions"],
    ["flash_sale_enabled", "Include discounted products"],
    ["new_arrivals_enabled", "Include new arrivals"],
    ["popular_enabled", "Include popular products"],
  ];
  return (
    <>
      <ToolError message={error} retry={load} />
      {notice && (
        <div className="tool-note" role="status">
          {notice}
        </div>
      )}
      {!form ? (
        <ToolLoading />
      ) : (
        <div className="tool-panel tool-compose">
          <h3>Automatic product promotions</h3>
          <p>
            Products, prices and discounts come from the catalog. New arrivals
            use the last seven days; popularity follows purchases.
          </p>
          {switches.map(([key, label]) => (
            <label className="tool-check" key={key}>
              <input
                type="checkbox"
                checked={form[key]}
                onChange={(e) =>
                  setForm((f) => ({ ...f, [key]: e.target.checked }))
                }
              />
              {label}
            </label>
          ))}
          <Field label="Maximum promotional products">
            <input
              type="number"
              min="1"
              max="20"
              step="1"
              value={form.promotion_items_limit}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  promotion_items_limit: e.target.value,
                }))
              }
            />
          </Field>
          <button
            className="btn btn-primary"
            onClick={() => {
              setReview(true);
              setChecked(false);
            }}
          >
            Review automatic promotions
          </button>
        </div>
      )}
      {review && (
        <ToolDialog
          title="Review automatic promotions"
          busy={busy}
          onClose={() => !busy && setReview(false)}
          footer={
            <>
              <button
                className="btn"
                disabled={busy}
                onClick={() => setReview(false)}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={busy || !checked}
                onClick={save}
              >
                {busy ? "Saving…" : "Save promotions"}
              </button>
            </>
          }
        >
          <div className="tool-account-review">
            {switches.map(([key, label]) => (
              <p key={key}>
                {label}: <strong>{form[key] ? "Enabled" : "Disabled"}</strong>
              </p>
            ))}
            <p>Maximum products: {form.promotion_items_limit}</p>
            <label className="tool-check">
              <input
                type="checkbox"
                checked={checked}
                disabled={busy}
                onChange={(e) => setChecked(e.target.checked)}
              />
              I reviewed the automatic promotion settings.
            </label>
            <ToolError message={error} />
          </div>
        </ToolDialog>
      )}
    </>
  );
}
export default function SliderManager() {
  const { user } = useAuth(),
    allowed = ["super", "store_manager", "marketing"].includes(user?.role);
  const [tab, setTab] = useState("hero"),
    [collection, setCollection] = useState(null),
    [items, setItems] = useState([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [form, setForm] = useState(null),
    [review, setReview] = useState(null),
    [latest, setLatest] = useState(null),
    [reason, setReason] = useState(""),
    [checked, setChecked] = useState(false),
    [busy, setBusy] = useState(false),
    [reading, setReading] = useState(false);
  const request = useRef(0),
    locked = busy || reading;
  const reordered =
    collection &&
    items.map((x) => x.id).join(",") !==
      collection.items.map((x) => x.id).join(",");
  const load = useCallback(async () => {
    if (!allowed || tab === "automatic") return;
    const id = ++request.current;
    setLoading(true);
    setError("");
    try {
      const data = (await adminToolRequest(endpoints[tab])).data;
      if (id === request.current) {
        setCollection(data);
        setItems(data.items);
      }
    } catch (e) {
      if (id === request.current) setError(e.message);
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [tab, allowed]);
  useEffect(() => {
    setCollection(null);
    setItems([]);
    setNotice("");
    const current = request;
    load();
    return () => {
      current.current++;
    };
  }, [load]);
  const startReview = (body) => {
    setLatest(null);
    setReview({
      ...body,
      operation_key: body.operation_key || crypto.randomUUID(),
    });
    setReason("");
    setChecked(false);
    setError("");
  };
  const edit = (row) => {
    setLatest(null);
    setError("");
    setForm(
      row
        ? {
            ...row,
            is_active: Boolean(Number(row.is_active)),
            expected_version: collection.version,
            operation_key: crypto.randomUUID(),
          }
        : {
            title: "",
            subtitle: "",
            button_text: "Shop now",
            button_link: "/shop",
            image_url: "",
            name: "",
            logo_url: "",
            is_active: false,
            expected_version: collection.version,
            operation_key: crypto.randomUUID(),
          },
    );
  };
  const selectFile = async (file) => {
    if (!file) return;
    const isVideo = file.type.startsWith("video/");
    if (
      (tab === "partners" && isVideo) ||
      ![
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif",
        ...(tab === "hero" ? ["video/mp4", "video/webm"] : []),
      ].includes(file.type)
    ) {
      setError(
        "Choose a JPG, PNG, WebP or GIF image" +
          (tab === "hero" ? ", or an MP4/WebM video." : "."),
      );
      return;
    }
    if (file.size > (isVideo ? 15 : 5) * 1024 * 1024) {
      setError(
        isVideo
          ? "Videos must be at most 15 MB."
          : "Images must be at most 5 MB.",
      );
      return;
    }
    setReading(true);
    setError("");
    try {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("Unable to read this file."));
        reader.readAsDataURL(file);
      });
      setForm((f) => ({
        ...f,
        [tab === "hero" ? "image_url" : "logo_url"]: data,
        file_name: file.name,
      }));
    } catch (e) {
      setError(e.message);
    } finally {
      setReading(false);
    }
  };
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const body = { ...review, reason, reviewed: true };
      delete body.file_name;
      await adminToolRequest(endpoints[tab], body);
      setForm(null);
      setReview(null);
      setNotice(
        review.action === "reorder"
          ? "Display order saved."
          : review.action === "visibility"
            ? review.is_active
              ? "Media published."
              : "Media hidden from the storefront."
            : review.is_active
              ? "Reviewed media published."
              : "Media draft saved.",
      );
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const reviewLatest = async () => {
    setBusy(true);
    try {
      const data = (await adminToolRequest(endpoints[tab])).data;
      const current = data.items.find(
        (item) => Number(item.id) === Number(review.id),
      );
      if (review.id && !current)
        throw new Error(
          "This record is no longer available. Close the editor and refresh the collection.",
        );
      const operation_key = crypto.randomUUID();
      setCollection(data);
      setItems(data.items);
      setLatest(current || { is_collection: true, count: data.items.length });
      setReview((previous) => ({
        ...previous,
        expected_version: data.version,
        operation_key,
      }));
      setForm((previous) =>
        previous
          ? { ...previous, expected_version: data.version, operation_key }
          : previous,
      );
      setChecked(false);
      setError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const move = (index, offset) =>
    setItems((list) => {
      const next = [...list];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      return next;
    });
  if (!allowed)
    return (
      <ToolEmpty title="Access restricted">
        Homepage media requires a manager or marketing role.
      </ToolEmpty>
    );
  return (
    <div className="tool-workspace">
      <ToolHeading
        eyebrow="Storefront content"
        title="Homepage media"
        description="Create clear hero messages and partner logos. Review what will change before publishing."
        actions={
          tab !== "automatic" && (
            <>
              <button
                className="btn"
                disabled={locked || loading}
                onClick={load}
              >
                Refresh
              </button>
              <button
                className="btn btn-primary"
                disabled={locked || loading || !collection || reordered}
                onClick={() => edit(null)}
              >
                {tab === "hero" ? "Add hero slide" : "Add partner logo"}
              </button>
            </>
          )
        }
      />
      <nav className="tool-editor-tabs" aria-label="Homepage media tools">
        {[
          ["hero", "Hero slides"],
          ["partners", "Partner logos"],
          ["automatic", "Automatic promotions"],
        ].map(([id, label]) => (
          <button
            key={id}
            className={tab === id ? "active" : ""}
            disabled={locked || reordered}
            aria-current={tab === id ? "page" : undefined}
            onClick={() => {
              setTab(id);
              setError("");
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      {tab === "automatic" ? (
        <AutomaticPromotions />
      ) : (
        <>
          <ToolError message={error} retry={load} />
          {notice && (
            <div className="tool-note" role="status">
              {notice}
            </div>
          )}
          {reordered && (
            <div className="media-order-notice">
              <p>
                Display order has changed locally. Review and save it to update
                the storefront.
              </p>
              <div className="tool-actions">
                <button
                  className="btn"
                  onClick={() => setItems(collection.items)}
                >
                  Discard order
                </button>
                <button
                  className="btn btn-primary"
                  onClick={() =>
                    startReview({
                      action: "reorder",
                      ids: items.map((x) => x.id),
                      expected_version: collection.version,
                    })
                  }
                >
                  Review display order
                </button>
              </div>
            </div>
          )}
          {loading ? (
            <ToolLoading />
          ) : !collection ? (
            <ToolEmpty title="Media unavailable">
              Retry loading the media collection.
            </ToolEmpty>
          ) : !items.length ? (
            <ToolEmpty
              title={
                tab === "hero" ? "No hero slides yet" : "No partner logos yet"
              }
            >
              Upload media and save a draft to get started.
            </ToolEmpty>
          ) : (
            <div className="media-library">
              {items.map((item, index) => (
                <article className="media-library-item" key={item.id}>
                  <Preview item={item} kind={tab} compact />
                  <div className="media-item-details">
                    <div className="media-item-heading">
                      <h3>
                        {tab === "hero"
                          ? item.title || "Untitled hero slide"
                          : item.name}
                      </h3>
                      <Badge
                        tone={Number(item.is_active) ? "success" : "neutral"}
                      >
                        {Number(item.is_active)
                          ? "Published"
                          : "Draft / hidden"}
                      </Badge>
                    </div>
                    {tab === "hero" && item.subtitle && <p>{item.subtitle}</p>}
                    <small>
                      Position {index + 1}
                      {tab === "hero" && item.button_link
                        ? " · " + item.button_link
                        : ""}
                    </small>
                    <div className="tool-actions">
                      <button
                        className="btn"
                        disabled={!!reordered}
                        onClick={() => edit(item)}
                      >
                        Edit {tab === "hero" ? "slide" : "logo"}
                      </button>
                      <button
                        className="btn"
                        disabled={!!reordered}
                        onClick={() =>
                          startReview({
                            action: "visibility",
                            id: item.id,
                            is_active: !Number(item.is_active),
                            expected_version: collection.version,
                          })
                        }
                      >
                        {Number(item.is_active)
                          ? "Review hiding"
                          : "Review publication"}
                      </button>
                      <button
                        className="btn"
                        aria-label={
                          "Move " + (item.title || item.name || "slide") + " up"
                        }
                        disabled={index === 0}
                        onClick={() => move(index, -1)}
                      >
                        <ArrowUp size={15} />
                      </button>
                      <button
                        className="btn"
                        aria-label={
                          "Move " +
                          (item.title || item.name || "slide") +
                          " down"
                        }
                        disabled={index === items.length - 1}
                        onClick={() => move(index, 1)}
                      >
                        <ArrowDown size={15} />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}
      {form && !review && (
        <ToolDialog
          title={
            form.id
              ? tab === "hero"
                ? "Edit hero slide"
                : "Edit partner logo"
              : tab === "hero"
                ? "Add hero slide"
                : "Add partner logo"
          }
          wide
          busy={locked}
          onClose={() => !locked && setForm(null)}
          footer={
            <>
              <button
                className="btn"
                disabled={locked}
                onClick={() => setForm(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="homepage-media-editor"
                className="btn btn-primary"
                disabled={locked}
              >
                {reading ? "Reading file…" : "Review media"}
              </button>
            </>
          }
        >
          <form
            id="homepage-media-editor"
            className="media-editor"
            onSubmit={(e) => {
              e.preventDefault();
              startReview({ ...form, action: "save" });
            }}
          >
            <div className="media-editor-fields">
              <ToolError message={error} />
              <Field
                label={tab === "hero" ? "Hero media file" : "Partner logo file"}
                hint={
                  tab === "hero"
                    ? "JPG, PNG, WebP or GIF up to 5 MB. MP4/WebM up to 15 MB. Landscape media works best."
                    : "JPG, PNG, WebP or GIF up to 5 MB. Use a clear logo with space around it."
                }
              >
                <input
                  type="file"
                  required={!form[tab === "hero" ? "image_url" : "logo_url"]}
                  accept={
                    tab === "hero"
                      ? "image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"
                      : "image/jpeg,image/png,image/webp,image/gif"
                  }
                  disabled={locked}
                  onChange={(e) => selectFile(e.target.files?.[0])}
                />
              </Field>
              {form.file_name && <small>{form.file_name}</small>}
              {tab === "hero" ? (
                <>
                  <Field label="Headline">
                    <input
                      required
                      value={form.title || ""}
                      maxLength={255}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, title: e.target.value }))
                      }
                    />
                  </Field>
                  <Field label="Supporting text">
                    <textarea
                      rows={3}
                      value={form.subtitle || ""}
                      maxLength={255}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, subtitle: e.target.value }))
                      }
                    />
                  </Field>
                  <div className="tool-form-grid">
                    <Field label="Button text">
                      <input
                        value={form.button_text || ""}
                        maxLength={50}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            button_text: e.target.value,
                          }))
                        }
                      />
                    </Field>
                    <Field
                      label="Button destination"
                      hint="A storefront path such as /shop, or an HTTPS address."
                    >
                      <input
                        value={form.button_link || ""}
                        maxLength={255}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            button_link: e.target.value,
                          }))
                        }
                      />
                    </Field>
                  </div>
                  {form.content_blocks && form.content_blocks !== "[]" && (
                    <div className="tool-note">
                      This slide has legacy custom text blocks. Saving this
                      editor replaces them with the standard headline,
                      supporting text and button shown in the preview.
                      Hide/restore and ordering preserve them.
                    </div>
                  )}
                </>
              ) : (
                <Field label="Partner name">
                  <input
                    value={form.name || ""}
                    required
                    maxLength={255}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, name: e.target.value }))
                    }
                  />
                </Field>
              )}
              <label className="tool-check">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, is_active: e.target.checked }))
                  }
                />
                Publish on the storefront when saved
              </label>
              <p className="media-hint">
                Leave publication off to save a draft. Replaced files are
                retained; no existing media is deleted by this editor.
              </p>
            </div>
            <div className="media-editor-preview">
              <span className="admin-eyebrow">Media preview</span>
              <Preview item={form} kind={tab} />
            </div>
          </form>
        </ToolDialog>
      )}
      {review && (
        <ToolDialog
          title={
            review.action === "reorder"
              ? "Review display order"
              : review.action === "visibility"
                ? review.is_active
                  ? "Review media publication"
                  : "Review hiding media"
                : "Review homepage media"
          }
          wide={review.action === "save"}
          busy={busy}
          onClose={() => !busy && setReview(null)}
          footer={
            <>
              <button
                className="btn"
                disabled={busy}
                onClick={() => setReview(null)}
              >
                {review.action === "save" ? "Back to editing" : "Cancel"}
              </button>
              <button
                className="btn btn-primary"
                disabled={
                  busy ||
                  !checked ||
                  reason.trim().length < 8 ||
                  (review.action === "save" &&
                    !review[tab === "hero" ? "image_url" : "logo_url"])
                }
                onClick={save}
              >
                {busy
                  ? "Saving…"
                  : review.action === "reorder"
                    ? "Save display order"
                    : review.action === "visibility"
                      ? review.is_active
                        ? "Publish media"
                        : "Hide media"
                      : review.is_active
                        ? "Publish reviewed media"
                        : "Save media draft"}
              </button>
            </>
          }
        >
          <div className="tool-account-review">
            {review.action === "save" ? (
              <>
                <Preview item={review} kind={tab} />
                <p>
                  {review.is_active
                    ? "This media will be visible on the storefront."
                    : "This saves a draft; customers will not see it."}
                  {tab === "hero" && review.button_link
                    ? " Button destination: " + review.button_link
                    : ""}
                </p>
                {form?.content_blocks && form.content_blocks !== "[]" && (
                  <div className="tool-note">
                    Legacy custom text blocks will be replaced by the standard
                    slide content.
                  </div>
                )}
              </>
            ) : review.action === "reorder" ? (
              <ol className="media-review-order">
                {items.map((x) => (
                  <li key={x.id}>
                    {x.title || x.name || "Untitled hero slide"}
                  </li>
                ))}
              </ol>
            ) : (
              <p>
                {review.is_active
                  ? "Publish this saved record on the storefront."
                  : "Hide this record from the storefront while retaining its media and content."}
              </p>
            )}
            {latest &&
              (latest.is_collection ? (
                <div className="tool-note">
                  The collection currently contains {latest.count} records. Your
                  new media draft is retained; review it again before saving
                  alongside the latest collection.
                </div>
              ) : (
                <div className="media-current-version">
                  <span className="admin-eyebrow">
                    Current saved version — compare with your retained draft
                  </span>
                  <Preview item={latest} kind={tab} compact />
                  <p>
                    {latest.title || latest.name} ·{" "}
                    {Number(latest.is_active) ? "Published" : "Draft / hidden"}
                  </p>
                  {latest.subtitle && <p>{latest.subtitle}</p>}
                  {latest.button_link && (
                    <p>Destination: {latest.button_link}</p>
                  )}
                </div>
              ))}
            <Field label="Reason for media change">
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
              I reviewed the media, message, destination and storefront effect.
            </label>
            <ToolError message={error} />
            {error.includes("collection changed") &&
              (review.id || review.action === "save") && (
                <button className="btn" disabled={busy} onClick={reviewLatest}>
                  Compare with latest saved version
                </button>
              )}
          </div>
        </ToolDialog>
      )}
    </div>
  );
}
