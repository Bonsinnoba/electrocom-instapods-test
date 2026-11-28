import { ArrowRight, MapPin } from "lucide-react";
import TransitionLink from "./TransitionLink";
import { useSettings } from "../hooks/useSettings";
import { getCatalogCategories } from "../utils/catalogCategories";

export default function StoreSidePanel({ products, onProductClick }) {
  const { formatPrice } = useSettings();
  return (
    <aside className="store-side-panel" aria-label="More ways to shop">
      <section className="store-side-categories">
        <span className="store-eyebrow">Find your parts</span>
        <h2>Shop by category</h2>
        {getCatalogCategories(products).map((category) => (
          <TransitionLink
            key={category.name}
            to={`/shop?category=${encodeURIComponent(category.name)}`}
          >
            <span>{category.name}</span>
            <small>{category.count}</small>
            <ArrowRight size={13} />
          </TransitionLink>
        ))}
      </section>
      <section className="store-side-picks">
        <h2>More to explore</h2>
        {products.slice(-3).map((product) => (
          <button
            type="button"
            key={product.id}
            onClick={() => onProductClick(product)}
          >
            <img src={product.image} alt="" loading="lazy" />
            <span>
              <strong>{product.name}</strong>
              <small>{formatPrice(product.price)}</small>
            </span>
            <ArrowRight size={13} />
          </button>
        ))}
      </section>
      <section className="store-side-pickup">
        <MapPin size={21} />
        <h2>
          Order online.
          <br />
          Pick up nearby.
        </h2>
        <p>Choose your collection point at checkout.</p>
        <TransitionLink to="/locations">
          Find a pickup location <ArrowRight size={14} />
        </TransitionLink>
      </section>
    </aside>
  );
}
