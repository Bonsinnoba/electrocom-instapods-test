import { readStoredJson } from "../utils/browserStorage";
import { useResettablePagination } from "../hooks/useResettablePagination";
import React, { useState, useMemo } from "react";
import ProductCollection from "../components/ProductCollection";
import StorefrontHero from "../components/StorefrontHero";
import TransitionLink from "../components/TransitionLink";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import StoreSidePanel from "../components/StoreSidePanel";
import { useSettings } from "../hooks/useSettings";
import { catalogPageSize, matchesFeaturedCategory } from '../utils/storefrontConfig';

export default function Home({
  products,
  onProductClick,
  searchQuery,
  loading,
}) {
  const { siteSettings } = useSettings();
  const itemsPerPage = catalogPageSize(siteSettings?.defaultItemsPerPage);
  const pageKey = JSON.stringify([searchQuery, itemsPerPage]);
  const [visibleCount, showMore] = useResettablePagination(
    pageKey,
    itemsPerPage,
  );
  const [rankingTime] = useState(() => Date.now());
  const [viewHistory] = useState(() => readStoredJson("ehub_view_history", {}));
  const [recentViews] = useState(() => readStoredJson("ehub_recent_views", []));
  const [categoryAffinity] = useState(() =>
    readStoredJson("ehub_category_affinity", {}),
  );

  const sortedProducts = useMemo(() => {
    if (!products || products.length === 0) return [];

    const recentSet = new Set(recentViews);
    const maxPrice = Math.max(
      ...products.map((p) => parseFloat(p.price) || 0),
      1,
    );
    const now = rankingTime;
    const maxAge = Math.max(
      ...products.map((p) => {
        const created = new Date(p.created_at || p.created_at || 0).getTime();
        return now - created;
      }),
      1,
    );

    return [...products]
      .map((p, idx) => {
        const views = Number(viewHistory[p.id] || 0);
        const categoryKey = String(p.category || "uncategorized").toLowerCase();
        const affinity = Number(categoryAffinity[categoryKey] || 0);
        const rating = Math.min(5, Math.max(0, parseFloat(p.rating) || 0));
        const stock = Number(p.stock_quantity || 0);
        const popularity = Number(p.total_sold || p.sold || 0);
        const priceNorm = (parseFloat(p.price) || 0) / maxPrice;
        const recentlyViewedBoost = recentSet.has(p.id) ? -2 : 0;

        // Calculate new arrival score (higher for newer products)
        const created = new Date(p.created_at || p.created_at || 0).getTime();
        const age = now - created;
        const newnessScore = (1 - age / maxAge) * 10; // Significant weight for new arrivals

        const score =
          newnessScore + // Prioritize new arrivals
          views * 2 + // Reduced weight for views
          affinity * 1.5 + // Reduced weight for category affinity
          rating * 2 + // Reduced weight for rating
          Math.min(stock, 30) * 0.1 +
          popularity * 0.05 +
          (1 - priceNorm) * 0.3 +
          recentlyViewedBoost;
        return { p, idx, score };
      })
      .sort((a, b) => b.score - a.score || a.idx - b.idx)
      .map((item) => item.p);
  }, [products, viewHistory, recentViews, categoryAffinity, rankingTime]);

  const filteredProducts = useMemo(() => {
    return sortedProducts.filter((p) => {
      if (!searchQuery && !matchesFeaturedCategory(p, siteSettings.homepageFeaturedCategory)) return false;
      const query = searchQuery.toLowerCase();
      return (
        p.name.toLowerCase().includes(query) ||
        (p.category && p.category.toLowerCase().includes(query)) ||
        (p.product_code && p.product_code.toLowerCase().includes(query))
      );
    });
  }, [sortedProducts, searchQuery, siteSettings.homepageFeaturedCategory]);

  return (
    <div className="store-home">
      {!searchQuery && (
        <StorefrontHero products={sortedProducts} onProductClick={onProductClick} />
      )}
      <div className="store-catalog-layout">
        <section className="store-catalog" aria-labelledby="catalog-heading">
          <div className="store-section-heading">
            <div>
              <span className="store-eyebrow">The ElectroCom collection</span>
              <h2 id="catalog-heading">
                {searchQuery
                  ? `Results for “${searchQuery}”`
                  : siteSettings.homepageSectionTitle || "Explore the catalog"}
              </h2>
              <p>
                {searchQuery
                  ? `${filteredProducts.length} matching products`
                  : "Small parts. Big possibilities. Find your next essential."}
              </p>
            </div>
            <TransitionLink to="/shop">
              Shop all products <ArrowRight size={17} />
            </TransitionLink>
          </div>
          <ProductCollection
            products={filteredProducts.slice(0, visibleCount)}
            onProductClick={onProductClick}
            loading={loading}
            emptyMessage={
              searchQuery
                ? `No products found matching “${searchQuery}”. Try another name or part number.`
                : "Our catalog is being updated. Check back soon."
            }
          />
          {!loading && visibleCount < filteredProducts.length && (
            <div className="store-load-more">
              <button
                type="button"
                className="store-secondary-button"
                onClick={showMore}
              >
                View more products <ArrowRight size={16} />
              </button>
            </div>
          )}
        </section>
        <StoreSidePanel
          products={sortedProducts}
          onProductClick={onProductClick}
        />
      </div>
      {!searchQuery && (
        <section className="store-help-banner">
          <div>
            <span className="store-eyebrow">A little help goes a long way</span>
            <h2>Looking for something specific?</h2>
            <p>
              Tell us what you’re working on. We’ll help you find the right
              part.
            </p>
          </div>
          <TransitionLink to="/support">
            Talk to us <ArrowUpRight size={18} />
          </TransitionLink>
        </section>
      )}
    </div>
  );
}
