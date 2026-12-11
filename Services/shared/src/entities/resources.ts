import { status, type EntityDefinition } from "./types.js";

export const RESOURCES_ENTITIES = {
  suppliers: {
    service: "resources", title: "Suppliers", recordLabel: "supplier", path: "suppliers", table: "suppliers", model: "supplier",
    labelKey: "name", secondaryKey: "notes", deleteAccess: "manage",
    statuses: [status("Active", "green"), status("On hold", "amber"), status("Inactive", "slate")],
    fields: [
      { key: "name", label: "Supplier", type: "text", required: true, unique: true },
      { key: "notes", label: "Notes", type: "longtext" },
      { key: "category", label: "Category", type: "select", required: true, options: ["Materials", "Plant hire", "Subcontract", "Services"] },
      { key: "contact_name", label: "Contact", type: "text" },
      { key: "phone", label: "Phone", type: "text" },
      { key: "email", label: "Email", type: "text" }
    ]
  },
  purchase_orders: {
    service: "resources", title: "Purchase orders", recordLabel: "purchase order", path: "purchase-orders", table: "purchase_orders", model: "purchaseOrder",
    labelKey: "material", secondaryKey: "specification", deleteAccess: "manage", numbering: { key: "purchase_orders", field: "po_number" },
    statuses: [status("Requested", "slate"), status("Ordered", "blue"), status("In transit", "amber"), status("Delivered", "green"), status("Cancelled", "red")],
    fields: [
      { key: "material", label: "Material", type: "text", required: true },
      { key: "specification", label: "Specification", type: "longtext" },
      { key: "supplier_id", label: "Supplier", type: "ref", ref: "suppliers" },
      { key: "po_number", label: "PO number", type: "text", unique: true },
      { key: "quantity", label: "Quantity", type: "number", required: true },
      { key: "unit", label: "Unit", type: "text", required: true },
      { key: "order_value", label: "Order value", type: "money", total: true },
      { key: "required_date", label: "Required on site", type: "date" }
    ]
  },
  deliveries: {
    service: "resources", title: "Deliveries", recordLabel: "delivery", path: "deliveries", table: "deliveries", model: "delivery",
    labelKey: "delivery_note", secondaryKey: "remarks",
    statuses: [status("Accepted", "green"), status("Partial", "amber"), status("Rejected", "red")],
    fields: [
      { key: "delivery_note", label: "Delivery note", type: "text", required: true },
      { key: "remarks", label: "Remarks", type: "longtext" },
      { key: "purchase_order_id", label: "Purchase order", type: "ref", ref: "purchase_orders", required: true },
      { key: "delivered_date", label: "Delivered on", type: "date", required: true },
      { key: "quantity_received", label: "Qty received", type: "number", required: true },
      { key: "received_by", label: "Received by", type: "text" }
    ]
  },
  crews: {
    service: "resources", title: "Crews", recordLabel: "crew", path: "crews", table: "crews", model: "crew",
    labelKey: "name", secondaryKey: "assignment", deleteAccess: "manage",
    statuses: [status("Active", "green"), status("Off site", "amber"), status("Demobilized", "slate")],
    fields: [
      { key: "name", label: "Crew name", type: "text", required: true, unique: true },
      { key: "assignment", label: "Assignment", type: "longtext" },
      { key: "trade", label: "Trade", type: "select", required: true, options: ["General labour", "Carpenter", "Mason", "Steel fixer", "Electrician", "Plumber", "Plant operator", "Supervisor"] },
      { key: "headcount", label: "Headcount", type: "number", required: true, total: true },
      { key: "supervisor", label: "Supervisor", type: "text" },
      { key: "area", label: "Work area", type: "text" },
      { key: "daily_cost", label: "Daily cost", type: "money", total: true }
    ]
  },
  attendance: {
    service: "resources", title: "Attendance", recordLabel: "attendance record", path: "attendance", table: "attendance_records", model: "attendanceRecord",
    labelKey: "crew_id", secondaryKey: "notes",
    statuses: [status("Draft", "slate"), status("Approved", "green")],
    fields: [
      { key: "crew_id", label: "Crew", type: "ref", ref: "crews", required: true, unique: true },
      { key: "notes", label: "Notes", type: "longtext" },
      { key: "attendance_date", label: "Date", type: "date", required: true, unique: true },
      { key: "present", label: "Present", type: "number", required: true, total: true },
      { key: "absent", label: "Absent", type: "number", total: true },
      { key: "hours", label: "Hours worked", type: "number", total: true }
    ]
  },
  equipment: {
    service: "resources", title: "Equipment", recordLabel: "equipment", path: "equipment", table: "equipment", model: "equipment",
    labelKey: "name", secondaryKey: "description", deleteAccess: "manage",
    statuses: [status("Operating", "green"), status("Idle", "amber"), status("Service due", "amber"), status("Under repair", "red"), status("Off hired", "slate")],
    fields: [
      { key: "name", label: "Equipment", type: "text", required: true },
      { key: "description", label: "Description", type: "longtext" },
      { key: "asset_tag", label: "Asset tag", type: "text", required: true, unique: true },
      { key: "category", label: "Category", type: "select", required: true, options: ["Earthmoving", "Lifting", "Concrete", "Compaction", "Transport", "Power & pumps"] },
      { key: "operator", label: "Operator", type: "text" },
      { key: "hours_used", label: "Hours used", type: "number", total: true },
      { key: "next_service", label: "Next service", type: "date" },
      { key: "daily_rate", label: "Daily rate", type: "money", total: true }
    ]
  },
  service_records: {
    service: "resources", title: "Service records", recordLabel: "service record", path: "service-records", table: "service_records", model: "serviceRecord",
    labelKey: "equipment_id", secondaryKey: "notes",
    statuses: [status("Scheduled", "blue"), status("Completed", "green")],
    fields: [
      { key: "equipment_id", label: "Equipment", type: "ref", ref: "equipment", required: true },
      { key: "notes", label: "Notes", type: "longtext" },
      { key: "service_date", label: "Service date", type: "date", required: true },
      { key: "service_type", label: "Type", type: "select", required: true, options: ["Scheduled service", "Repair", "Inspection", "Breakdown"] },
      { key: "performed_by", label: "Performed by", type: "text" },
      { key: "cost", label: "Cost", type: "money", total: true }
    ]
  }
} as const satisfies Record<string, EntityDefinition>;
