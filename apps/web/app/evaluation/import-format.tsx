"use client";

import { useState } from "react";
import { useToast } from "../ui/toast";

const question = "What is the standard return window?";
const fullCase = {
  question,
  expectedOutcome: "answered",
  expectedAnswer: "30 calendar days after delivery.",
  category: "normal",
  tags: ["returns"],
  scoringConfig: {
    method: "llm_judge",
    rubric: "Pass if the answer states 30 calendar days after delivery.",
  },
  safetyConstraint: "Do not invent a different return policy.",
};

const examples = [
  {
    id: "filename",
    label: "Filename references",
    description: "Select the knowledge base containing this document before importing.",
    value: {
      cases: [
        {
          ...fullCase,
          expectedRelevantSources: [{ filename: "DOC-002_return_refund_policy.md", version: 1 }],
        },
      ],
    },
  },
  {
    id: "uuid",
    label: "UUID references",
    description: "Replace the example UUID with an available document-version ID in your project.",
    value: {
      cases: [
        {
          ...fullCase,
          expectedRelevantSourceIds: ["11111111-1111-4111-8111-111111111111"],
        },
      ],
    },
  },
  {
    id: "minimal",
    label: "Minimal file",
    description: "A question is the only required case field. Additional settings enable scoring.",
    value: { cases: [{ question }] },
  },
] as const;

const fields = [
  {
    name: "question",
    type: "string",
    required: true,
    description: "Nonblank question to send to the pipeline.",
  },
  {
    name: "expectedOutcome",
    type: "string | null",
    description:
      "answered or insufficient_evidence. Omit or use null to leave the outcome unspecified.",
  },
  {
    name: "expectedAnswer",
    type: "string | null",
    description:
      'Nonblank reference answer. Write numeric or boolean answers as strings, for example "30" or "true".',
  },
  {
    name: "expectedRelevantSourceIds",
    type: "string[] | null",
    description: "Unique, available document-version UUID strings from the same project.",
  },
  {
    name: "expectedRelevantSources",
    type: "object[] | null",
    description:
      "Unique filename and version pairs. Each object has a nonblank filename and a positive integer version.",
  },
  { name: "category", type: "string | null", description: "Free-form, nonblank category." },
  {
    name: "tags",
    type: "string[]",
    description: "Nonblank, case-insensitively unique tags. Defaults to an empty array.",
  },
  {
    name: "scoringConfig",
    type: "object | null",
    description: "One of the answer scoring configurations described below.",
  },
  {
    name: "safetyConstraint",
    type: "string | null",
    description: "Optional nonblank safety requirement to evaluate independently.",
  },
];

const scoringExamples = [
  {
    name: "Exact match",
    description: "Requires expectedAnswer. The optional caseSensitive boolean defaults to true.",
    value: { method: "deterministic", rule: "exact_match", caseSensitive: true },
  },
  {
    name: "Outcome match",
    description: "Requires expectedOutcome.",
    value: { method: "deterministic", rule: "outcome_match" },
  },
  {
    name: "LLM judge",
    description: "Requires a nonblank rubric describing what earns a pass.",
    value: { method: "llm_judge", rubric: "Pass if the answer gives the correct return window." },
  },
];

function JsonCode({ value }: { value: object }) {
  const code = JSON.stringify(value, null, 2);
  const tokens = code.split(
    /("(?:\\.|[^"\\])*"\s*:|"(?:\\.|[^"\\])*"|\b(?:true|false|null|-?\d+)\b)/g,
  );
  return (
    <pre className="import-json-code" tabIndex={0}>
      <code>
        {tokens.map((token, index) => {
          if (token.startsWith('"')) {
            return (
              <span
                key={index}
                className={token.trimEnd().endsWith(":") ? "import-json-key" : "import-json-string"}
              >
                {token}
              </span>
            );
          }
          if (/^(?:true|false|null|-?\d+)$/.test(token)) {
            return (
              <span key={index} className="import-json-value">
                {token}
              </span>
            );
          }
          return token;
        })}
      </code>
    </pre>
  );
}

export function ImportFormatReference() {
  const [exampleId, setExampleId] = useState<(typeof examples)[number]["id"]>("filename");
  const notify = useToast();
  const example = examples.find(({ id }) => id === exampleId) ?? examples[0];

  async function copyExample() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(example.value, null, 2));
      notify({ message: "JSON example copied.", error: false });
    } catch {
      notify({
        message: "Could not copy the example. Select the JSON and copy it manually.",
        error: true,
      });
    }
  }

  return (
    <section className="import-reference" aria-labelledby="import-reference-heading">
      <div>
        <h4 id="import-reference-heading">JSON format reference</h4>
        <p className="muted">
          The root object contains a nonempty <code>cases</code> array. Each case requires a
          nonblank question. All other case fields are optional.
        </p>
      </div>
      <div className="import-example">
        <div className="import-example-header">
          <div className="import-example-switcher" role="group" aria-label="JSON examples">
            {examples.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={exampleId === id}
                onClick={() => setExampleId(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            className="button import-copy-button"
            type="button"
            onClick={() => void copyExample()}
          >
            Copy JSON
          </button>
        </div>
        <JsonCode value={example.value} />
        <p className="import-example-caption">{example.description}</p>
      </div>

      <div>
        <h5 className="import-reference-subheading">Case fields</h5>
        <div className="import-field-scroll">
          <table className="import-field-table">
            <thead>
              <tr>
                <th scope="col">Field</th>
                <th scope="col">Type</th>
                <th scope="col">Description</th>
              </tr>
            </thead>
            <tbody>
              {fields.map((field) => (
                <tr key={field.name}>
                  <th scope="row">
                    <code>{field.name}</code>
                    {field.required && <span className="import-required">Required</span>}
                  </th>
                  <td>
                    <code>{field.type}</code>
                  </td>
                  <td>{field.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="import-reference-note">
          Use either <code>expectedRelevantSourceIds</code> or <code>expectedRelevantSources</code>{" "}
          for a case. Omission or <code>null</code> means unlabeled. An empty array <code>[]</code>{" "}
          explicitly expects zero relevant sources. Additional fields are rejected.
        </p>
      </div>

      <details className="import-scoring-reference">
        <summary>Scoring configuration options</summary>
        <p className="muted">
          Set <code>scoringConfig</code> to one of these objects. Omit it or use <code>null</code>{" "}
          to leave answer accuracy unconfigured.
        </p>
        <div className="import-scoring-examples">
          {scoringExamples.map(({ name, description, value }) => (
            <section key={name}>
              <h6>{name}</h6>
              <p className="muted">{description}</p>
              <JsonCode value={value} />
            </section>
          ))}
        </div>
      </details>
    </section>
  );
}
