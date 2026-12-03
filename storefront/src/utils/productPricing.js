export const variantPricing = (product, variant = null) => {
  const originalCents = Math.max(0, Math.round((Number(product.price) + Number(variant?.price_modifier || 0)) * 100 + 1e-7));
  const original = originalCents / 100;
  const end = product.sale_ends_at ? new Date(product.sale_ends_at.includes('T') ? product.sale_ends_at : product.sale_ends_at.replace(' ', 'T') + 'Z').getTime() : null;
  const discount = Math.min(100, Math.max(0, Number(product.discount_percent) || 0));
  const active = discount > 0 && (end === null || end > Date.now());
  return { original, price: Math.round(originalCents * (active ? 1 - discount / 100 : 1) + 1e-7) / 100, discount: active ? discount : 0 };
};
