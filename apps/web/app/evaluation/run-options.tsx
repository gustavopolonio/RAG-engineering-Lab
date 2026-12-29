import { modelLabel, textModels } from "../ui/format";

export function RunOptions({ disabled }: { disabled?: boolean }) {
  return (
    <div className="two-columns">
      <label className="field">
        <span>Judge model</span>
        <select name="judgeModel" defaultValue={textModels[0]} disabled={disabled}>
          {textModels.map((model) => (
            <option key={model} value={model}>
              {modelLabel(model)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Concurrent cases</span>
        <select name="concurrency" defaultValue="4" disabled={disabled}>
          {[1, 2, 3, 4].map((count) => (
            <option key={count} value={count}>
              {count}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export function readRunOptions(form: FormData) {
  return {
    judgeModel: String(form.get("judgeModel")),
    concurrency: Number(form.get("concurrency")),
  };
}
