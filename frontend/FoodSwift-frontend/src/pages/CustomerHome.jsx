
import { useMemo, useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import "./CustomerHome.css";
import API_BASE_URL from "../config/api";

import useSpeechRecognition, {
    SPEECH_LANGUAGES,
} from "../hooks/useSpeechRecognition";

const categories = [
    {
        name: "Biryani",
        image: "https://i.pinimg.com/736x/67/1f/41/671f417384c4bc89be17ba652476727b.jpg",
    },
    {
        name: "Pizza",
        image: "https://images.unsplash.com/photo-1513104890138-7c749659a591?w=400&auto=format&fit=crop&q=80",
    },
    {
        name: "Burgers",
        image: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=400&auto=format&fit=crop&q=80",
    },
    {
        name: "South Indian",
        image: "https://images.unsplash.com/photo-1589301760014-d929f3979dbc?w=400&auto=format&fit=crop&q=80",
    },
    {
        name: "Desserts",
        image: "https://images.unsplash.com/photo-1551024506-0bccd828d307?w=400&auto=format&fit=crop&q=80",
    },
    {
        name: "Chinese",
        image: "https://images.unsplash.com/photo-1512058564366-18510be2db19?w=400&auto=format&fit=crop&q=80",
    },
    {
        name: "Mandi",
        image: "https://images.unsplash.com/photo-1544025162-d76694265947?w=400&auto=format&fit=crop&q=80",
    },
    {
        name: "Sandwiches",
        image: "https://i.pinimg.com/736x/ad/78/1b/ad781bec9d702a569a67d6e41c7ff362.jpg",
    },
    {
        name: "Fried Chicken",
        image: "https://images.unsplash.com/photo-1626082927389-6cd097cdc6ec?w=400&auto=format&fit=crop&q=80",
    },
    {
        name: "Ice Cream",
        image: "https://images.unsplash.com/photo-1563805042-7684c019e1cb?w=400&auto=format&fit=crop&q=80",
    },
    {
        name: "Healthy Food",
        image: "https://images.unsplash.com/photo-1512621776951-a57141f2eefd?w=400&auto=format&fit=crop&q=80",
    },
    {
        name: "Wraps",
        image: "https://images.unsplash.com/photo-1626700051175-6818013e1d4f?w=400&auto=format&fit=crop&q=80",
    },
];

function CustomerHome({ openLogin }) {
    const [search, setSearch] = useState("");
    const [selectedCategory, setSelectedCategory] = useState("All");
    const [favorites, setFavorites] = useState([]);
    const [showFavorites, setShowFavorites] = useState(false);

    const [foodItems, setFoodItems] = useState([]);
    const [loadingFoodItems, setLoadingFoodItems] = useState(false);
    const [foodSearchError, setFoodSearchError] = useState("");

    const [restaurants, setRestaurants] = useState([]);
    const [loadingRestaurants, setLoadingRestaurants] = useState(true);
    const [restaurantError, setRestaurantError] = useState("");

    const [recommendedItems, setRecommendedItems] = useState([]);
    const [loadingRecommendations, setLoadingRecommendations] = useState(true);
    const [recommendationError, setRecommendationError] = useState("");

    const navigate = useNavigate();
    const categorySliderRef = useRef(null);

    // Check whether a customer is logged in.
    function requireCustomerLogin() {
        const accessToken = localStorage.getItem("accessToken");

        if (!accessToken) {
            openLogin?.();
            return false;
        }

        return true;
    }

    // Voice recognition hook.
    const {
        language,
        setLanguage,
        transcript,
        interimTranscript,
        isListening,
        isSupported,
        error: speechError,
        startListening,
        stopListening,
    } = useSpeechRecognition();

    // Update search input when voice recognition returns text.
    useEffect(() => {
        if (transcript.trim()) {
            setSearch(transcript.trim());
        }
    }, [transcript]);



    // Fetch food recommendations.
    // Refresh automatically when authentication changes.
    useEffect(() => {
        let controller;

        const fetchRecommendations = async () => {
            controller?.abort();
            controller = new AbortController();

            try {
                setLoadingRecommendations(true);
                setRecommendationError("");

                const accessToken = localStorage.getItem("accessToken");

                const response = await fetch(
                    `${API_BASE_URL}/menu/recommendations/`,
                    {
                        signal: controller.signal,
                        headers: accessToken
                            ? {
                                  Authorization: `Bearer ${accessToken}`,
                              }
                            : {},
                    }
                );

                if (!response.ok) {
                    throw new Error(
                        "Unable to load recommendations."
                    );
                }

                const data = await response.json();

                setRecommendedItems(
                    Array.isArray(data)
                        ? data
                        : data.results || []
                );
            } catch (error) {
                if (error.name !== "AbortError") {
                    console.error(
                        "Recommendation error:",
                        error
                    );

                    setRecommendationError(
                        "Unable to load recommendations. Please try again."
                    );
                }
            } finally {
                if (!controller.signal.aborted) {
                    setLoadingRecommendations(false);
                }
            }
        };

        fetchRecommendations();

        const handleAuthChange = () => {
            fetchRecommendations();
        };

        window.addEventListener(
            "foodswift-auth-changed",
            handleAuthChange
        );

        return () => {
            controller?.abort();

            window.removeEventListener(
                "foodswift-auth-changed",
                handleAuthChange
            );
        };
    }, []);


    // Fetch restaurants from Django REST API.
    useEffect(() => {
        const fetchRestaurants = async () => {
            try {
                setLoadingRestaurants(true);
                setRestaurantError("");

                const response = await fetch(
                    `${API_BASE_URL}/restaurants/`
                );

                if (!response.ok) {
                    throw new Error("Failed to fetch restaurants");
                }

                const data = await response.json();

                setRestaurants(
                    Array.isArray(data) ? data : data.results || []
                );
            } catch (error) {
                console.error("Restaurant API error:", error);

                setRestaurantError(
                    "Unable to load restaurants. Please try again later."
                );
            } finally {
                setLoadingRestaurants(false);
            }
        };

        fetchRestaurants();
    }, []);

    // Search food items from Django REST API.
    useEffect(() => {
        const query = search.trim();

        if (!query) {
            setFoodItems([]);
            setFoodSearchError("");
            setLoadingFoodItems(false);
            return;
        }

        const controller = new AbortController();

        const timer = setTimeout(async () => {
            try {
                setLoadingFoodItems(true);
                setFoodSearchError("");

                const response = await fetch(
                    `${API_BASE_URL}/menu/?search=${encodeURIComponent(query)}`,
                    {
                        signal: controller.signal,
                    }
                );

                if (!response.ok) {
                    throw new Error("Unable to search food items");
                }

                const data = await response.json();

                setFoodItems(
                    Array.isArray(data) ? data : data.results || []
                );
            } catch (error) {
                if (error.name !== "AbortError") {
                    console.error("Food search error:", error);

                    setFoodSearchError(
                        "Unable to search food items."
                    );

                    setFoodItems([]);
                }
            } finally {
                if (!controller.signal.aborted) {
                    setLoadingFoodItems(false);
                }
            }
        }, 400);

        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [search]);

    // Filter restaurants by search, category and favourites.
    const filteredRestaurants = useMemo(() => {
        return restaurants.filter((restaurant) => {
            const query = search.trim().toLowerCase();

            const searchableRestaurantText = [
                restaurant.name,
                restaurant.cuisine,
                restaurant.description,
                restaurant.city,
                restaurant.address,
            ]
                .filter(Boolean)
                .join(" ")
                .toLowerCase();

            const matchesSearch =
                !query || searchableRestaurantText.includes(query);

            const matchesCategory =
                selectedCategory === "All" ||
                searchableRestaurantText.includes(
                    selectedCategory.toLowerCase()
                );

            const matchesFavorites =
                !showFavorites || favorites.includes(restaurant.id);

            return (
                matchesSearch &&
                matchesCategory &&
                matchesFavorites
            );
        });
    }, [
        restaurants,
        search,
        selectedCategory,
        favorites,
        showFavorites,
    ]);

    // Scroll the category carousel.
    function slideCategories(direction) {
        categorySliderRef.current?.scrollBy({
            left: direction * 500,
            behavior: "smooth",
        });
    }

    // Add or remove a restaurant from favourites.
    function toggleFavorite(id) {
        if (!requireCustomerLogin()) {
            return;
        }

        setFavorites((previous) =>
            previous.includes(id)
                ? previous.filter((item) => item !== id)
                : [...previous, id]
        );
    }

    // Show favourites only after login.
    function handleFavoritesFilter() {
        if (!requireCustomerLogin()) {
            return;
        }

        setShowFavorites((previous) => !previous);
    }

    // Navigate to restaurant listings.
    function scrollToRestaurants() {
        document.getElementById("restaurants")?.scrollIntoView({
            behavior: "smooth",
            block: "start",
        });
    }

    // Open support only after customer login.
    function openCustomerSupport() {
        if (!requireCustomerLogin()) {
            return;
        }

        navigate("/help-support");
    }

    return (
        <main className="customer-home">

            {/* HOME SECTION */}
            <section id="home" className="foodswift-hero">
                <div className="hero-copy">
                    <span className="hero-eyebrow">
                        DISCOVER THE TASTE OF HYDERABAD
                    </span>

                    <h1>
                        Good food.
                        <br />
                        <span>Good mood.</span>
                    </h1>

                    <p>
                        Find your favourite restaurants and bring delicious
                        meals straight to your doorstep.
                    </p>

                    <div className="hero-search">
                        <span className="search-symbol">⌕</span>

                        <input
                            type="search"
                            placeholder="Search biryani, pizza, dosa or restaurants..."
                            value={search}
                            onChange={(event) =>
                                setSearch(event.target.value)
                            }
                            aria-label="Search restaurants or food items"
                        />

                        <button
                            type="button"
                            className={`voice-search-button ${
                                isListening ? "listening" : ""
                            }`}
                            onClick={
                                isListening
                                    ? stopListening
                                    : startListening
                            }
                            disabled={!isSupported}
                            aria-label={
                                isListening
                                    ? "Stop voice search"
                                    : "Start voice search"
                            }
                            aria-pressed={isListening}
                            title={
                                !isSupported
                                    ? "Voice search is not supported in this browser"
                                    : "Voice search"
                            }
                        >
                            <svg
                                viewBox="0 0 24 24"
                                aria-hidden="true"
                                width="21"
                                height="21"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            >
                                <rect
                                    x="9"
                                    y="2"
                                    width="6"
                                    height="12"
                                    rx="3"
                                />
                                <path d="M5 10v2a7 7 0 0 0 14 0v-2" />
                                <path d="M12 19v3M8 22h8" />
                            </svg>
                        </button>

                        <button
                            type="button"
                            className="find-food-button"
                            onClick={scrollToRestaurants}
                        >
                            Find food
                        </button>
                    </div>

                    {/* Voice language selection */}
                    <div className="voice-language-row">
                        <label htmlFor="voice-language">
                            Voice language
                        </label>

                        <select
                            id="voice-language"
                            value={language}
                            onChange={(event) =>
                                setLanguage(event.target.value)
                            }
                            disabled={isListening}
                        >
                            {SPEECH_LANGUAGES.map((item) => (
                                <option
                                    key={item.value}
                                    value={item.value}
                                >
                                    {item.label}
                                </option>
                            ))}
                        </select>
                    </div>

                    {/* Voice recognition feedback */}
                    {(isListening || interimTranscript || speechError) && (
                        <div
                            className={`voice-search-feedback ${
                                isListening ? "is-listening" : ""
                            }`}
                            role="status"
                            aria-live="polite"
                        >
                            {isListening && (
                                <span>Listening... Speak now.</span>
                            )}

                            {interimTranscript && (
                                <span>{interimTranscript}</span>
                            )}

                            {speechError && (
                                <span className="voice-error" role="alert">
                                    {speechError}
                                </span>
                            )}
                        </div>
                    )}

                    {!isSupported && (
                        <p className="voice-unsupported">
                            Voice search is unavailable in this browser.
                            Try Google Chrome.
                        </p>
                    )}

                    <div className="hero-trust">
                        <span>Fresh choices</span>
                        <span>Local restaurants</span>
                        <span>Easy ordering</span>
                    </div>
                </div>

                <div className="hero-image-wrap">
                    <img
                        src="https://i.pinimg.com/736x/96/27/fe/9627fe1ec0ac0831e0fd8ad88d03a988.jpg"
                        alt="A delicious plate of biryani"
                        className="hero-food-image"
                    />

                    <div className="hero-image-label">
                        <span className="hero-label-dot" />

                        <div>
                            <strong>Hyderabad favourites</strong>
                            <small>
                                Discover something delicious
                            </small>
                        </div>
                    </div>
                </div>
            </section>

            {/* EXPLORE CATEGORIES SECTION */}
            <section id="categories" className="category-section">
                <div className="category-heading">
                    <div>
                        <h2>Explore Categories</h2>
                        <p>Find your favourite food</p>
                    </div>

                    <div className="category-arrows">
                        <button
                            type="button"
                            className="category-arrow"
                            onClick={() => slideCategories(-1)}
                            aria-label="Previous categories"
                        >
                            &#8592;
                        </button>

                        <button
                            type="button"
                            className="category-arrow"
                            onClick={() => slideCategories(1)}
                            aria-label="Next categories"
                        >
                            &#8594;
                        </button>
                    </div>
                </div>

                <div
                    className="category-grid"
                    ref={categorySliderRef}
                >
                    {categories.map((category) => (
                        <button
                            type="button"
                            className={`category-card ${
                                selectedCategory === category.name
                                    ? "active"
                                    : ""
                            }`}
                            key={category.name}
                            onClick={() => {
                                setSearch("");

                                setSelectedCategory(
                                    selectedCategory === category.name
                                        ? "All"
                                        : category.name
                                );

                                scrollToRestaurants();
                            }}
                        >
                            <img
                                src={category.image}
                                alt={category.name}
                                loading="lazy"
                            />

                            <span>{category.name}</span>
                        </button>
                    ))}
                </div>
            </section>


            {/* PERSONALIZED FOOD RECOMMENDATIONS */}
            {!search.trim() && (
                <section className="recommendation-section">
                    <div className="recommendation-heading">
                        <div>
                            <span className="section-kicker">
                                HANDPICKED FOR YOU
                            </span>

                            <h2>Recommended for You</h2>

                            <p>
                                Discover delicious dishes selected
                                for your taste.
                            </p>
                        </div>
                    </div>

                    {loadingRecommendations && (
                        <div className="recommendation-loading">
                            <div className="recommendation-skeleton" />
                            <div className="recommendation-skeleton" />
                            <div className="recommendation-skeleton" />
                        </div>
                    )}

                    {!loadingRecommendations &&
                        recommendationError && (
                            <p className="restaurant-error">
                                {recommendationError}
                            </p>
                        )}

                    {!loadingRecommendations &&
                        !recommendationError &&
                        recommendedItems.length === 0 && (
                            <p className="restaurant-message">
                                No recommendations available right now.
                            </p>
                        )}

                    {!loadingRecommendations &&
                        !recommendationError &&
                        recommendedItems.length > 0 && (
                            <div className="recommendation-grid">
                                {recommendedItems.map((item) => (
                                    <article
                                        className="recommendation-card"
                                        key={item.id}
                                    >
                                        <div className="recommendation-image-wrap">
                                            <img
                                                src={
                                                    item.image ||
                                                    "/images/restaurant-placeholder.jpg"
                                                }
                                                alt={item.name}
                                                loading="lazy"
                                                onError={(event) => {
                                                    event.currentTarget.onerror = null;
                                                    event.currentTarget.src =
                                                        "/images/restaurant-placeholder.jpg";
                                                }}
                                            />

                                            <span
                                                className={`food-type-indicator ${
                                                    item.food_type === "veg"
                                                        ? "veg"
                                                        : "non-veg"
                                                }`}
                                            >
                                                {item.food_type === "veg"
                                                    ? "VEG"
                                                    : "NON-VEG"}
                                            </span>
                                        </div>

                                        <div className="recommendation-content">
                                            <h3>{item.name}</h3>

                                            <p className="recommendation-restaurant">
                                                {item.restaurant_name}
                                            </p>

                                            <p className="recommendation-category">
                                                {item.category}
                                            </p>

                                            <div className="recommendation-meta">
                                                <strong>
                                                    ₹{item.price}
                                                </strong>

                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        navigate(
                                                            `/menu?restaurant=${item.restaurant}`
                                                        )
                                                    }
                                                >
                                                    View Menu
                                                    <span aria-hidden="true">
                                                        →
                                                    </span>
                                                </button>
                                            </div>
                                        </div>
                                    </article>
                                ))}
                            </div>
                        )}
                </section>
            )}


            {/* FOOD SEARCH RESULTS */}
            {search.trim() && (
                <section className="food-search-section">
                    <div className="restaurant-section-header">
                        <div>
                            <span className="section-kicker">
                                FOOD SEARCH RESULTS
                            </span>

                            <h2>Food matching "{search}"</h2>

                            <p>
                                Discover dishes available at FoodSwift
                                restaurants.
                            </p>
                        </div>
                    </div>

                    {loadingFoodItems && (
                        <p className="restaurant-message">
                            Searching food items...
                        </p>
                    )}

                    {foodSearchError && (
                        <p className="restaurant-error">
                            {foodSearchError}
                        </p>
                    )}

                    {!loadingFoodItems &&
                        !foodSearchError &&
                        foodItems.length === 0 && (
                            <p className="restaurant-message">
                                No dishes found for "{search}".
                                Try another food name.
                            </p>
                        )}

                    {!loadingFoodItems && foodItems.length > 0 && (
                        <div className="restaurant-grid">
                            {foodItems.map((item) => (
                                <article
                                    className="restaurant-card"
                                    key={item.id}
                                >
                                    <div className="restaurant-image-wrap">
                                        <img
                                            className="restaurant-image"
                                            src={
                                                item.image ||
                                                "/images/restaurant-placeholder.jpg"
                                            }
                                            alt={item.name}
                                            onError={(event) => {
                                                event.currentTarget.onerror = null;
                                                event.currentTarget.src =
                                                    "/images/restaurant-placeholder.jpg";
                                            }}
                                        />

                                        <span className="restaurant-status restaurant-open">
                                            Available
                                        </span>
                                    </div>

                                    <div className="restaurant-card-content">
                                        <h3>{item.name}</h3>

                                        <p className="restaurant-cuisine">
                                            {item.restaurant_name}
                                        </p>

                                        <p className="restaurant-location">
                                            {item.category}
                                        </p>

                                        <div className="restaurant-card-meta">
                                            <span>₹{item.price}</span>

                                            <span>
                                                {item.food_type === "veg"
                                                    ? "Vegetarian"
                                                    : "Non-Vegetarian"}
                                            </span>
                                        </div>

                                        <button
                                            type="button"
                                            className="view-menu-button"
                                            onClick={() =>
                                                navigate(
                                                    `/menu?restaurant=${item.restaurant}`
                                                )
                                            }
                                        >
                                            View Restaurant Menu →
                                        </button>
                                    </div>
                                </article>
                            ))}
                        </div>
                    )}
                </section>
            )}

            {/* RESTAURANTS SECTION */}
            <section
                id="restaurants"
                className="restaurant-section"
            >
                <div className="restaurant-section-header">
                    <div>
                        <span className="section-kicker">
                            DISCOVER YOUR NEXT FAVOURITE
                        </span>

                        <h2>
                            {showFavorites
                                ? "Your Favourite Restaurants"
                                : "Popular Restaurants Near You"}
                        </h2>

                        <p>
                            Discover delicious food from local restaurants.
                        </p>
                    </div>

                    <button
                        type="button"
                        className={`favorites-filter ${
                            showFavorites ? "active" : ""
                        }`}
                        onClick={handleFavoritesFilter}
                    >
                        ♥ {showFavorites ? "Show All" : "Favourites"}
                    </button>
                </div>

                {loadingRestaurants && (
                    <p className="restaurant-message">
                        Loading restaurants...
                    </p>
                )}

                {!loadingRestaurants && restaurantError && (
                    <p className="restaurant-error">
                        {restaurantError}
                    </p>
                )}

                {!loadingRestaurants &&
                    !restaurantError &&
                    filteredRestaurants.length === 0 &&
                    (!search.trim() ||
                        selectedCategory !== "All" ||
                        showFavorites) && (
                        <p className="restaurant-message">
                            {showFavorites
                                ? "You haven't added any favourite restaurants yet."
                                : selectedCategory !== "All"
                                ? "No restaurants found in this category."
                                : "No restaurants available right now."}
                        </p>
                    )}

                {!loadingRestaurants &&
                    !restaurantError &&
                    filteredRestaurants.length > 0 && (
                        <div className="restaurant-grid">
                            {filteredRestaurants.map((restaurant) => {
                                const isFavorite = favorites.includes(
                                    restaurant.id
                                );

                                const restaurantLocation = [
                                    restaurant.address,
                                    restaurant.city,
                                ]
                                    .filter(Boolean)
                                    .join(", ");

                                return (
                                    <article
                                        className="restaurant-card"
                                        key={restaurant.id}
                                    >
                                        <div className="restaurant-image-wrap">
                                            <img
                                                className="restaurant-image"
                                                src={
                                                    restaurant.image ||
                                                    "/images/restaurant-placeholder.jpg"
                                                }
                                                alt={restaurant.name}
                                                loading="lazy"
                                                onError={(event) => {
                                                    event.currentTarget.onerror = null;
                                                    event.currentTarget.src =
                                                        "/images/restaurant-placeholder.jpg";
                                                }}
                                            />

                                            <span
                                                className={`restaurant-status ${
                                                    restaurant.is_open
                                                        ? "restaurant-open"
                                                        : "restaurant-closed"
                                                }`}
                                            >
                                                {restaurant.is_open
                                                    ? "Open now"
                                                    : "Closed"}
                                            </span>

                                            <button
                                                type="button"
                                                className={`restaurant-favorite ${
                                                    isFavorite
                                                        ? "selected"
                                                        : ""
                                                }`}
                                                onClick={() =>
                                                    toggleFavorite(
                                                        restaurant.id
                                                    )
                                                }
                                                aria-label={
                                                    isFavorite
                                                        ? "Remove from favourites"
                                                        : "Add to favourites"
                                                }
                                                aria-pressed={isFavorite}
                                            >
                                                {isFavorite ? "♥" : "♡"}
                                            </button>
                                        </div>

                                        <div className="restaurant-card-content">
                                            <h3>{restaurant.name}</h3>

                                            <p className="restaurant-cuisine">
                                                {restaurant.cuisine ||
                                                    "Local cuisine"}
                                            </p>

                                            {restaurantLocation && (
                                                <p className="restaurant-location">
                                                    <span>⌖</span>{" "}
                                                    {restaurantLocation}
                                                </p>
                                            )}

                                            <div className="restaurant-card-meta">
                                                {restaurant.rating != null && (
                                                    <span className="restaurant-rating">
                                                        ★ {restaurant.rating}
                                                        {restaurant.review_count != null &&
                                                            ` (${restaurant.review_count})`}
                                                    </span>
                                                )}

                                                {restaurant.delivery_time && (
                                                    <span>
                                                        ◷ {restaurant.delivery_time}
                                                    </span>
                                                )}

                                                {(
                                                    restaurant.average_cost_for_one ??
                                                    restaurant.cost_for_one
                                                ) != null && (
                                                    <span>
                                                        ₹
                                                        {restaurant.average_cost_for_one ??
                                                            restaurant.cost_for_one}{" "}
                                                        for one
                                                    </span>
                                                )}
                                            </div>

                                            <button
                                                type="button"
                                                className="view-menu-button"
                                                onClick={() =>
                                                    navigate(
                                                        `/menu?restaurant=${restaurant.id}`
                                                    )
                                                }
                                            >
                                                View Menu →
                                            </button>
                                        </div>
                                    </article>
                                );
                            })}
                        </div>
                    )}
            </section>

            {/* PROMO SECTION */}
            <section className="foodswift-promo">
                <div>
                    <span className="section-kicker">
                        YOUR NEXT FAVOURITE MEAL
                    </span>

                    <h2>
                        Great food starts with a great choice.
                    </h2>

                    <p>
                        Explore local restaurants with FoodSwift.
                    </p>
                </div>

                <button
                    type="button"
                    onClick={scrollToRestaurants}
                >
                    Explore restaurants →
                </button>
            </section>

            {/* FOOTER */}
            <footer className="foodswift-footer">
                <div className="footer-brand">
                    <strong>
                        Food<span>Swift</span>
                    </strong>

                    <p>Your Food. Your Way. Your Swift.</p>
                </div>

                <p>Discover local food. Order with ease.</p>

                <div className="footer-links">
                    <button
                        type="button"
                        onClick={openCustomerSupport}
                    >
                        Help & Support
                    </button>
                </div>

                <small>
                    © {new Date().getFullYear()} FoodSwift
                </small>
            </footer>

            {/* FLOATING CUSTOMER SUPPORT */}
            <button
                type="button"
                className="floating-support-button"
                onClick={openCustomerSupport}
                aria-label="Open FoodSwift Help and Support"
                title="FoodSwift Care"
            >
                <svg
                    viewBox="0 0 24 24"
                    width="23"
                    height="23"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                >
                    <path d="M3 13v-2a9 9 0 0 1 18 0v2" />
                    <path d="M5 13h2v6H5a2 2 0 0 1-2-2v-2a2 2 0 0 1 2-2Z" />
                    <path d="M17 13h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2v-6Z" />
                    <path d="M17 20c-.8 1-2 1.5-4 1.5" />
                </svg>

                <span>Help & Support</span>
            </button>
        </main>
    );
}

export default CustomerHome;
