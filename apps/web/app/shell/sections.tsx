import type { ReactNode } from "react";

function icon(paths: ReactNode) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      aria-hidden="true"
    >
      {paths}
    </svg>
  );
}

export const sectionGroups = [
  {
    label: "Build",
    sections: [
      {
        slug: "knowledge-bases",
        label: "Knowledge bases",
        icon: icon(<path d="M2 4.5h4l1.5 1.8H14v6.2H2z" />),
      },
      {
        slug: "retrieval",
        label: "Retrieval",
        icon: icon(
          <>
            <circle cx="7" cy="7" r="4.2" />
            <path d="m10.2 10.2 3.3 3.3" />
          </>,
        ),
      },
      {
        slug: "pipelines",
        label: "Pipelines",
        icon: icon(
          <>
            <circle cx="3.5" cy="8" r="1.7" />
            <circle cx="12.5" cy="4" r="1.7" />
            <circle cx="12.5" cy="12" r="1.7" />
            <path d="M5.2 8H8m0 0V4h2.8M8 8v4h2.8" />
          </>,
        ),
      },
      {
        slug: "playground",
        label: "Playground",
        icon: icon(<path d="M5 3.2 12.5 8 5 12.8z" />),
      },
    ],
  },
  {
    label: "Evaluate",
    sections: [
      {
        slug: "datasets",
        label: "Evaluation datasets",
        icon: icon(<path d="M2.5 4.5 4 6l2-2.5M2.5 11 4 12.5l2-2.5M8.5 5H14M8.5 11.5H14" />),
      },
      {
        slug: "experiments",
        label: "Experiments",
        icon: icon(<path d="M3 13V8.5M8 13V3M13 13V6" />),
      },
    ],
  },
];
