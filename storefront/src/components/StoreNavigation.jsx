import { ArrowUpRight, Grid2X2, MapPin } from "lucide-react";
import TransitionLink from "./TransitionLink";
import { getCatalogCategories } from "../utils/catalogCategories";

export default function StoreNavigation({ products }) {
  return (
    <nav className="store-navigation" aria-label="Browse the store">
      <div className="store-navigation-links">
        <TransitionLink to="/shop" className="store-all-products">
          <Grid2X2 size={16} /> All products
        </TransitionLink>
        {getCatalogCategories(products)
          .slice(0, 5)
          .map((category) => (
            <TransitionLink
              key={category.name}
              to={`/shop?category=${encodeURIComponent(category.name)}`}
            >
              {category.name}
            </TransitionLink>
          ))}
      </div>
      <TransitionLink to="/locations" className="store-pickup-link">
        <MapPin size={15} /> Pickup locations <ArrowUpRight size={14} />
      </TransitionLink>
    </nav>
  );
}
