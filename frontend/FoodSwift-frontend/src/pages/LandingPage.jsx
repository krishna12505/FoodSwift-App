
import { Link, useNavigate } from "react-router-dom";
import "./LandingPage.css";

function LandingPage({ openLogin, openRegister }) {
    const navigate = useNavigate();

    const goToCustomerHome = () => {
        navigate("/home");
    };

    return (
        <div className="landing-page">

            {/* =====================================
                NAVIGATION
            ===================================== */}

            <nav className="landing-nav">

                <Link to="/" className="landing-logo">
                    <img
                        src="/foodswifticon.png"
                        alt="FoodSwift Logo"
                        className="landing-logo-image"
                    />

                    <span className="landing-brand-name">
                        Food<span>Swift</span>
                    </span>
                </Link>

                <div className="landing-nav-links">
                    <a href="#about">About Us</a>
                    <a href="#features">Our Features</a>
                    <a href="#partners">Partner With Us</a>
                </div>

                <div className="landing-nav-actions">
                    <button
                        type="button"
                        className="landing-login"
                        onClick={openLogin}
                    >
                        Log In
                    </button>

                    <button
                        type="button"
                        className="landing-signup"
                        onClick={openRegister}
                    >
                        Sign Up
                    </button>
                </div>

            </nav>

            {/* =====================================
                HERO SECTION
            ===================================== */}

            <section className="landing-hero" id="home">

                <div className="landing-hero-content">

                    <span className="landing-eyebrow">
                        YOUR FOOD. YOUR WAY. YOUR SWIFT.
                    </span>

                    <h1>
                        Good food.
                        <br />
                        Great moments.
                        <br />
                        <span>Delivered Swift.</span>
                    </h1>

                    <p>
                        Discover amazing restaurants, explore delicious
                        cuisines and get your favourite food delivered
                        right to your doorstep.
                    </p>

                    <div className="landing-hero-actions">

                        <button
                            type="button"
                            onClick={goToCustomerHome}
                            className="landing-primary-button"
                        >
                            Explore FoodSwift
                        </button>

                        <button
                            type="button"
                            onClick={openLogin}
                            className="landing-secondary-button"
                        >
                            Sign In
                        </button>

                    </div>

                    <div className="landing-trust">
                        <span>Fresh Food</span>
                        <span>Easy Ordering</span>
                        <span>Swift Delivery</span>
                    </div>

                </div>

                <div className="landing-hero-image">

                    <img
                        src="https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=1000&q=85"
                        alt="Delicious food"
                    />

                    <div className="landing-image-label">
                        <strong>Cravings?</strong>
                        <span>We've got you covered!</span>
                    </div>

                </div>

            </section>

            {/* =====================================
                ABOUT SECTION
            ===================================== */}

            <section className="landing-about" id="about">

                <div className="landing-section-heading">
                    <span>ABOUT FOODSWIFT</span>

                    <h2>Bringing good food closer to you.</h2>

                    <p>
                        FoodSwift connects customers, restaurants and
                        delivery partners through one convenient platform.
                        We make discovering and ordering food simple.
                    </p>
                </div>

                <div className="landing-about-cards">

                    <article>
                        <div className="landing-card-icon">🍽️</div>
                        <h3>Discover</h3>
                        <p>
                            Explore restaurants, cuisines and delicious
                            dishes in one place.
                        </p>
                    </article>

                    <article>
                        <div className="landing-card-icon">🛒</div>
                        <h3>Order Easily</h3>
                        <p>
                            Enjoy a simple ordering experience with
                            convenient checkout.
                        </p>
                    </article>

                    <article>
                        <div className="landing-card-icon">🛵</div>
                        <h3>Get Delivered</h3>
                        <p>
                            Follow your order and enjoy convenient
                            food delivery.
                        </p>
                    </article>

                </div>

            </section>

            {/* =====================================
                IMPACT SECTION
            ===================================== */}

            <section className="landing-impact">

                <div>

                    <span>THE FOODSWIFT EXPERIENCE</span>

                    <h2>
                        More than food.
                        <br />
                        It's about bringing people together.
                    </h2>

                    <p>
                        From your favourite local restaurant to your
                        doorstep, FoodSwift makes every food moment
                        more convenient.
                    </p>

                    <button
                        type="button"
                        onClick={goToCustomerHome}
                        className="landing-primary-button"
                    >
                        Explore Restaurants
                    </button>

                </div>

                <div className="landing-impact-image">
                    <img
                        src="https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=1000&q=85"
                        alt="Freshly prepared food"
                    />
                </div>

            </section>

            {/* =====================================
                FEATURES SECTION
            ===================================== */}

            <section className="landing-features" id="features">

                <div className="landing-section-heading">
                    <span>WHY FOODSWIFT?</span>

                    <h2>Everything you need, in one place.</h2>

                    <p>
                        A convenient food ordering experience designed
                        around customers and our partners.
                    </p>
                </div>

                <div className="landing-feature-grid">

                    <article>
                        <span>01</span>
                        <h3>Restaurant Discovery</h3>
                        <p>Find restaurants and explore their menus.</p>
                    </article>

                    <article>
                        <span>02</span>
                        <h3>Smart Food Search</h3>
                        <p>Search for your favourite dishes with ease.</p>
                    </article>

                    <article>
                        <span>03</span>
                        <h3>Live Order Tracking</h3>
                        <p>Stay informed about your delivery progress.</p>
                    </article>

                    <article>
                        <span>04</span>
                        <h3>Secure Accounts</h3>
                        <p>Convenient account registration and login.</p>
                    </article>

                    <article>
                        <span>05</span>
                        <h3>Easy Payments</h3>
                        <p>A convenient checkout experience.</p>
                    </article>

                    <article>
                        <span>06</span>
                        <h3>Customer Support</h3>
                        <p>Get help when you need assistance.</p>
                    </article>

                </div>

            </section>

            {/* =====================================
                PARTNERS SECTION
            ===================================== */}

            <section className="landing-partners" id="partners">

                <div className="landing-section-heading">
                    <span>GROW WITH FOODSWIFT</span>

                    <h2>Be a part of our journey.</h2>

                    <p>
                        Join our growing network and build opportunities
                        with FoodSwift.
                    </p>
                </div>

                <div className="landing-partner-grid">

                    <article className="landing-partner-card restaurant-partner">

                        <div className="landing-card-icon">🏪</div>

                        <h3>Restaurant Partners</h3>

                        <p>
                            Bring your restaurant online, reach more
                            customers and grow your business.
                        </p>

                        <button type="button" onClick={openRegister}>
                            Register Your Restaurant →
                        </button>

                    </article>

                    <article className="landing-partner-card delivery-partner">

                        <div className="landing-card-icon">🛵</div>

                        <h3>Delivery Partners</h3>

                        <p>
                            Join FoodSwift's delivery network and
                            become part of our journey.
                        </p>

                        <button type="button" onClick={openRegister}>
                            Become a Delivery Partner →
                        </button>

                    </article>

                </div>

            </section>

            {/* =====================================
                FINAL CALL TO ACTION
            ===================================== */}

            <section className="landing-cta">

                <h2>Your next favourite meal is waiting.</h2>

                <p>
                    Join FoodSwift and discover a better way to enjoy food.
                </p>

                <button
                    type="button"
                    onClick={goToCustomerHome}
                >
                    Explore FoodSwift
                </button>

            </section>

            {/* =====================================
                FOOTER
            ===================================== */}

            <footer className="landing-footer">

                <div className="landing-footer-top">

                    <div className="landing-footer-brand">

                        <img
                            src="/foodswifticon.png"
                            alt="FoodSwift"
                        />

                        <h2>FoodSwift</h2>

                        <p>
                            Your food. Your way. Your Swift.
                        </p>

                    </div>

                    <div>
                        <h3>About FoodSwift</h3>
                        <a href="#about">About Us</a>
                        <a href="#features">Our Features</a>
                        <a href="#partners">Partner With Us</a>
                    </div>

                    <div>
                        <h3>For Partners</h3>

                        <button type="button" onClick={openRegister}>
                            Restaurant Registration
                        </button>

                        <button type="button" onClick={openRegister}>
                            Delivery Registration
                        </button>

                        <button type="button" onClick={openLogin}>
                            Partner Login
                        </button>
                    </div>

                    <div>
                        <h3>Learn More</h3>

                        <Link to="/help-support">
                            Help & Support
                        </Link>

                        <a href="#features">Our Services</a>
                        <a href="#about">Our Mission</a>
                    </div>

                    <div>
                        <h3>Account</h3>

                        <button type="button" onClick={openLogin}>
                            Log In
                        </button>

                        <button type="button" onClick={openRegister}>
                            Sign Up
                        </button>
                    </div>

                </div>

                <div className="landing-footer-bottom">

                    <p>
                        © {new Date().getFullYear()} FoodSwift.
                        All rights reserved.
                    </p>

                    <p>
                        Made with care for food lovers.
                    </p>

                </div>

            </footer>

        </div>
    );
}

export default LandingPage;
