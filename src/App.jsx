import { useEffect, useMemo, useState } from "react";
import rawMockData from "./data/mockData.json";
import { loadStorage, saveStorage } from "./services/storage.js";
import { enrichProduct, getCatalog } from "./utils/catalogLogic.js";

const ACTIVE_VARIANT = "variantA";
const dataset = rawMockData[ACTIVE_VARIANT];
const storageKey = `pr_de_state_${ACTIVE_VARIANT}`;
const fallbackImage = "/picture.png";
const money = (value) => `${Number(value).toLocaleString("ru-RU")} ₽`;

function App() {
  const [saved] = useState(() => loadStorage(storageKey, { products: dataset.products, orders: dataset.orders }));
  const [products, setProducts] = useState(saved.products ?? dataset.products);
  const [orders, setOrders] = useState(saved.orders ?? dataset.orders);
  const [user, setUser] = useState(null);
  const [screen, setScreen] = useState("catalog");
  const [prevScreen, setPrevScreen] = useState("catalog");
  const [selectedProductId, setSelectedProductId] = useState(null);
  const [login, setLogin] = useState("");
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("all");
  const [sortBy, setSortBy] = useState("price_asc");
  const [draft, setDraft] = useState([]);
  const [targetClientId, setTargetClientId] = useState("");
  const [selectedVariantId, setSelectedVariantId] = useState(null);
  const [quantity, setQuantity] = useState("1");
  const [fieldError, setFieldError] = useState("");
  const [notice, setNotice] = useState(null);
  const [orderSearch, setOrderSearch] = useState("");

  const isStaff = user?.role_code === "manager" || user?.role_code === "admin";
  const isAdmin = user?.role_code === "admin";
  const selectedProduct = products.find((product) => product.id === selectedProductId);
  const selectedProductPrice = selectedProduct ? enrichProduct(selectedProduct, dataset.categories, orders) : null;
  const catalog = useMemo(() => getCatalog(products, dataset.categories, orders, search, categoryId, sortBy), [products, orders, search, categoryId, sortBy]);

  useEffect(() => {
    saveStorage(storageKey, { products, orders });
  }, [products, orders]);

  useEffect(() => {
    const titles = { catalog: dataset.catalogTitle, login: "Авторизация", detail: "Карточка товара", orders: "Управление заказами" };
    document.title = `${dataset.companyName} — ${titles[screen]}`;
  }, [screen]);

  function navigate(next) {
    setPrevScreen(screen);
    setScreen(next);
  }

  function goBack() {
    setScreen(prevScreen === screen ? "catalog" : prevScreen);
  }

  function openProduct(productId) {
    setSelectedProductId(productId);
    setSelectedVariantId(null);
    setQuantity("1");
    setFieldError("");
    navigate("detail");
  }

  function showNotice(type, title, message) {
    setNotice({ type, title, message });
  }

  function loginUser(event) {
    event.preventDefault();
    const found = dataset.users.find((item) => item.login === login.trim());
    if (!found) {
      showNotice("error", "Ошибка авторизации", "Пользователь с таким логином не найден.");
      return;
    }
    setUser(found);
    setTargetClientId(found.role_code === "client" ? String(found.id) : "");
    setLogin("");
    setScreen("catalog");
    showNotice("info", "Вход выполнен", `Добро пожаловать, ${found.full_name}.`);
  }

  function logout() {
    setUser(null);
    setDraft([]);
    setTargetClientId("");
    setSearch("");
    setCategoryId("all");
    setSortBy("");
    setScreen("catalog");
  }

  function availableFor(variant) {
    const reserved = draft.filter((item) => item.variant_id === variant.id).reduce((sum, item) => sum + item.quantity, 0);
    return variant.quantity - reserved;
  }

  function addToDraft(event) {
    event.preventDefault();
    if (!user) {
      setPrevScreen("detail");
      setScreen("login");
      showNotice("warning", "Войдите в систему", "Для оформления заказа нужно авторизоваться.");
      return;
    }
    const variant = selectedProduct?.variants.find((item) => item.id === Number(selectedVariantId));
    const count = Number(quantity);
    if (!variant) {
      setFieldError("Выберите размер или вариант.");
      return;
    }
    if (!Number.isInteger(count) || count < 1 || count > availableFor(variant)) {
      setFieldError(`Введите целое число от 1 до ${availableFor(variant)}.`);
      return;
    }
    const item = {
      variant_id: variant.id,
      product_id: selectedProduct.id,
      product_name: selectedProduct.name,
      manufacturer_name: selectedProduct.manufacturer_name,
      size: variant.size,
      quantity: count,
      unit_price: selectedProductPrice.discountedPrice,
    };
    setDraft((current) => {
      const existing = current.find((line) => line.variant_id === item.variant_id);
      return existing
        ? current.map((line) => line.variant_id === item.variant_id ? { ...line, quantity: line.quantity + count } : line)
        : [...current, item];
    });
    setScreen("catalog");
    showNotice("info", "Добавлено в заказ", `${selectedProduct.name} (${variant.size}) добавлен в черновик.`);
  }

  function changeDraft(id, delta) {
    setDraft((current) => current.flatMap((item) => {
      if (item.variant_id !== id) return [item];
      const nextQuantity = item.quantity + delta;
      return nextQuantity > 0 ? [{ ...item, quantity: nextQuantity }] : [];
    }));
  }

  function confirmOrder() {
    const client = dataset.users.find((item) => item.id === Number(targetClientId)) ?? (user?.role_code === "client" ? user : null);
    if (!client) {
      showNotice("error", "Не выбран клиент", "Выберите клиента для заказа.");
      return;
    }
    if (!draft.length) return;
    const unavailable = draft.find((line) => {
      const variant = products.flatMap((product) => product.variants).find((item) => item.id === line.variant_id);
      return !variant || variant.quantity < line.quantity;
    });
    if (unavailable) {
      showNotice("error", "Недостаточно товара", "Остатки изменились. Обновите состав заказа.");
      return;
    }
    const order = {
      id: Math.max(0, ...orders.map((item) => item.id)) + 1,
      user_id: client.id,
      client_full_name: client.full_name,
      order_date: new Date().toISOString().slice(0, 10),
      items: draft.map((item, index) => ({ ...item, id: Date.now() + index })),
    };
    setProducts((current) => current.map((product) => ({
      ...product,
      variants: product.variants.map((variant) => {
        const line = draft.find((item) => item.variant_id === variant.id);
        return line ? { ...variant, quantity: variant.quantity - line.quantity } : variant;
      }),
    })));
    setOrders((current) => [order, ...current]);
    setDraft([]);
    showNotice("info", "Заказ оформлен", `Заказ №${order.id} сохранён.`);
  }

  function returnOrderStock(order) {
    setProducts((current) => current.map((product) => ({
      ...product,
      variants: product.variants.map((variant) => {
        const returned = order.items.filter((item) => item.variant_id === variant.id).reduce((sum, item) => sum + item.quantity, 0);
        return returned ? { ...variant, quantity: variant.quantity + returned } : variant;
      }),
    })));
  }

  function deleteOrder(order) {
    returnOrderStock(order);
    setOrders((current) => current.filter((item) => item.id !== order.id));
  }

  function deleteOrderItem(orderId, itemId) {
    const removed = orders.find((order) => order.id === orderId)?.items.find((item) => item.id === itemId);
    if (removed) {
      setProducts((current) => current.map((product) => ({
        ...product,
        variants: product.variants.map((variant) => variant.id === removed.variant_id ? { ...variant, quantity: variant.quantity + removed.quantity } : variant),
      })));
    }
    setOrders((current) => current.flatMap((order) => {
      if (order.id !== orderId) return [order];
      const items = order.items.filter((item) => item.id !== itemId);
      return items.length ? [{ ...order, items }] : [];
    }));
  }

  const filteredOrders = orders.filter((order) => `${order.client_full_name} ${order.id}`.toLowerCase().includes(orderSearch.trim().toLowerCase()));

  return (
    <div>
      <header className="app-header">
        <button className="brand" onClick={() => setScreen("catalog")}>
          <img src="/logo.png" alt="" />
          <span><strong className="brand-title">Шаг вперёд</strong><small className="brand-subtitle">Система оформления заказов</small></span>
        </button>
        <div className="header-actions">
          {isStaff && <button className="btn" onClick={() => navigate("orders")}>Заказы</button>}
          {user ? <><div className="user-badge"><strong className="user-fio">{user.full_name}</strong><small className="user-role">{user.role_name}</small></div><button className="btn" onClick={logout}>Выйти</button></> : <button className="btn btn-primary" onClick={() => navigate("login")}>Войти</button>}
        </div>
      </header>

      <main className="container">
        {notice && <div className={`notice notice-${notice.type}`}><div><strong>{notice.title}: </strong>{notice.message}</div><button className="btn" onClick={() => setNotice(null)}>Закрыть</button></div>}

        {screen === "login" && <section className="panel login-box">
          <div className="page-bar"><h1>Авторизация</h1><button className="btn" onClick={goBack}>← Назад</button></div>
          <form onSubmit={loginUser}>
            <label htmlFor="login"><strong>Логин пользователя</strong></label>
            <input id="login" className="input" autoFocus value={login} onChange={(event) => setLogin(event.target.value)} placeholder="client1, manager1 или admin1" />
            <p className="field-hint">Пароль не требуется.</p>
            <button className="btn btn-primary full-width">Войти</button>
          </form>
        </section>}

        {screen === "catalog" && <>
          <div className="page-bar"><h1>{dataset.catalogTitle}</h1></div>
          {user && <div className="filters-bar">
            <input className="input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Поиск по названию и описанию..." />
            <select className="select" value={categoryId} onChange={(event) => setCategoryId(event.target.value)}><option value="all">Все категории</option>{dataset.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
            <select className="select" value={sortBy} onChange={(event) => setSortBy(event.target.value)}><option value="price_asc">Цена: по возрастанию</option><option value="price_desc">Цена: по убыванию</option></select>
          </div>}
          <div className="catalog-list">
            {catalog.map((product) => <button key={product.id} className={`product-card ${product.isLowStock ? "low-stock" : ""}`} onClick={() => openProduct(product.id)}>
              <img className="product-thumb" src={product.image || fallbackImage} alt={product.name} onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = fallbackImage; }} />
              <span><strong className="product-title">{product.manufacturer_name} | {product.name}</strong><span className="product-meta"><span>Категория: {product.categoryName}</span><span className={product.isLowStock ? "stock-low" : ""}>Количество: {product.stockLabel} (всего {product.totalStock})</span><span>Состав: {product.composition}</span></span></span>
              <span className="product-price-col">{product.discountPercent > 0 && <><span className="price-old">{money(product.base_price)}</span><span className="discount-badge">Скидка −25%</span></>}<strong className="price-current">{money(product.discountedPrice)}</strong></span>
            </button>)}
            {!catalog.length && <div className="panel">Ничего не найдено.</div>}
          </div>
          {draft.length > 0 && <section className="panel draft-panel">
            <div className="page-bar"><h2>Черновик заказа</h2><button className="btn btn-danger" onClick={() => setDraft([])}>Отменить заказ</button></div>
            <div className="draft-lines">{draft.map((item) => <div className="draft-line" key={item.variant_id}><span>{item.product_name}, {item.size}</span><span><button className="btn" onClick={() => changeDraft(item.variant_id, -1)}>−</button> {item.quantity} <button className="btn" onClick={() => changeDraft(item.variant_id, 1)}>+</button></span><strong>{money(item.unit_price * item.quantity)}</strong></div>)}</div>
            {isStaff && <label className="client-select">Клиент<select className="select" value={targetClientId} onChange={(event) => setTargetClientId(event.target.value)}><option value="">Выберите клиента</option>{dataset.users.filter((item) => item.role_code === "client").map((client) => <option key={client.id} value={client.id}>{client.full_name}</option>)}</select></label>}
            <div className="draft-total"><strong>Итого: {money(draft.reduce((sum, item) => sum + item.unit_price * item.quantity, 0))}</strong><button className="btn btn-primary" onClick={confirmOrder}>Оформить заказ</button></div>
          </section>}
        </>}

        {screen === "detail" && selectedProduct && <section className="panel">
          <div className="page-bar"><h1>Карточка товара</h1><button className="btn" onClick={goBack}>← Назад</button></div>
          <div className="detail-grid"><img className="detail-image" src={selectedProduct.image || fallbackImage} alt={selectedProduct.name} onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = fallbackImage; }} />
            <div><h2>{selectedProduct.name}</h2><p>{selectedProduct.description}</p><p><strong>Производитель:</strong> {selectedProduct.manufacturer_name}</p><p><strong>Состав:</strong> {selectedProduct.composition}</p><p><strong>Цена:</strong> {selectedProductPrice.discountPercent > 0 && <span className="price-old">{money(selectedProduct.base_price)} </span>}{money(selectedProductPrice.discountedPrice)}{selectedProductPrice.discountPercent > 0 && " (−25%)"}</p>
              <form onSubmit={addToDraft}>
                <strong>Размер / вариант</strong><div className="size-buttons">{selectedProduct.variants.map((variant) => <button type="button" key={variant.id} disabled={availableFor(variant) < 1} className={`size-btn ${selectedVariantId === variant.id ? "active" : ""}`} onClick={() => { setSelectedVariantId(variant.id); setFieldError(""); }}>{variant.size} ({availableFor(variant)})</button>)}</div>
                <label htmlFor="quantity"><strong>Количество</strong></label><input id="quantity" className="input quantity-input" inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
                {fieldError && <div className="field-error">{fieldError}</div>}
                <button className="btn btn-primary detail-submit">Добавить в заказ</button>
              </form>
            </div>
          </div>
        </section>}

        {screen === "orders" && isStaff && <section className="panel">
          <div className="page-bar"><h1>Управление заказами ({user.role_name})</h1><button className="btn" onClick={goBack}>← Назад</button></div>
          <input className="input order-search" value={orderSearch} onChange={(event) => setOrderSearch(event.target.value)} placeholder="Поиск по клиенту или номеру заказа" />
          {filteredOrders.length === 0 && <p>Заказы не найдены.</p>}
          {filteredOrders.map((order) => <article className="order-card" key={order.id}>
            <div className="order-heading"><div><strong>Заказ №{order.id}</strong><span>Клиент: {order.client_full_name}</span></div><div className="order-actions">
              {isAdmin ? <label>Дата<input type="date" className="input date-input" value={order.order_date} onChange={(event) => setOrders((current) => current.map((item) => item.id === order.id ? { ...item, order_date: event.target.value } : item))} /></label> : <span>Дата: {order.order_date}</span>}
              <button className="btn btn-danger" onClick={() => deleteOrder(order)}>Удалить заказ</button>
            </div></div>
            <table className="table"><thead><tr><th>Товар</th><th>Вариант</th><th>Количество</th><th>Цена</th>{isAdmin && <th></th>}</tr></thead><tbody>{order.items.map((item) => <tr key={item.id}><td>{item.manufacturer_name} | {item.product_name}</td><td>{item.size}</td><td>{item.quantity}</td><td>{money(item.unit_price)}</td>{isAdmin && <td><button className="btn btn-danger" onClick={() => deleteOrderItem(order.id, item.id)}>Удалить позицию</button></td>}</tr>)}</tbody></table>
            <div className="order-total">Итого: {money(order.items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0))}</div>
          </article>)}
        </section>}
      </main>
    </div>
  );
}

export default App;
