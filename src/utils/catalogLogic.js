export function hasOrdersInPreviousMonth(productId, orders, today = new Date()) {
  const previous = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  return orders.some((order) => {
    const date = new Date(`${order.order_date}T00:00:00`);
    return date.getFullYear() === previous.getFullYear() &&
      date.getMonth() === previous.getMonth() &&
      order.items.some((item) => item.product_id === productId);
  });
}

export function enrichProduct(product, categories, orders, today = new Date()) {
  const totalStock = product.variants.reduce((sum, variant) => sum + variant.quantity, 0);
  const discountPercent = hasOrdersInPreviousMonth(product.id, orders, today) ? 0 : 25;
  return {
    ...product,
    categoryName: categories.find((category) => category.id === product.category_id)?.name ?? "Без категории",
    totalStock,
    stockLabel: totalStock > 5 ? "много" : "мало",
    isLowStock: totalStock <= 3,
    discountPercent,
    discountedPrice: discountPercent ? Math.round(product.base_price * 0.75) : product.base_price,
  };
}

export function getCatalog(products, categories, orders, search, categoryId, sortBy) {
  return products
    .map((product) => enrichProduct(product, categories, orders))
    .filter((product) => categoryId === "all" || String(product.category_id) === categoryId)
    .filter((product) => {
      const query = search.trim().toLowerCase();
      return !query || `${product.name} ${product.description} ${product.manufacturer_name}`.toLowerCase().includes(query);
    })
    .sort((a, b) => sortBy === "price_asc" ? a.discountedPrice - b.discountedPrice : sortBy === "price_desc" ? b.discountedPrice - a.discountedPrice : 0);
}
