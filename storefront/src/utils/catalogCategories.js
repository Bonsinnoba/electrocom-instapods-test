export function getCatalogCategories(products = []) {
  const categories = new Map();
  products.forEach((product) => {
    const name = String(product.category || "").trim();
    if (!name) return;
    const key = name.toLowerCase();
    const entry = categories.get(key) || { name, count: 0 };
    entry.count += 1;
    categories.set(key, entry);
  });
  return [...categories.values()].sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  );
}
