import React, { useState, useEffect, useCallback } from "react";
import { adminToolRequest } from "../services/api";
import { useAuth } from "../context/AuthContext";
import {
  ToolHeading,
  ToolError,
  ToolSearch,
  ToolLoading,
  ToolDialog,
  Field,
  Pagination,
} from "../components/tools/ToolUI";
import { pickLocation } from "../utils/adminTools";
export default function BulkShelvingTool() {
  const { user } = useAuth();
  const [rows, setRows] = useState([]),
    [selected, setSelected] = useState([]),
    [query, setQuery] = useState(""),
    [page, setPage] = useState(1),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [draft, setDraft] = useState(null),
    [busy, setBusy] = useState(false),
    [editError, setEditError] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(
        (await adminToolRequest("/admin_catalog.php")).data.filter(
          (p) => p.status !== "archived",
        ),
      );
      setSelected([]);
      setError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (["super", "store_manager"].includes(user?.role)) load();
  }, [load, user?.role]);
  if (!["super", "store_manager"].includes(user?.role))
    return <ToolError message="Only inventory managers can change shelving." />;
  const filtered = rows.filter((p) =>
    [p.name, p.product_code, pickLocation(p)]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const save = async () => {
    setBusy(true);
    try {
      await adminToolRequest("/admin_products.php", {
        action: "bulk_shelving",
        product_ids: selected,
        expected_versions: Object.fromEntries(
          rows
            .filter((p) => selected.includes(p.id))
            .map((p) => [p.id, p.version]),
        ),
        ...draft,
      });
      setDraft(null);
      load();
    } catch (e) {
      setEditError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="tool-workspace">
      <ToolHeading
        title="Shelving"
        description="Select products and review their new warehouse location before applying."
        actions={
          <button
            className="btn btn-primary"
            disabled={!selected.length}
            onClick={() => {
              setDraft({ aisle: "", rack: "", bin: "", location: "" });
              setEditError("");
            }}
          >
            Assign location ({selected.length})
          </button>
        }
      />
      <ToolError message={error} retry={load} />
      <ToolSearch
        value={query}
        onChange={(v) => {
          setQuery(v);
          setPage(1);
        }}
        placeholder="Search name, code, or location"
      />
      <div className="tool-panel">
        {loading ? (
          <ToolLoading />
        ) : (
          <>
            <div className="tool-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Select</th>
                    <th>Product</th>
                    <th>Code</th>
                    <th>Current location</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.slice((page - 1) * 25, page * 25).map((p) => (
                    <tr key={p.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${p.name}`}
                          checked={selected.includes(p.id)}
                          onChange={(e) =>
                            setSelected(
                              e.target.checked
                                ? [...selected, p.id]
                                : selected.filter((id) => id !== p.id),
                            )
                          }
                        />
                      </td>
                      <td>{p.name}</td>
                      <td>{p.product_code || "—"}</td>
                      <td>{pickLocation(p)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={page}
              total={filtered.length}
              pageSize={25}
              onChange={setPage}
            />
          </>
        )}
      </div>
      {draft && (
        <ToolDialog
          title="Assign warehouse location"
          subtitle={`${selected.length} selected products`}
          busy={busy}
          onClose={() => !busy && setDraft(null)}
          footer={
            <>
              <span>Existing locations will be replaced.</span>
              <button
                className="btn btn-primary"
                disabled={busy}
                onClick={save}
              >
                {busy ? "Applying…" : "Apply location"}
              </button>
            </>
          }
        >
          <ToolError message={editError} />
          <p className="tool-note">
            Complete aisle, rack, and bin together, or leave all three empty and
            use a location. Leave every field empty to clear these locations.
          </p>
          <div className="tool-form-grid">
            {["aisle", "rack", "bin", "location"].map((k) => (
              <Field label={k[0].toUpperCase() + k.slice(1)} key={k}>
                <input
                  value={draft[k]}
                  onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
                />
              </Field>
            ))}
          </div>
        </ToolDialog>
      )}
    </div>
  );
}
