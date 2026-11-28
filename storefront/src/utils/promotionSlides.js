import { comparisonDetails } from './productComparison.js';

const enabled = (value, fallback = true) => value == null ? fallback : value === true || Number(value) === 1;
const bounded = (value, fallback, max) => Number.isInteger(Number(value)) && Number(value) > 0 && Number(value) <= max ? Number(value) : fallback;
const timestamp = value => new Date(String(value || '').replace(' ', 'T')).getTime() || 0;
const sold = product => Math.max(0, Number(product.sold_last_30_days) || 0);
const lifetime = product => Math.max(0, Number(product.total_sold || product.sold) || 0);
const tie = (a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true });

export function selectPromotionItems(products, settings, now = Date.now()) {
  if (!settings || !enabled(settings.is_enabled) || !enabled(settings.include_promotion_items)) return [];
  const limit = bounded(settings.promotion_items_limit, 5, 20);
  const available = products.filter(product => (product.image || product.image_url)
    && Number(product.stock_quantity) > 0 && (!product.status || product.status === 'active'));
  const days = bounded(settings.new_arrivals_days, 7, 365);
  const threshold = bounded(settings.low_stock_threshold, 5, 10000);
  const groups = [
    { kind: 'flash_sale', enabled: enabled(settings.flash_sale_enabled), items: available.filter(product => comparisonDetails(product, now).discount > 0).sort((a, b) => comparisonDetails(b, now).discount - comparisonDetails(a, now).discount || sold(b) - sold(a) || tie(a,b)), title: 'Limited Time Flash Sale', subtitle: 'Spotlight Deal: {product_name}', cta: 'Shop Deal' },
    { kind: 'new_arrivals', enabled: enabled(settings.new_arrivals_enabled), items: available.filter(product => timestamp(product.created_at) >= now - days * 86400000 && timestamp(product.created_at) <= now).sort((a,b) => timestamp(b.created_at) - timestamp(a.created_at) || tie(a,b)), title: 'Just Arrived', subtitle: '{count} new products added this week', cta: 'Explore New' },
    { kind: 'low_stock', enabled: enabled(settings.low_stock_enabled), items: available.filter(product => Number(product.stock_quantity) < threshold).sort((a,b) => Number(a.stock_quantity) - Number(b.stock_quantity) || sold(b) - sold(a) || tie(a,b)), title: 'Low Stock Alert', subtitle: '{count} items running low', cta: 'Shop Now' },
    { kind: 'popular', enabled: enabled(settings.popular_enabled), items: available.filter(product => sold(product) > 0).sort((a,b) => sold(b) - sold(a) || lifetime(b) - lifetime(a) || tie(a,b)), title: 'Trending Now', subtitle: 'Most popular items based on customer purchases', cta: 'View Popular' },
  ].filter(group => group.enabled && group.items.length);
  const selected = [];
  const seen = new Set();
  // Take the highest-ranked unused product from each enabled group in turn.
  // One group cannot consume every slot, and a product only appears once.
  while (selected.length < limit) {
    let added = false;
    for (const group of groups) {
      const product = group.items.find(item => !seen.has(String(item.id)));
      if (!product) continue;
      seen.add(String(product.id));
      selected.push({ kind: group.kind, product,
        title: product.name,
        eyebrow: settings[`${group.kind}_title`] || group.title,
        subtitle: fillPromotionText(settings[`${group.kind}_subtitle`] || group.subtitle, product, group.items.length, days, now),
        buttonText: settings[`${group.kind}_cta`] || group.cta });
      added = true;
      if (selected.length === limit) break;
    }
    if (!added) break;
  }
  // A generic promotion takes one of the X slots; it is not an extra banner.
  if (enabled(settings.promotion_enabled) && available.length && selected.length < limit) {
    const imageProduct = available.find(product => !seen.has(String(product.id))) || available[0];
    selected.push({ kind: 'promotion', title: settings.promotion_title || 'Store offers',
      subtitle: settings.promotion_subtitle || '', eyebrow: 'From ElectroCom',
      buttonText: settings.promotion_cta || 'Explore the shop', image: imageProduct.image || imageProduct.image_url });
  }
  return selected;
}

function fillPromotionText(template, product, count, days, now) {
  const values = { product_name: product.name, count, days, stock: product.stock_quantity,
    sold: sold(product), discount: comparisonDetails(product, now).discount };
  return String(template).replace(/\{(product_name|count|days|stock|sold|discount)\}/g, (_, key) => String(values[key] ?? ''));
}
