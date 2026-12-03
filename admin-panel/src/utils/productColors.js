export const variantColor = variant => {
  let attributes = variant?.attributes || {};
  if (typeof attributes === 'string') { try { attributes = JSON.parse(attributes); } catch { return null; } }
  const entry = Object.entries(attributes).find(([key]) => ['color', 'colour'].includes(key.trim().toLowerCase()));
  return typeof entry?.[1] === 'string' && entry[1].trim() ? entry[1].trim() : null;
};
export const productColorOptions = product => {
  const options = (product.variants || []).map(variantColor).filter(Boolean);
  return [...new Map((options.length ? options : product.colors || []).map(color => [color.toLowerCase(), color])).values()];
};
export const productVariantOptions = product => {
  const variants=product?.variants || [];
  return variants.some(variantColor) ? variants.filter(v=>variantColor(v) || Number(v.stock_quantity)>0) : variants;
};
export const firstProductVariant = product => {
  const options=productVariantOptions(product).filter(v=>variantColor(v) || !(product?.variants || []).some(variantColor));
  return options.find(v=>Number(v.stock_quantity)>0) || options[0] || null;
};
export const needsColorVariants = product => {
  const variants = productVariantOptions(product), colored = variants.filter(variantColor);
  return colored.length ? colored.length !== variants.length : productColorOptions(product).length > 1;
};
export const initialProductColor = product => variantColor(firstProductVariant(product)) || (product?.colors?.length === 1 ? product.colors[0] : 'Default');
