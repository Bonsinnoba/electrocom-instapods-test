export function catalogPageSize(value) {
  const size = Number(value);
  return Number.isInteger(size) && size > 0 && size <= 100 ? size : 12;
}

export function matchesFeaturedCategory(product, category) {
  if (!category) return true;
  const normalize = value => String(value || '').trim().toLowerCase().replace(/[\s_-]+/g, '-');
  return normalize(product.category) === normalize(category)
    || (product.category_id != null && String(product.category_id) === String(category));
}
