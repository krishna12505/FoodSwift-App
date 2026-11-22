
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import "./OrderRating.css";
import API_BASE_URL from "../config/api";



function OrderRating() {
  const { orderId } = useParams();
  const navigate = useNavigate();

  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [review, setReview] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [alreadyRated, setAlreadyRated] = useState(false);

  useEffect(() => {
    async function loadFeedback() {
      try {
        const token = localStorage.getItem("accessToken");

        if (!token) {
          setError("Please log in to rate your order.");
          return;
        }

        const response = await fetch(
          `${API_BASE_URL}/reviews/order/${orderId}/feedback/`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            data.detail || "Unable to load order feedback."
          );
        }

        if (data.has_rated) {
          setAlreadyRated(true);
          setRating(data.feedback?.rating || 0);
          setReview(data.feedback?.review || "");
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }

    loadFeedback();
  }, [orderId]);

  async function handleSubmit(event) {
    event.preventDefault();

    if (!rating) {
      setError("Please select a star rating.");
      return;
    }

    setError("");
    setSubmitting(true);

    try {
      const token = localStorage.getItem("accessToken");

      const response = await fetch(
        `${API_BASE_URL}/reviews/order/${orderId}/feedback/`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            rating,
            review: review.trim(),
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.detail ||
          data.message ||
          "Unable to submit your rating."
        );
      }

      setSuccess(true);
      setAlreadyRated(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const displayedRating = hoverRating || rating;

  if (loading) {
    return (
      <main className="rating-page">
        <div className="rating-card">
          <p>Loading your order...</p>
        </div>
      </main>
    );
  }

  return (
    <main className="rating-page">
      <section className="rating-card">
        <div className="rating-logo">FoodSwift</div>

        <div className="rating-success-icon">
          {success || alreadyRated ? "✓" : "★"}
        </div>

        <p className="rating-eyebrow">
          ORDER #{orderId}
        </p>

        <h1>
          {success
            ? "Thank you for your feedback!"
            : alreadyRated
            ? "You've already rated this order"
            : "How was your experience?"}
        </h1>

        <p className="rating-description">
          {success
            ? "Your feedback has been successfully saved."
            : "Your feedback helps us improve FoodSwift."}
        </p>

        {alreadyRated && !success ? (
          <div className="rating-existing">
            <div className="rating-stars">
              {"★".repeat(rating)}
              {"☆".repeat(5 - rating)}
            </div>
            <p>{review || "No written review provided."}</p>
          </div>
        ) : !success ? (
          <form onSubmit={handleSubmit}>
            <label className="rating-label">
              Rate your order
            </label>

            <div className="rating-stars">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  className={`rating-star ${
                    star <= displayedRating ? "active" : ""
                  }`}
                  onClick={() => setRating(star)}
                  onMouseEnter={() => setHoverRating(star)}
                  onMouseLeave={() => setHoverRating(0)}
                  aria-label={`${star} star${star > 1 ? "s" : ""}`}
                >
                  ★
                </button>
              ))}
            </div>

            <p className="rating-hint">
              {displayedRating === 0
                ? "Select your rating"
                : ["", "Poor", "Fair", "Good", "Very Good", "Excellent"][
                    displayedRating
                  ]}
            </p>

            <label
              className="rating-label"
              htmlFor="rating-review"
            >
              Write your review (optional)
            </label>

            <textarea
              id="rating-review"
              value={review}
              onChange={(event) => setReview(event.target.value)}
              placeholder="Tell us about your experience..."
              rows={5}
            />

            {error && (
              <p className="rating-error" role="alert">
                {error}
              </p>
            )}

            <button
              type="submit"
              className="rating-submit"
              disabled={submitting}
            >
              {submitting ? "Submitting..." : "Submit Feedback"}
            </button>
          </form>
        ) : (
          <button
            className="rating-submit"
            onClick={() => navigate("/my-orders")}
          >
            View My Orders
          </button>
        )}

        {error && alreadyRated && (
          <p className="rating-error">{error}</p>
        )}

        {!alreadyRated && (
          <button
            className="rating-back"
            onClick={() => navigate("/my-orders")}
          >
            Back to My Orders
          </button>
        )}
      </section>
    </main>
  );
}

export default OrderRating;
