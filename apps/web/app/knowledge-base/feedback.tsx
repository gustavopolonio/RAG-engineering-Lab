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
