import { useEffect, useState } from 'react';
import HeroSlider from './HeroSlider';
import { useSettings } from '../hooks/useSettings';
import { comparisonDetails } from '../utils/productComparison';
import { selectPromotionItems } from '../utils/promotionSlides';

export default function StorefrontHero({ products, onProductClick }) {
  const { formatPrice, siteSettings, homepageBoot } = useSettings();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const items = siteSettings.flashSaleBannerEnabled === false ? []
    : selectPromotionItems(products, homepageBoot?.flashSaleBannerSettings, now);
  const promotionalSlides = items.map(item => ({
    ...item, id: `promotion:${item.kind}:${item.product?.id || 'store'}`,
    product: Boolean(item.product), image: item.product?.image || item.product?.image_url || item.image,
    price: item.product ? formatPrice(comparisonDetails(item.product, now).effectivePrice) : undefined,
    onExplore: item.product ? () => onProductClick(item.product) : undefined,
    href: item.product ? undefined : '/shop',
  }));
  return <HeroSlider gallery promotionalSlides={promotionalSlides} />;
}
