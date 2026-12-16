import { status, priority, type EntityDefinition } from "./types.js";

export const PROJECTS_ENTITIES = {
  wbs_packages: {
    service: "projects", title: "Work packages", recordLabel: "work package", path: "wbs-packages", table: "wbs_packages", model: "wbsPackage",
    labelKey: "title", secondaryKey: "description", dateOrder: ["start_date", "end_date"],
    statuses: [status("Not started", "slate"), status("In progress", "amber"), status("Complete", "green"), status("On hold", "red")],
    fields: [
      { key: "title", label: "Package name", type: "text", required: true },
      { key: "description", label: "Scope", type: "longtext" },
      { key: "code", label: "WBS code", type: "text", required: true, unique: true },
      { key: "discipline", label: "Discipline", type: "select", required: true, options: ["Civil", "Structural", "Architectural", "MEP", "Utilities"] },
      { key: "area", label: "Work area", type: "text" },
      { key: "budget", label: "Budget", type: "money", total: true },
      { key: "start_date", label: "Start", type: "date" },
      { key: "end_date", label: "Finish", type: "date" }
    ]
  },
  schedule_activities: {
    service: "projects", title: "Schedule activities", recordLabel: "activity", path: "schedule-activities", table: "schedule_activities", model: "scheduleActivity",
    labelKey: "title", secondaryKey: "description", dateOrder: ["start_date", "finish_date"],
    statuses: [status("Not started", "slate"), status("In progress", "amber"), status("On hold", "red"), status("Completed", "green"), status("Cancelled", "slate")],
    fields: [
      { key: "title", label: "Activity", type: "text", required: true },
      { key: "description", label: "Notes", type: "longtext" },
      { key: "wbs_package_id", label: "Work package (old list)", type: "ref", ref: "wbs_packages" },
      { key: "wbs_node_id", label: "WBS item", type: "text" },
      { key: "start_date", label: "Start", type: "date", required: true },
      { key: "finish_date", label: "Finish", type: "date", required: true },
      { key: "percent_complete", label: "% complete", type: "number", max: 100 },
      { key: "responsible", label: "Responsible", type: "text" }
    ]
  },
  support_requests: {
    service: "projects", title: "Support requests", recordLabel: "support request", path: "support-requests", table: "support_requests", model: "supportRequest",
    labelKey: "title", secondaryKey: "description",
    statuses: [status("Open", "red"), status("In progress", "amber"), status("Resolved", "green")],
    fields: [
      { key: "title", label: "Subject", type: "text", required: true },
      { key: "description", label: "Description", type: "longtext" },
      { key: "category", label: "Category", type: "select", required: true, options: ["Access", "Data issue", "How-to", "Bug"] },
      { key: "priority", label: "Priority", type: "select", required: true, options: priority },
      { key: "contact", label: "Contact", type: "text" }
    ]
  }
} as const satisfies Record<string, EntityDefinition>;
