import type { ChangeType } from "@/lib/types";

export interface SentenceInput {
  change_type: ChangeType;
  /** schema.table.column */
  column: string;
  value?: string | null;
  currentDataType?: string | null;
  proposed_name?: string | null;
  proposed_data_type?: string | null;
}

/** The one plain sentence describing a change; mirrors public._change_summary() in the database. */
export function changeSentence(s: SentenceInput): string {
  const table = s.column.split(".").slice(0, -1).join(".");
  const col = s.column.split(".").pop() ?? s.column;
  switch (s.change_type) {
    case "rename_value":
      return `Rename value "${s.value ?? "?"}" to "${s.proposed_name || "?"}" in ${table}.${col}`;
    case "rename_field":
      return `Rename column ${s.column} to ${s.proposed_name || "?"}`;
    case "remove_field":
      return `Remove column ${s.column}`;
    case "change_data_type":
      return `Change the data type of ${s.column} from ${s.currentDataType ?? "?"} to ${s.proposed_data_type || "?"}`;
    default:
      return `Change how ${s.column} is calculated (report side only, no database change)`;
  }
}
