"use client";

import { useState } from "react";
import { Segments } from "../ui/display";
import type { CaseRow } from "./case-table";
import type { CaseInput } from "./types";

const everything = "";

export function useCategoryFilter<T extends CaseInput>(rows: CaseRow<T>[]) {
  const [category, setCategory] = useState(everything);
  const counts = new Map<string, number>();
  for (const { testCase } of rows) {
    const name = testCase.category?.trim();
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const active = counts.has(category) ? category : everything;
  const choices = [
    { id: everything, label: `All ${rows.length}` },
    ...[...counts].map(([name, count]) => ({
      id: name,
      label: `${name.charAt(0).toUpperCase()}${name.slice(1)} ${count}`,
    })),
  ];

  return {
    visible: active ? rows.filter(({ testCase }) => testCase.category?.trim() === active) : rows,
    showAll: () => setCategory(everything),
    filter: (
      <Segments
        label="Filter by category"
        choices={choices}
        value={active}
        onChange={setCategory}
      />
    ),
  };
}
