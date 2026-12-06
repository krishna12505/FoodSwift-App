
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import "./RestaurantMenu.css";
import API_BASE_URL from "../config/api";

const PENDING_ACTION_KEY = "foodswiftPendingAction";

function RestaurantMenu({ openLogin }) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const restaurantId = searchParams.get("restaurant");
  const selectedItemId = searchParams.get("item");

  const [restaurant, setRestaurant] = useState(null);
  const [restaurantLoading, setRestaurantLoading] = useState(true);

  const [menuItems, setMenuItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [vegOnly, setVegOnly] = useState(false);

  // Detect successful login while the menu page is open.
  const [authVersion, setAuthVersion] = useState(0);

  useEffect(() => {
    function handleAuthChanged() {
      setAuthVersion((previous) => previous + 1);
    }

    window.addEventListener(
      "foodswift-auth-changed",
      handleAuthChanged
    );

    return () => {
      window.removeEventListener(
        "foodswift-auth-changed",
        handleAuthChanged
      );
    };
  }, []);

  // Restore saved cart for the currently selected restaurant.
  const [cart, setCart] = useState(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem("foodswiftCart") || "null"
      );

      if (String(saved?.restaurantId) === String(restaurantId)) {
        return Object.fromEntries(
          (saved.items || []).map((item) => [
            item.id,
            Number(item.quantity) || 0,
          ])
        );
      }
    } catch {
      // Ignore invalid saved cart data.
    }

    return {};
  });

  // Load restaurant details and order rating.
  useEffect(() => {
    if (!restaurantId) {
      setRestaurantLoading(false);
      return;
    }

    const controller = new AbortController();

    async function fetchRestaurant() {
      try {
        setRestaurantLoading(true);

        const response = await fetch(
          `${API_BASE_URL}/restaurants/${encodeURIComponent(
            restaurantId
          )}/`,
          { signal: controller.signal }
        );

        if (!response.ok) {
          throw new Error("Unable to load restaurant details.");
        }

        const data = await response.json();
        setRestaurant(data);
      } catch (err) {
        if (err.name !== "AbortError") {
          console.error("Restaurant details error:", err);
          setRestaurant(null);
        }
      } finally {
        if (!controller.signal.aborted) {
          setRestaurantLoading(false);
        }
      }
    }

    fetchRestaurant();

    return () => controller.abort();
  }, [restaurantId]);

  // Load menu items.
  useEffect(() => {
    if (!restaurantId) {
      setError("Restaurant ID is missing.");
      setLoading(false);
      return;
    }

    const controller = new AbortController();

    async function fetchMenu() {
      try {
        setLoading(true);
        setError("");

        const response = await fetch(
          `${API_BASE_URL}/menu/?restaurant=${encodeURIComponent(
            restaurantId
          )}`,
          { signal: controller.signal }
        );

        if (!response.ok) {
          throw new Error("Unable to load the menu.");
        }

        const data = await response.json();

        const items = Array.isArray(data)
          ? data
          : data.results || [];

        const availableItems = items.filter(
          (item) => item.is_available !== false
        );

        setMenuItems(availableItems);
      } catch (err) {
        if (err.name !== "AbortError") {
          setError(
            err.message || "Unable to connect to the server."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    fetchMenu();

    return () => controller.abort();
  }, [restaurantId]);

  // Highlight and scroll to chatbot-selected dish.
  useEffect(() => {
    if (loading || !selectedItemId || menuItems.length === 0) {
      return;
    }

    const selectedItem = menuItems.find(
      (item) => String(item.id) === String(selectedItemId)
    );

    if (!selectedItem) return;

    const timer = setTimeout(() => {
      const element = document.getElementById(
        `food-menu-item-${selectedItemId}`
      );

      if (element) {
        element.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [loading, selectedItemId, menuItems]);

  // Restore a guest's pending Add to Cart action after login.
  useEffect(() => {
    if (loading || menuItems.length === 0 || !restaurantId) {
      return;
    }

    if (!localStorage.getItem("accessToken")) {
      return;
    }

    let pendingAction;

    try {
      pendingAction = JSON.parse(
        sessionStorage.getItem(PENDING_ACTION_KEY) || "null"
      );
    } catch (err) {
      console.error("Invalid pending cart action:", err);
      sessionStorage.removeItem(PENDING_ACTION_KEY);
      return;
    }

    if (
      !pendingAction ||
      pendingAction.type !== "add_to_cart" ||
      String(pendingAction.restaurantId) !== String(restaurantId)
    ) {
      return;
    }

    const selectedItem = menuItems.find(
      (item) => String(item.id) === String(pendingAction.itemId)
    );

    if (!selectedItem) {
      console.warn("The selected food item is no longer available.");
      sessionStorage.removeItem(PENDING_ACTION_KEY);
      return;
    }

    const quantityToAdd = Math.max(
      1,
      Number(pendingAction.quantity) || 1
    );

    // Restore any existing cart belonging to this restaurant.
    let existingCart = {};

    try {
      const savedCart = JSON.parse(
        localStorage.getItem("foodswiftCart") || "null"
      );

      if (String(savedCart?.restaurantId) === String(restaurantId)) {
        existingCart = Object.fromEntries(
          (savedCart.items || []).map((item) => [
            item.id,
            Number(item.quantity) || 0,
          ])
        );
      }
    } catch (err) {
      console.error("Unable to restore existing cart:", err);
    }

    const updatedCart = { ...existingCart };

    updatedCart[selectedItem.id] =
      (Number(updatedCart[selectedItem.id]) || 0) + quantityToAdd;

    const savedItems = menuItems
      .filter((food) => Number(updatedCart[food.id]) > 0)
      .map((food) => ({
        id: food.id,
        name: food.name,
        price: Number(food.price || 0),
        image: food.image || "",
        quantity: Number(updatedCart[food.id]),
      }));

    const savedCart = {
      restaurantId: String(restaurantId),
      items: savedItems,
    };

    localStorage.setItem(
      "foodswiftCart",
      JSON.stringify(savedCart)
    );

    setCart(updatedCart);

    // Remove the pending action to prevent duplicate additions.
    sessionStorage.removeItem(PENDING_ACTION_KEY);

    console.log(
      `${selectedItem.name} added to cart after login.`
    );
  }, [loading, menuItems, restaurantId, authVersion]);

  // Format restaurant business hours.
  function formatTime(time) {
    if (!time) return "";

    const [hours, minutes] = time.split(":");
    const date = new Date();

    date.setHours(Number(hours), Number(minutes), 0, 0);

    return date.toLocaleTimeString("en-IN", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  }

  // Format rating counts.
  function formatRatingCount(count) {
    const value = Number(count);

    if (!Number.isFinite(value) || value < 0) return null;

    return value.toLocaleString("en-IN");
  }

  // Display actual customer order ratings only.
  function getRatingDetails(rating, count) {
    const ratingValue = Number(rating);
    const ratingCount = Number(count);

    if (
      rating === null ||
      rating === undefined ||
      rating === "" ||
      !Number.isFinite(ratingValue) ||
      ratingValue <= 0 ||
      !Number.isFinite(ratingCount) ||
      ratingCount <= 0
    ) {
      return {
        value: "—",
        count: "No customer ratings yet",
        available: false,
      };
    }

    return {
      value: ratingValue.toFixed(1),
      count: `${formatRatingCount(ratingCount)} ${
        ratingCount === 1 ? "Rating" : "Ratings"
      }`,
      available: true,
    };
  }

  // Directions using restaurant address.
  function handleDirections() {
    if (!restaurant) return;

    const address = [
      restaurant.address,
      restaurant.city,
    ]
      .filter(Boolean)
      .join(", ");

    if (!address) return;

    const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      address
    )}`;

    window.open(mapsUrl, "_blank", "noopener,noreferrer");
  }

  // Share restaurant.
  async function handleShare() {
    if (!restaurant) return;

    const shareUrl = window.location.href;

    const shareData = {
      title: restaurant.name,
      text: `Check out ${restaurant.name} on FoodSwift!`,
      url: shareUrl,
    };

    try {
      if (navigator.share) {
        await navigator.share(shareData);
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        alert("Restaurant link copied successfully!");
      } else {
        window.prompt("Copy this restaurant link:", shareUrl);
      }
    } catch (err) {
      if (err.name !== "AbortError") {
        console.error("Share error:", err);
      }
    }
  }

  // Food categories.
  const categories = useMemo(() => {
    const uniqueCategories = [
      ...new Set(
        menuItems
          .map((item) => item.category)
          .filter(Boolean)
      ),
    ];

    return ["All", ...uniqueCategories];
  }, [menuItems]);

  // Search and filter food items.
  const filteredItems = useMemo(() => {
    const query = search.trim().toLowerCase();

    return menuItems.filter((item) => {
      const matchesSearch = [
        item.name,
        item.description,
        item.category,
      ]
        .filter(Boolean)
        .some((value) =>
          String(value).toLowerCase().includes(query)
        );

      const matchesCategory =
        selectedCategory === "All" ||
        item.category === selectedCategory;

      const matchesVeg =
        !vegOnly ||
        item.food_type?.toLowerCase() === "veg";

      return matchesSearch && matchesCategory && matchesVeg;
    });
  }, [menuItems, search, selectedCategory, vegOnly]);

  // Cart quantity with guest login protection.
  function changeQuantity(item, amount) {
    if (amount > 0 && !localStorage.getItem("accessToken")) {
      const returnTo =
        window.location.pathname + window.location.search;

      sessionStorage.setItem(
        PENDING_ACTION_KEY,
        JSON.stringify({
          type: "add_to_cart",
          itemId: item.id,
          quantity: amount,
          restaurantId: String(restaurantId),
          returnTo,
        })
      );

      openLogin?.();
      return;
    }

    setCart((previous) => {
      const currentQuantity = Number(previous[item.id] || 0);

      const nextQuantity = Math.max(
        0,
        currentQuantity + amount
      );

      const updated = { ...previous };

      if (nextQuantity === 0) {
        delete updated[item.id];
      } else {
        updated[item.id] = nextQuantity;
      }

      const savedItems = menuItems
        .filter((food) => Number(updated[food.id]) > 0)
        .map((food) => ({
          id: food.id,
          name: food.name,
          price: Number(food.price || 0),
          image: food.image || "",
          quantity: Number(updated[food.id]),
        }));

      const savedCart = {
        restaurantId: String(restaurantId),
        items: savedItems,
      };

      if (savedItems.length === 0) {
        localStorage.removeItem("foodswiftCart");
      } else {
        localStorage.setItem(
          "foodswiftCart",
          JSON.stringify(savedCart)
        );
      }

      return updated;
    });
  }

  // Calculate cart details.
  const cartItems = menuItems.filter(
    (item) => cart[item.id] > 0
  );

  const cartCount = cartItems.reduce(
    (total, item) => total + cart[item.id],
    0
  );

  const subtotal = cartItems.reduce(
    (total, item) =>
      total + Number(item.price || 0) * cart[item.id],
    0
  );

  const restaurantAddress = [
    restaurant?.address,
    restaurant?.city,
  ]
    .filter(Boolean)
    .join(", ");

  const openingTime = formatTime(restaurant?.opening_time);
  const closingTime = formatTime(restaurant?.closing_time);

  // Only actual OrderFeedback rating from backend.
  const orderRating = getRatingDetails(
    restaurant?.delivery_rating,
    restaurant?.delivery_rating_count
  );

  return (
    <main className="restaurant-menu-page">

      {/* Back Navigation */}
      <header className="menu-page-header">
        <button
          type="button"
          className="menu-back-button"
          onClick={() => navigate(-1)}
        >
          ← Back to restaurants
        </button>
      </header>

      {/* Restaurant Hero Section */}
      {restaurantLoading ? (
        <section className="restaurant-hero-loading">
          <span className="menu-loader" />
          <p>Loading restaurant details...</p>
        </section>
      ) : restaurant ? (
        <section className="restaurant-hero">
          <div className="restaurant-hero-content">

            <p className="restaurant-hero-eyebrow">
              FOODSWIFT · RESTAURANT
            </p>

            {/* Restaurant Name and Order Rating */}
            <div className="restaurant-title-rating-row">
              <h1 className="restaurant-hero-title">
                {restaurant.name}
              </h1>

              <div className="restaurant-rating-summary">
                <div className="restaurant-rating-summary-item">
                  <div className="restaurant-rating-score">
                    {orderRating.value}
                    {orderRating.available && <span>★</span>}
                  </div>

                  <div className="restaurant-rating-summary-details">
                    <strong>Order Rating</strong>
                    <small>{orderRating.count}</small>
                  </div>
                </div>
              </div>
            </div>

            {/* Restaurant Image */}
            {restaurant.image && (
              <div className="restaurant-hero-photo-container">
                <img
                  src={restaurant.image}
                  alt={`${restaurant.name} restaurant`}
                  className="restaurant-hero-photo"
                  onError={(event) => {
                    event.currentTarget.parentElement.style.display =
                      "none";
                  }}
                />
              </div>
            )}

            {restaurant.cuisine && (
              <p className="restaurant-hero-cuisine">
                {restaurant.cuisine}
              </p>
            )}

            {restaurantAddress && (
              <p className="restaurant-hero-address">
                <span aria-hidden="true">📍</span>
                {restaurantAddress}
              </p>
            )}

            {restaurant.description && (
              <p className="restaurant-hero-description">
                {restaurant.description}
              </p>
            )}

            {/* Restaurant Availability */}
            <div className="restaurant-hero-meta">
              <span
                className={`restaurant-status ${
                  restaurant.is_open ? "open" : "closed"
                }`}
              >
                <span className="restaurant-status-dot" />
                {restaurant.is_open
                  ? "Open now"
                  : "Currently closed"}
              </span>

              {(openingTime || closingTime) && (
                <span className="restaurant-hours">
                  {openingTime && closingTime
                    ? `${openingTime} – ${closingTime}`
                    : openingTime
                    ? `Opens at ${openingTime}`
                    : `Closes at ${closingTime}`}
                </span>
              )}
            </div>

            {/* Restaurant Action Buttons */}
            <div className="restaurant-hero-actions">
              <button
                type="button"
                className="restaurant-action-button"
                onClick={handleDirections}
                disabled={!restaurantAddress}
              >
                <span aria-hidden="true">↗</span>
                Directions
              </button>

              <button
                type="button"
                className="restaurant-action-button"
                onClick={handleShare}
              >
                <span aria-hidden="true">↗</span>
                Share
              </button>

              {restaurant.phone && (
                <a
                  href={`tel:${restaurant.phone}`}
                  className="restaurant-action-button"
                >
                  <span aria-hidden="true">☎</span>
                  Call
                </a>
              )}
            </div>
          </div>
        </section>
      ) : (
        <section className="restaurant-hero-fallback">
          <p className="restaurant-hero-eyebrow">
            FOODSWIFT · GOOD FOOD, DELIVERED
          </p>

          <h1>Discover your next favourite dish.</h1>

          <p>
            Fresh flavours, delicious choices, all in one place.
          </p>
        </section>
      )}

      {/* Explore Menu Heading */}
      <section className="menu-explore-heading">
        <div>
          <p className="menu-eyebrow">
            MADE FRESH FOR YOU
          </p>

          <h2>Explore the menu</h2>

          <p>
            Discover delicious dishes from{" "}
            {restaurant?.name || "this restaurant"}.
          </p>
        </div>
      </section>

      {/* Search and Filters */}
      <section className="menu-toolbar">
        <div className="menu-search-box">
          <span aria-hidden="true">⌕</span>

          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search dishes, categories..."
            aria-label="Search menu items"
          />
        </div>

        <label className="veg-filter">
          <input
            type="checkbox"
            checked={vegOnly}
            onChange={(event) =>
              setVegOnly(event.target.checked)
            }
          />

          <span className="veg-filter-dot">●</span>
          Vegetarian only
        </label>
      </section>

      {/* Categories */}
      {!loading && !error && menuItems.length > 0 && (
        <nav
          className="menu-category-list"
          aria-label="Food categories"
        >
          {categories.map((category) => (
            <button
              type="button"
              key={category}
              className={`menu-category-chip ${
                selectedCategory === category ? "active" : ""
              }`}
              onClick={() => setSelectedCategory(category)}
            >
              {category}
            </button>
          ))}
        </nav>
      )}

      {/* Results Heading */}
      <section className="menu-results-heading">
        <div>
          <h2>Our delicious dishes</h2>

          <p>
            {loading
              ? "Finding delicious dishes..."
              : `${filteredItems.length} dish${
                  filteredItems.length === 1 ? "" : "es"
                } available`}
          </p>
        </div>
      </section>

      {/* Loading */}
      {loading && (
        <div className="menu-status">
          <span className="menu-loader" />
          <p>Loading your menu...</p>
        </div>
      )}

      {/* Error */}
      {!loading && error && (
        <div className="menu-empty-state">
          <h2>We couldn't load the menu</h2>
          <p>{error}</p>

          <button
            type="button"
            className="menu-primary-button"
            onClick={() => window.location.reload()}
          >
            Try again
          </button>
        </div>
      )}

      {/* Empty Menu */}
      {!loading && !error && menuItems.length === 0 && (
        <div className="menu-empty-state">
          <span className="menu-empty-icon">🍽</span>

          <h2>The menu is getting ready</h2>

          <p>
            This restaurant has no available food items right now.
          </p>
        </div>
      )}

      {/* No Search Results */}
      {!loading &&
        !error &&
        menuItems.length > 0 &&
        filteredItems.length === 0 && (
          <div className="menu-empty-state">
            <h2>No matching dishes</h2>

            <p>
              Try another search or choose a different category.
            </p>

            <button
              type="button"
              className="menu-primary-button"
              onClick={() => {
                setSearch("");
                setSelectedCategory("All");
                setVegOnly(false);
              }}
            >
              Clear filters
            </button>
          </div>
        )}

      {/* Food Menu */}
      {!loading && !error && filteredItems.length > 0 && (
        <section className="food-menu-grid">
          {filteredItems.map((item) => {
            const quantity = cart[item.id] || 0;

            const isVeg =
              item.food_type?.toLowerCase() === "veg";

            const isChatbotSelected =
              String(item.id) === String(selectedItemId);

            return (
              <article
                id={`food-menu-item-${item.id}`}
                className={`food-menu-card ${
                  isChatbotSelected
                    ? "chatbot-selected-food"
                    : ""
                }`}
                key={item.id}
              >
                {/* Food Image */}
                <div className="food-menu-image">
                  {item.image ? (
                    <img
                      src={item.image}
                      alt={item.name}
                      loading="lazy"
                      onError={(event) => {
                        event.currentTarget.style.display = "none";

                        event.currentTarget.parentElement.classList.add(
                          "image-failed"
                        );
                      }}
                    />
                  ) : null}

                  <span className="food-image-placeholder">
                    {item.name}
                  </span>

                  <span
                    className={`food-type-badge ${
                      isVeg ? "veg" : "non-veg"
                    }`}
                  >
                    <span>●</span>{" "}
                    {isVeg ? "VEG" : "NON-VEG"}
                  </span>
                </div>

                {/* Food Details */}
                <div className="food-menu-details">
                  <p className="food-category">
                    {item.category || "Chef's special"}
                  </p>

                  <h3>{item.name}</h3>

                  {isChatbotSelected && (
                    <p className="chatbot-selected-label">
                      Selected from FoodSwift AI
                    </p>
                  )}

                  <p className="food-description">
                    {item.description ||
                      "Deliciously prepared with care and quality ingredients."}
                  </p>

                  {/* Price and Cart */}
                  <div className="food-menu-footer">
                    <strong>
                      ₹{Number(item.price || 0).toFixed(2)}
                    </strong>

                    {quantity === 0 ? (
                      <button
                        type="button"
                        className="menu-add-button"
                        onClick={() => changeQuantity(item, 1)}
                        aria-label={`Add ${item.name} to cart`}
                      >
                        + Add
                      </button>
                    ) : (
                      <div className="menu-quantity-control">
                        <button
                          type="button"
                          onClick={() => changeQuantity(item, -1)}
                          aria-label={`Remove one ${item.name}`}
                        >
                          −
                        </button>

                        <span>{quantity}</span>

                        <button
                          type="button"
                          onClick={() => changeQuantity(item, 1)}
                          aria-label={`Add one ${item.name}`}
                        >
                          +
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Cart Bar */}
      {cartCount > 0 && (
        <aside className="menu-cart-bar">
          <div className="menu-cart-info">
            <span className="menu-cart-count">
              {cartCount}
            </span>

            <div>
              <strong>
                {cartCount} item{cartCount === 1 ? "" : "s"} added
              </strong>

              <p>Subtotal · ₹{subtotal.toFixed(2)}</p>
            </div>
          </div>

          <button
            type="button"
            className="menu-cart-button"
            onClick={() => navigate("/cart")}
          >
            View cart →
          </button>
        </aside>
      )}

    </main>
  );
}

export default RestaurantMenu;
