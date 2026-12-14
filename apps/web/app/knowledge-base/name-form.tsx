import type { FormEvent } from "react";

export function NameForm({
  label,
  submit,
  value,
  pending,
  onSubmit,
}: {
  label: string;
  submit: string;
  value?: string;
  pending: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const inputId = label.toLowerCase().replaceAll(" ", "-");
  return (
    <form className="name-form" onSubmit={onSubmit}>
      <label htmlFor={inputId}>{label}</label>
      <input
        id={inputId}
        name="name"
        defaultValue={value}
        required
        placeholder="Enter a name"
        disabled={pending}
      />
      <button className="button primary" type="submit" disabled={pending}>
        {pending ? "Saving…" : submit}
      </button>
    </form>
  );
}
