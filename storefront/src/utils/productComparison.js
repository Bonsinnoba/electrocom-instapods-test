export function comparisonDetails(product, now = Date.now()) {
  const price = Math.max(0, Number(product.price) || 0);
  const discount = Math.max(0, Math.min(100, parseInt(product.discount_percent, 10) || 0));
  const saleActive = discount > 0 && (!product.sale_ends_at || new Date(product.sale_ends_at).getTime() > now);
  const stock = product.stock_quantity === undefined || product.stock_quantity === null || product.stock_quantity === ''
    ? null : Number(product.stock_quantity);
  let rawSpecs = product.specs;
  if (typeof rawSpecs === 'string') {
    try { rawSpecs = JSON.parse(rawSpecs); } catch { rawSpecs = null; }
  }
  const specs = new Map();
  if (rawSpecs && typeof rawSpecs === 'object' && !Array.isArray(rawSpecs)) {
    for (const [label, value] of Object.entries(rawSpecs)) {
      if (value === null || value === undefined || value === '' || typeof value === 'object') continue;
      const name = label.replace(/[_-]/g, ' ').trim();
      if (name) specs.set(name.toLowerCase(), { label: name, value: String(value) });
    }
  }
  return {
    product, price, discount: saleActive ? discount : 0,
    effectivePrice: saleActive ? price * (1 - discount / 100) : price,
    rating: Math.min(5, Math.max(0, Number(product.rating) || 0)),
    stock: Number.isFinite(stock) ? stock : null,
    unavailable: product.status === 'out_of_stock' || (stock !== null && stock <= 0),
    specs,
  };
}

export function comparisonRows(details, formatPrice) {
  const rows = [
    { key: 'price', label: 'Price', values: details.map(item => formatPrice(item.effectivePrice)) },
    { key: 'category', label: 'Category', values: details.map(({ product }) => product.category || '—') },
    { key: 'product_code', label: 'Part number', values: details.map(({ product }) => product.product_code || '—') },
    { key: 'rating', label: 'Customer rating', values: details.map(item => item.rating > 0 ? `${item.rating.toFixed(1)} / 5` : 'Not yet rated') },
    { key: 'stock', label: 'Availability', values: details.map(item => item.unavailable ? 'Out of stock' : item.stock === null ? 'Check availability' : `${item.stock} in stock`) },
    { key: 'discount', label: 'Current offer', values: details.map(item => item.discount ? `${item.discount}% off` : 'No active offer') },
  ];
  const specLabels = new Map();
  details.forEach(item => item.specs.forEach((spec, key) => specLabels.set(key, spec.label)));
  specLabels.forEach((label, key) => rows.push({
    key: `spec:${key}`, label, values: details.map(item => item.specs.get(key)?.value || '—'),
  }));
  return rows.map(row => ({ ...row, different: new Set(row.values.map(value => String(value).toLowerCase())).size > 1 }));
}
