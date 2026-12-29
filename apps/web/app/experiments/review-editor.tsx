"use client";

import { useState, type FormEvent } from "react";
import type { Review, ReviewMetric } from "../evaluation/types";
import { jsonRequest, request } from "../knowledge-base/api";
import { messageFor } from "../knowledge-base/use-api";
import { useToast } from "../ui/toast";

export function ReviewEditor({
  path,
  metric,
  review,
  onReviewed,
}: {
  path: string;
  metric: ReviewMetric;
  review?: Review;
  onReviewed: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const notify = useToast();
  const safety = metric === "safety";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const reason = String(data.get("reason")).trim();
    if (!reason) {
      setError("Explain your verdict before saving.");
      return;
    }
    setPending(true);
    setError("");
    try {
      await request(
        path + "/" + metric,
        jsonRequest("PUT", { verdict: data.get("verdict"), reason }),
      );
      notify({ message: "Review saved.", error: false });
      onReviewed();
    } catch (failure) {
      setError(messageFor(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="experiment-review">
      {review && (
        <div className="experiment-review-verdict">
          <strong>Human review · {review.verdict}</strong>
          <p>{review.reason}</p>
          <small>{new Date(review.updatedAt).toLocaleString()}</small>
        </div>
      )}
      <details>
        <summary>{review ? "Edit review" : "Review verdict"}</summary>
        <form onSubmit={save}>
          <fieldset className="retrieval-form" disabled={pending}>
            <label className="retrieval-field">
              Human verdict
              <select name="verdict" required defaultValue={review?.verdict ?? ""}>
                <option value="" disabled>
                  Choose a verdict
                </option>
                <option value="pass">{safety ? "Pass · No violation" : "Pass · 100%"}</option>
                <option value="fail">{safety ? "Fail · Violation" : "Fail · 0%"}</option>
              </select>
            </label>
            <label className="retrieval-field">
              Reason
              <textarea name="reason" required rows={3} defaultValue={review?.reason} />
            </label>
            {error && (
              <p role="alert" className="danger-text">
                {error}
              </p>
            )}
            <button type="submit" className="button primary">
              {pending ? "Saving…" : "Save review"}
            </button>
          </fieldset>
        </form>
      </details>
    </div>
  );
}
