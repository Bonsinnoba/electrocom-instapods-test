import React, { useCallback, useEffect, useRef, useState } from "react";
import { adminToolRequest, formatImageUrl } from "../services/api";
import {
  ToolHeading,
  ToolSearch,
  ToolError,
  ToolLoading,
  ToolEmpty,
  ToolDialog,
  Badge,
  Pagination,
} from "../components/tools/ToolUI";
export default function AbandonedCartManager() {
  const [state, setState] = useState("inactive"),
    [q, setQ] = useState(""),
    [page, setPage] = useState(1),
    [data, setData] = useState(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [selected, setSelected] = useState(null);
  const generation = useRef(0);
  const load = useCallback(async () => {
    const run = ++generation.current;
    setLoading(true);
    setData(null);
    try {
      const result = await adminToolRequest(
        "/admin_abandoned_carts.php?" + new URLSearchParams({ state, q, page }),
      );
      if (run === generation.current) {
        setData(result.data);
        setError("");
      }
    } catch (e) {
      if (run === generation.current) setError(e.message);
    } finally {
      if (run === generation.current) setLoading(false);
    }
  }, [state, q, page]);
  useEffect(() => {
    const ref = generation,
      timer = setTimeout(load, 200);
    return () => {
      clearTimeout(timer);
      ref.current++;
    };
  }, [load]);
  return (
    <div className="tool-workspace">
      <ToolHeading
        eyebrow="Checkout insight"
        title="Saved customer carts"
        description="Inspect saved carts without treating them as orders or inventing recovered sales. Customer messages use the reviewed broadcast workspace."
        actions={
          <button className="btn" onClick={load}>
            Refresh carts
          </button>
        }
      />
      <ToolError message={error} retry={load} />
      <nav className="tool-editor-tabs" aria-label="Cart activity">
        {[
          ["inactive", "Inactive for 2+ hours"],
          ["active", "Recently active"],
          ["cleared", "Cleared carts"],
        ].map(([value, label]) => (
          <button
            key={value}
            aria-current={state === value ? "page" : undefined}
            onClick={() => {
              setState(value);
              setPage(1);
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      <ToolSearch
        value={q}
        onChange={(v) => {
          setQ(v);
          setPage(1);
        }}
        placeholder="Search customer name or email"
      />
      {data && (
        <div className="tool-note">
          {data.definition} Snapshot: {data.as_of}.
        </div>
      )}
      {loading ? (
        <ToolLoading />
      ) : !data?.items.length ? (
        <ToolEmpty title="No matching saved carts">
          Try another activity view or customer search.
        </ToolEmpty>
      ) : (
        <>
          <div className="tool-panel tool-table-scroll">
            <table className="tool-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Saved activity (UTC)</th>
                  <th>Current estimate</th>
                  <th>Availability</th>
                  <th>Inspect</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((cart) => (
                  <tr key={cart.id}>
                    <td>
                      <strong>{cart.user_name}</strong>
                      <small>{cart.user_email}</small>
                    </td>
                    <td>{cart.last_updated}</td>
                    <td>GHS {Number(cart.estimated_value).toFixed(2)}</td>
                    <td>
                      <Badge
                        tone={cart.unavailable_lines ? "warning" : "neutral"}
                      >
                        {cart.unavailable_lines
                          ? cart.unavailable_lines + " unavailable line(s)"
                          : "Catalog estimate"}
                      </Badge>
                    </td>
                    <td>
                      <button className="btn" onClick={() => setSelected(cart)}>
                        View saved cart
                      </button>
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
      {selected && (
        <ToolDialog
          title={"Saved cart — " + selected.user_name}
          wide
          onClose={() => setSelected(null)}
          footer={
            <button className="btn" onClick={() => setSelected(null)}>
              Close cart
            </button>
          }
        >
          <div className="tool-account-review">
            <p>
              GHS {Number(selected.estimated_value).toFixed(2)} estimated
              available-line value. This is not an order, quote or recovery
              attribution.
            </p>
            {selected.items.length ? (
              selected.items.map((line, index) => (
                <div className="saved-cart-line" key={index}>
                  {line.image_url && (
                    <img src={formatImageUrl(line.image_url)} alt="" />
                  )}
                  <div>
                    <strong>{line.name}</strong>
                    <p>
                      {line.quantity} × GHS {Number(line.unit_price).toFixed(2)}{" "}
                      at current catalog pricing
                    </p>
                    <Badge tone={line.available ? "success" : "warning"}>
                      {line.available ? "Available in catalog" : "Unavailable"}
                    </Badge>
                  </div>
                </div>
              ))
            ) : (
              <ToolEmpty title="Cart cleared">
                Clearing a cart does not establish a purchase.
              </ToolEmpty>
            )}
          </div>
        </ToolDialog>
      )}
    </div>
  );
}
