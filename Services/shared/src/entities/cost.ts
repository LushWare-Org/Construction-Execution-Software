import { status, type EntityDefinition } from "./types.js";

export const COST_ENTITIES = {
  cost_items: {
    service: "cost", title: "Cost items", recordLabel: "cost item", path: "cost-items", table: "cost_items", model: "costItem",
    labelKey: "title", secondaryKey: "description", deleteAccess: "manage",
    statuses: [status("Planned", "slate"), status("Committed", "blue"), status("Invoiced", "amber"), status("Paid", "green")],
    fields: [
      { key: "title", label: "Cost item", type: "text", required: true },
      { key: "description", label: "Description", type: "longtext" },
      { key: "cost_code", label: "Cost code", type: "text", required: true, unique: true, max: 50 },
      { key: "category", label: "Category", type: "select", required: true, options: ["Labour", "Materials", "Equipment", "Subcontract", "Overheads"] },
      { key: "budget", label: "Budget", type: "money", required: true, total: true },
      { key: "committed", label: "Committed", type: "money", total: true },
      { key: "actual", label: "Actual", type: "money", total: true }
    ]
  }
} as const satisfies Record<string, EntityDefinition>;
