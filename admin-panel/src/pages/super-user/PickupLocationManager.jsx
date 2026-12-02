import React, { useCallback, useEffect, useState } from "react";
import { adminToolRequest } from "../../services/api";
import {
  ToolHeading,
  ToolSearch,
  ToolError,
  ToolEmpty,
  ToolLoading,
  ToolDialog,
  Field,
  Badge,
} from "../../components/tools/ToolUI";
const blank = {
  name: "",
  address: "",
  city: "",
  fee: "0",
  latitude: "",
  longitude: "",
  contact_person: "",
  contact_phone: "",
  pickup_instructions: "",
  what_to_bring: "",
  id_requirements: "",
  pickup_deadline_days: 7,
  is_active: true,
};
const fields = [
  ["name", "Location name"],
  ["address", "Street address"],
  ["city", "City"],
  ["fee", "Pickup fee (GHS)"],
  ["latitude", "Latitude"],
  ["longitude", "Longitude"],
  ["contact_person", "Contact person"],
  ["contact_phone", "Contact phone"],
  ["pickup_instructions", "Pickup instructions"],
  ["what_to_bring", "What to bring"],
  ["id_requirements", "ID requirements"],
  ["pickup_deadline_days", "Collection deadline (days)"],
];
export default function PickupLocationManager() {
  const [rows, setRows] = useState(null),
    [query, setQuery] = useState(""),
    [form, setForm] = useState(null),
    [review, setReview] = useState(false),
    [reason, setReason] = useState(""),
    [checked, setChecked] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    try {
      setError("");
      setRows((await adminToolRequest("/admin_pickup_locations.php")).data);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const open = (row) => {
    setForm(
      row
        ? { ...blank, ...row, is_active: Boolean(Number(row.is_active)) }
        : { ...blank, creation_key: crypto.randomUUID() },
    );
    setReview(false);
    setChecked(false);
    setReason("");
    setError("");
  };
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await adminToolRequest("/admin_pickup_locations.php", {
        ...form,
        action: form.id ? "update" : "create",
        expected_version: form.admin_version,
        reviewed: true,
        reason,
      });
      setForm(null);
      setNotice(result.message);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const filtered = rows?.filter((r) =>
    [r.name, r.city, r.address]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <div className="tool-workspace">
      <ToolHeading
        eyebrow="Collection network"
        title="Pickup locations"
        description="Manage collection points and fees. Deactivate unavailable locations to retain their order history."
        actions={
          <>
            <button className="btn" disabled={busy} onClick={load}>
              Refresh
            </button>
            <button className="btn btn-primary" onClick={() => open(null)}>
              Add location
            </button>
          </>
        }
      />
      <ToolError message={error} retry={load} />
      {notice && (
        <div className="tool-note" role="status">
          {notice}
        </div>
      )}
      <ToolSearch
        value={query}
        onChange={setQuery}
        placeholder="Search location, city or address"
      />
      {!rows ? (
        error ? (
          <ToolEmpty title="Locations unavailable">
            Retry loading the location list.
          </ToolEmpty>
        ) : (
          <ToolLoading />
        )
      ) : !filtered.length ? (
        <ToolEmpty title="No matching pickup locations">
          Add a collection point or change your search.
        </ToolEmpty>
      ) : (
        <div className="tool-panel tool-table-scroll">
          <table className="tool-table">
            <thead>
              <tr>
                <th>Collection point</th>
                <th>Fee</th>
                <th>Collection window</th>
                <th>Availability</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.name}</strong>
                    <small>
                      {r.address}
                      {r.city ? ", " + r.city : ""}
                    </small>
                  </td>
                  <td>GHS {Number(r.fee).toFixed(2)}</td>
                  <td>{r.pickup_deadline_days} days</td>
                  <td>
                    <Badge tone={Number(r.is_active) ? "success" : "neutral"}>
                      {Number(r.is_active) ? "Active" : "Inactive"}
                    </Badge>
                  </td>
                  <td>
                    <button className="btn" onClick={() => open(r)}>
                      Edit location
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {form && (
        <ToolDialog
          wide
          title={
            review
              ? "Review pickup location"
              : form.id
                ? "Edit pickup location"
                : "Add pickup location"
          }
          onClose={() => !busy && setForm(null)}
          busy={busy}
          footer={
            <>
              <button
                className="btn"
                disabled={busy}
                onClick={() => (review ? setReview(false) : setForm(null))}
              >
                {review ? "Back to editing" : "Cancel"}
              </button>
              {review ? (
                <button
                  className="btn btn-primary"
                  disabled={busy || !checked || reason.trim().length < 8}
                  onClick={save}
                >
                  {busy ? "Saving…" : "Save reviewed location"}
                </button>
              ) : (
                <button
                  className="btn btn-primary"
                  type="submit"
                  form="pickup-editor"
                >
                  Review changes
                </button>
              )}
            </>
          }
        >
          {review ? (
            <div className="tool-account-review">
              <div className="tool-stat-strip">
                {fields.map(([key, label]) => (
                  <div key={key}>
                    <small>{label}</small>
                    <strong
                      style={{
                        fontSize: 13,
                        whiteSpace: "pre-wrap",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {String(form[key] ?? "") || "Not provided"}
                    </strong>
                  </div>
                ))}
              </div>
              <p>
                Availability:{" "}
                <strong>
                  {form.is_active
                    ? "Active — available for new orders"
                    : "Inactive — hidden from new orders"}
                </strong>
                . Fees apply to new orders; existing paid totals are retained.
              </p>
              <Field label="Reason for location change">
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
                I reviewed the address, fee, instructions and availability.
              </label>
            </div>
          ) : (
            <form
              id="pickup-editor"
              onSubmit={(e) => {
                e.preventDefault();
                setReview(true);
              }}
            >
              <div className="tool-form-grid">
                {fields.map(([key, label]) => (
                  <Field key={key} label={label}>
                    <input
                      value={form[key] ?? ""}
                      disabled={
                        Number(form.order_count || 0) +
                          Number(form.reservation_count || 0) >
                          0 &&
                        [
                          "name",
                          "address",
                          "city",
                          "latitude",
                          "longitude",
                          "pickup_deadline_days",
                        ].includes(key)
                      }
                      required={[
                        "name",
                        "address",
                        "fee",
                        "pickup_deadline_days",
                      ].includes(key)}
                      maxLength={
                        key === "name"
                          ? 150
                          : key === "address"
                            ? 2000
                            : undefined
                      }
                      type={
                        [
                          "fee",
                          "latitude",
                          "longitude",
                          "pickup_deadline_days",
                        ].includes(key)
                          ? "number"
                          : "text"
                      }
                      min={
                        key === "latitude"
                          ? -90
                          : key === "longitude"
                            ? -180
                            : key === "pickup_deadline_days"
                              ? 1
                              : key === "fee"
                                ? 0
                                : undefined
                      }
                      max={
                        key === "latitude"
                          ? 90
                          : key === "longitude"
                            ? 180
                            : key === "pickup_deadline_days"
                              ? 90
                              : key === "fee"
                                ? 99999999
                                : undefined
                      }
                      step={
                        key === "fee"
                          ? "0.01"
                          : ["latitude", "longitude"].includes(key)
                            ? "any"
                            : "1"
                      }
                      onChange={(e) =>
                        setForm((f) => ({ ...f, [key]: e.target.value }))
                      }
                    />
                  </Field>
                ))}
              </div>
              <label className="tool-check">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, is_active: e.target.checked }))
                  }
                />
                Available for new pickup orders
              </label>
              <p>
                Enter decimal coordinates together, or leave both blank.
                Locations with order or reservation history retain their
                identity, map coordinates and deadline. Create a new location
                when moving a collection point. Contact details and instructions
                also affect tracking information for existing orders.
              </p>
            </form>
          )}
          <ToolError message={error} />
        </ToolDialog>
      )}
    </div>
  );
}
