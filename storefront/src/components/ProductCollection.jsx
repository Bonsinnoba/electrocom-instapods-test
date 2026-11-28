import ProductCard from "./ProductCard";
import ProductSkeleton from "./ProductSkeleton";

export default function ProductCollection({
  products,
  onProductClick,
  loading,
  emptyMessage = "No products found.",
}) {
  if (loading)
    return (
      <div className="product-grid" aria-label="Loading products">
        {Array.from({ length: 8 }, (_, index) => (
          <ProductSkeleton key={index} />
        ))}
      </div>
    );
  if (!products.length)
    return <p className="store-empty-state">{emptyMessage}</p>;
  return (
    <div className="product-grid">
      {products.map((product) => (
        <ProductCard
          key={product.id}
          {...product}
          image={product.image || product.image_url}
          onClick={() => onProductClick(product)}
        />
      ))}
    </div>
  );
}
