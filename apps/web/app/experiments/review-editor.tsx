"use client";

import { useState, type FormEvent } from "react";
import type { Review, ReviewMetric } from "../evaluation/types";
import { jsonRequest, request } from "../knowledge-base/api";
import { messageFor } from "../knowledge-base/use-api";
import { formatDate } from "../ui/format";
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
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const notify = useToast();
  const safety = metric === "safety";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const verdict = String(data.get("verdict"));
    const reason = String(data.get("reason")).trim();
    if (!verdict || !reason) {
      setError(verdict ? "Explain your verdict before saving." : "Choose a verdict.");
      return;
    }
    setPending(true);
    setError("");
    try {
      await request(path + "/" + metric, jsonRequest("PUT", { verdict, reason }));
      notify({ message: "Review saved.", error: false });
      setEditing(false);
      onReviewed();
    } catch (failure) {
      setError(messageFor(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {review && (
        <div className="review">
          <strong>Human review: {review.verdict}</strong>
          <p className="pre-line">{review.reason}</p>
          <p className="hint">{formatDate(review.updatedAt)}</p>
        </div>
      )}
      {!editing && (
        <button className="text-button" type="button" onClick={() => setEditing(true)}>
          {review ? "Edit review" : "Review verdict"}
        </button>
      )}
      {editing && (
        <form onSubmit={save} noValidate>
          <fieldset className="review-form" disabled={pending}>
            <label className="field">
              <span>Your verdict</span>
              <select name="verdict" defaultValue={review?.verdict ?? ""} autoFocus>
                <option value="">Choose a verdict</option>
                <option value="pass">{safety ? "Pass, no violation" : "Pass, 100%"}</option>
                <option value="fail">{safety ? "Fail, violation" : "Fail, 0%"}</option>
              </select>
            </label>
            <label className="field">
              <span>Reason</span>
              <textarea name="reason" rows={3} defaultValue={review?.reason} />
            </label>
            {error && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
            <div className="button-row">
              <button className="button primary" type="submit">
                {pending ? "Saving…" : "Save review"}
              </button>
              <button
                className="button"
                type="button"
                onClick={() => {
                  setEditing(false);
                  setError("");
                }}
              >
                Cancel
              </button>
            </div>
          </fieldset>
        </form>
      )}
    </>
  );
}
