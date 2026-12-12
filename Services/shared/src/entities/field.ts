import { status, priority, type EntityDefinition } from "./types.js";

export const FIELD_ENTITIES = {
  progress_entries: {
    service: "field", title: "Progress entries", recordLabel: "progress entry", path: "progress-entries", table: "progress_entries", model: "progressEntry",
    labelKey: "title", secondaryKey: "description",
    statuses: [status("Draft", "slate"), status("Submitted", "amber"), status("Approved", "green")],
    fields: [
      { key: "title", label: "Activity", type: "text", required: true },
      { key: "description", label: "Remarks", type: "longtext" },
      { key: "report_date", label: "Date", type: "date", required: true },
      { key: "wbs_code", label: "WBS code", type: "text" },
      { key: "planned_qty", label: "Planned qty", type: "number" },
      { key: "actual_qty", label: "Actual qty", type: "number", required: true },
      { key: "unit", label: "Unit", type: "text", required: true },
      { key: "percent_complete", label: "% complete", type: "number", max: 100 }
    ]
  },
  site_issues: {
    service: "field", title: "Issues & RFIs (Requests for Information)", recordLabel: "issue", path: "site-issues", table: "site_issues", model: "siteIssue",
    labelKey: "title", secondaryKey: "description",
    statuses: [status("Open", "red"), status("Response due", "amber"), status("Answered", "blue"), status("Closed", "green")],
    fields: [
      { key: "title", label: "Subject", type: "text", required: true },
      { key: "description", label: "Details", type: "longtext" },
      { key: "type", label: "Type", type: "select", required: true, options: ["RFI", "Site issue", "Safety observation", "Request"] },
      { key: "priority", label: "Priority", type: "select", required: true, options: priority },
      { key: "raised_by", label: "Raised by", type: "text" },
      { key: "assigned_to", label: "Assigned to", type: "text" },
      { key: "due_date", label: "Due", type: "date" }
    ]
  },
  inspections: {
    service: "field", title: "Inspections", recordLabel: "inspection", path: "inspections", table: "inspections", model: "inspection",
    labelKey: "title", secondaryKey: "description",
    statuses: [status("Scheduled", "blue"), status("Passed", "green"), status("Failed", "red"), status("Re-inspection", "amber")],
    fields: [
      { key: "title", label: "Inspection", type: "text", required: true },
      { key: "description", label: "Scope", type: "longtext" },
      { key: "inspection_type", label: "Type", type: "select", required: true, options: ["Hold point", "Witness point", "Surveillance", "Handover"] },
      { key: "location", label: "Location", type: "text", required: true },
      { key: "inspector", label: "Inspector", type: "text" },
      { key: "inspection_date", label: "Date", type: "date", required: true },
      { key: "defects", label: "Defects", type: "number", total: true }
    ]
  }
} as const satisfies Record<string, EntityDefinition>;
