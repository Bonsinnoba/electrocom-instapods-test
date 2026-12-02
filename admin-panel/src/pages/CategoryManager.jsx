import React, { useState, useEffect, useCallback } from "react";
import { Plus, ArrowUp, ArrowDown } from "lucide-react";
import { adminToolRequest } from "../services/api";
import {
  ToolHeading,
  ToolError,
  ToolLoading,
  ToolEmpty,
  ToolSearch,
  ToolDialog,
  Field,
  Badge,
} from "../components/tools/ToolUI";
export default function CategoryManager() {
  const [rows, setRows] = useState([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [query, setQuery] = useState(""),
    [draft, setDraft] = useState(null),
    [busy, setBusy] = useState(false),
    [editError, setEditError] = useState(""),
    [deleting, setDeleting] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows((await adminToolRequest("/admin_categories.php")).data);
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
  const edit = (c) => {
    setDraft(
      c
        ? { ...c, is_active: Number(c.is_active) !== 0 }
        : {
            name: "",
            slug: "",
            description: "",
            icon: "",
            display_order: rows.length + 1,
            is_active: true,
          },
    );
    setEditError("");
    setDeleting(false);
  };
  const save = async () => {
    setBusy(true);
    setEditError("");
    try {
      await adminToolRequest(
        deleting
          ? "/delete_category.php"
          : draft.id
            ? "/update_category.php"
            : "/create_category.php",
        deleting
          ? { id: draft.id }
          : { ...draft, is_active: draft.is_active ? 1 : 0 },
      );
      setDraft(null);
      load();
    } catch (e) {
      setEditError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const move = async (i, offset) => {
    setBusy(true);
    try {
      const next = [...rows];
      [next[i], next[i + offset]] = [next[i + offset], next[i]];
      await adminToolRequest("/admin_categories.php", {
        ordered_ids: next.map((c) => c.id),
      });
      setRows(next);
      setError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="tool-workspace">
      <ToolHeading
        title="Categories"
        description="Organize the shop navigation. Renaming also updates assigned products."
        actions={
          <button className="btn btn-primary" onClick={() => edit(null)}>
            <Plus size={15} /> Add category
          </button>
        }
      />
      <ToolError message={error} retry={load} />
      <ToolSearch
        value={query}
        onChange={setQuery}
        placeholder="Search categories"
      />
      <div className="tool-panel">
        {loading && !rows.length ? (
          <ToolLoading />
        ) : !rows.length ? (
          <ToolEmpty title="No categories yet">
            Add a category before publishing products.
          </ToolEmpty>
        ) : (
          <div className="tool-table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Slug</th>
                  <th>Navigation</th>
                  <th>Order</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c, i) =>
                  !c.name.toLowerCase().includes(query.toLowerCase()) ? null : (
                    <tr key={c.id}>
                      <td>
                        {c.name}
                        <small>{c.description}</small>
                      </td>
                      <td>{c.slug}</td>
                      <td>
                        <Badge
                          tone={Number(c.is_active) ? "success" : "neutral"}
                        >
                          {Number(c.is_active) ? "Visible" : "Hidden"}
                        </Badge>
                      </td>
                      <td>
                        <div className="tool-inline-actions">
                          <button
                            className="btn"
                            aria-label={`Move ${c.name} up`}
                            disabled={busy || !!query || i === 0}
                            onClick={() => move(i, -1)}
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            className="btn"
                            aria-label={`Move ${c.name} down`}
                            disabled={busy || !!query || i === rows.length - 1}
                            onClick={() => move(i, 1)}
                          >
                            <ArrowDown size={13} />
                          </button>
                        </div>
                      </td>
                      <td>
                        <button className="btn" onClick={() => edit(c)}>
                          Edit
                        </button>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {draft && (
        <ToolDialog
          title={
            deleting
              ? "Delete category"
              : draft.id
                ? "Edit category"
                : "Add category"
          }
          busy={busy}
          onClose={() => !busy && setDraft(null)}
          footer={
            <>
              <div>
                {draft.id && !deleting && (
                  <button className="btn" onClick={() => setDeleting(true)}>
                    Delete category
                  </button>
                )}
              </div>
              <div>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    deleting ? setDeleting(false) : setDraft(null)
                  }
                >
                  Cancel
                </button>
                <button
                  className="btn btn-primary"
                  disabled={busy || !draft.name.trim()}
                  onClick={save}
                >
                  {busy
                    ? "Saving…"
                    : deleting
                      ? "Delete category"
                      : "Save category"}
                </button>
              </div>
            </>
          }
        >
          <ToolError message={editError} />
          {deleting ? (
            <p className="tool-note">
              Delete {draft.name}? The server blocks deletion while products use
              this category. You can hide its navigation entry instead.
            </p>
          ) : (
            <div className="tool-form-grid">
              {[
                ["Name", "name"],
                ["Slug (optional)", "slug"],
                ["Icon name", "icon"],
              ].map(([l, k]) => (
                <Field label={l} key={k}>
                  <input
                    value={draft[k] || ""}
                    onChange={(e) =>
                      setDraft({ ...draft, [k]: e.target.value })
                    }
                  />
                </Field>
              ))}
              <Field label="Navigation visibility">
                <select
                  value={draft.is_active ? "1" : "0"}
                  onChange={(e) =>
                    setDraft({ ...draft, is_active: e.target.value === "1" })
                  }
                >
                  <option value="1">Visible</option>
                  <option value="0">Hidden</option>
                </select>
              </Field>
              <Field label="Description">
                <textarea
                  value={draft.description || ""}
                  onChange={(e) =>
                    setDraft({ ...draft, description: e.target.value })
                  }
                />
              </Field>
            </div>
          )}
        </ToolDialog>
      )}
    </div>
  );
}
