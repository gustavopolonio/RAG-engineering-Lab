export function Feedback({ feedback }: { feedback?: { error: boolean; message: string } }) {
  if (!feedback) return null;
  return (
    <p
      className={feedback.error ? "notice error" : "notice success"}
      role={feedback.error ? "alert" : "status"}
    >
      {feedback.message}
    </p>
  );
}

export function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="notice error" role="alert">
      {message}{" "}
      <button className="text-button" type="button" onClick={retry}>
        Retry
      </button>
    </div>
  );
}
