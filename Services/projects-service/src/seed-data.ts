import type { EntityKey } from "@cems/shared";

export type SeedRow = Record<string, string | number>;

export interface SeedWorkOrder {
  activity: string;
  location: string;
  crew: string;
  planned_quantity: number;
  actual_quantity: number;
  unit: string;
  status: "ready" | "in_progress" | "blocked" | "completed";
}

export interface SeedProject {
  id: string;
  name: string;
  status: "planning" | "active";
  notes: string;
  entities: Partial<Record<EntityKey, SeedRow[]>>;
  workOrders: SeedWorkOrder[];
}

const north: SeedProject = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "North District Utilities",
  status: "active",
  notes: "Water main replacement and storm drainage upgrade across Zones A–D.",
  entities: {
    cost_items: [
      { title: "Ductile iron pipework", cost_code: "C-110", category: "Materials", budget: 420000, committed: 396000, actual: 396000, status: "Paid" },
      { title: "Valves and fittings", cost_code: "C-115", category: "Materials", budget: 85000, committed: 57600, actual: 0, status: "Committed" },
      { title: "Pipe laying labour", cost_code: "C-210", category: "Labour", budget: 310000, committed: 310000, actual: 164000, status: "Invoiced" },
      { title: "Earthmoving plant hire", cost_code: "C-310", category: "Equipment", budget: 180000, committed: 180000, actual: 98500, status: "Invoiced" },
      { title: "Precast culverts", cost_code: "C-120", category: "Materials", budget: 165000, committed: 172800, actual: 0, status: "Committed" },
      { title: "Site overheads", cost_code: "C-900", category: "Overheads", budget: 140000, committed: 140000, actual: 61000, status: "Invoiced" }
    ],
    suppliers: [
      { name: "Lanka Pipe Supplies", category: "Materials", contact_name: "A. Wickramasinghe", phone: "+94 11 245 7810", email: "sales@lankapipe.example", status: "Active" },
      { name: "FlowTech Valves", category: "Materials", contact_name: "D. Gunawardena", phone: "+94 11 238 4402", status: "Active" },
      { name: "Precast Solutions", notes: "Lead time 6 weeks for box culverts", category: "Materials", contact_name: "H. Peiris", phone: "+94 33 222 1190", status: "Active" },
      { name: "Quarry Holdings", category: "Materials", phone: "+94 37 223 5501", status: "On hold" }
    ],
    purchase_orders: [
      { material: "DN300 ductile iron pipe", specification: "K9 class, 6 m lengths", supplier_id: "Lanka Pipe Supplies", po_number: "PO-2026-0141", quantity: 1800, unit: "m", order_value: 396000, required_date: "2026-09-25", status: "Delivered" },
      { material: "DN300 gate valves", specification: "Resilient seated, flanged", supplier_id: "FlowTech Valves", po_number: "PO-2026-0187", quantity: 24, unit: "nr", order_value: 57600, required_date: "2026-12-05", status: "In transit" },
      { material: "Precast box culverts", specification: "1200 x 900 mm", supplier_id: "Precast Solutions", po_number: "PO-2026-0203", quantity: 64, unit: "nr", order_value: 172800, required_date: "2027-01-05", status: "Ordered" },
      { material: "Granular bedding material", supplier_id: "Quarry Holdings", po_number: "PO-2026-0150", quantity: 950, unit: "t", order_value: 23750, required_date: "2026-09-30", status: "Delivered" },
      { material: "Manhole covers", specification: "Class D400 ductile iron", quantity: 38, unit: "nr", order_value: 15200, required_date: "2027-02-01", status: "Requested" }
    ],
    deliveries: [
      { delivery_note: "DN-48812", purchase_order_id: "DN300 ductile iron pipe", delivered_date: "2026-09-22", quantity_received: 1200, received_by: "R. Fernando", status: "Accepted" },
      { delivery_note: "DN-49107", remarks: "Final load", purchase_order_id: "DN300 ductile iron pipe", delivered_date: "2026-10-06", quantity_received: 600, received_by: "R. Fernando", status: "Accepted" },
      { delivery_note: "QH-2231", remarks: "50 t rejected, oversize stone", purchase_order_id: "Granular bedding material", delivered_date: "2026-09-29", quantity_received: 900, received_by: "K. Silva", status: "Partial" }
    ],
    crews: [
      { name: "Pipe laying crew A", assignment: "Zone A water main", trade: "Plumber", headcount: 8, supervisor: "R. Fernando", area: "Zone A", daily_cost: 1440, status: "Active" },
      { name: "Pipe laying crew B", assignment: "Zone B water main", trade: "Plumber", headcount: 6, supervisor: "K. Silva", area: "Zone B", daily_cost: 1080, status: "Active" },
      { name: "Drainage crew", assignment: "Culverts and manholes", trade: "Mason", headcount: 10, supervisor: "M. Perera", area: "Zone C", daily_cost: 1500, status: "Active" },
      { name: "Plant operators", trade: "Plant operator", headcount: 5, supervisor: "S. Jayasuriya", area: "All zones", daily_cost: 1100, status: "Active" },
      { name: "Formwork crew", assignment: "Pump station structure", trade: "Carpenter", headcount: 6, supervisor: "M. Perera", area: "Pump station site", daily_cost: 960, status: "Off site" }
    ],
    attendance: [
      { crew_id: "Pipe laying crew A", attendance_date: "2026-12-09", present: 8, absent: 0, hours: 76, status: "Approved" },
      { crew_id: "Pipe laying crew B", attendance_date: "2026-12-09", present: 5, absent: 1, hours: 45, status: "Approved" },
      { crew_id: "Drainage crew", attendance_date: "2026-12-09", present: 10, absent: 0, hours: 95, status: "Approved" },
      { crew_id: "Pipe laying crew A", attendance_date: "2026-12-10", present: 7, absent: 1, hours: 63, notes: "One operative on leave", status: "Draft" },
      { crew_id: "Plant operators", attendance_date: "2026-12-10", present: 5, absent: 0, hours: 50, status: "Draft" }
    ],
    equipment: [
      { name: "Excavator 20 t", description: "Trenching, Zone A", asset_tag: "EX-201", category: "Earthmoving", operator: "N. Bandara", hours_used: 612, next_service: "2026-12-18", daily_rate: 650, status: "Operating" },
      { name: "Excavator 14 t", description: "Trenching, Zone B", asset_tag: "EX-142", category: "Earthmoving", operator: "P. Dias", hours_used: 488, next_service: "2026-12-12", daily_rate: 520, status: "Service due" },
      { name: "Backhoe loader", asset_tag: "BL-07", category: "Earthmoving", operator: "S. Jayasuriya", hours_used: 395, next_service: "2027-01-08", daily_rate: 380, status: "Operating" },
      { name: "Plate compactor", asset_tag: "PC-15", category: "Compaction", hours_used: 140, daily_rate: 60, status: "Idle" },
      { name: "Dewatering pump 6\"", description: "Impeller replacement", asset_tag: "DP-03", category: "Power & pumps", hours_used: 820, daily_rate: 95, status: "Under repair" }
    ],
    service_records: [
      { equipment_id: "Excavator 20 t", service_date: "2026-11-18", service_type: "Scheduled service", performed_by: "Plant workshop", cost: 840, notes: "500 h service", status: "Completed" },
      { equipment_id: "Excavator 14 t", service_date: "2026-12-12", service_type: "Scheduled service", performed_by: "Plant workshop", status: "Scheduled" },
      { equipment_id: "Dewatering pump 6\"", service_date: "2026-12-08", service_type: "Repair", performed_by: "Pump specialist", cost: 1250, notes: "Impeller and seals", status: "Scheduled" }
    ],
    progress_entries: [
      { title: "Pipe laying Zone A", report_date: "2026-12-05", wbs_code: "1.1", planned_qty: 900, actual_qty: 820, unit: "m", percent_complete: 72, status: "Approved" },
      { title: "Pipe laying Zone B", report_date: "2026-12-05", wbs_code: "1.1", planned_qty: 600, actual_qty: 110, unit: "m", percent_complete: 18, status: "Submitted" },
      { title: "Culvert installation Zone C", report_date: "2026-12-05", wbs_code: "1.2", planned_qty: 30, actual_qty: 26, unit: "nr", percent_complete: 40, status: "Approved" },
      { title: "Trench excavation Zone B", report_date: "2026-12-10", wbs_code: "1.1", planned_qty: 700, actual_qty: 540, unit: "m", percent_complete: 77, status: "Draft" }
    ],
    site_issues: [
      { title: "Existing telecom duct clash at Ch 1+120", description: "Duct found 300 mm above design pipe level", type: "Site issue", priority: "High", raised_by: "K. Silva", assigned_to: "Design engineer", due_date: "2026-12-13", status: "Open" },
      { title: "RFI-014 Valve chamber cover levels", type: "RFI", priority: "Medium", raised_by: "R. Fernando", assigned_to: "Consultant", due_date: "2026-12-16", status: "Response due" },
      { title: "Traffic management plan Zone B", type: "Request", priority: "Medium", raised_by: "Site manager", assigned_to: "Municipal council", due_date: "2026-11-30", status: "Answered" },
      { title: "Unprotected trench edge near school", type: "Safety observation", priority: "Critical", raised_by: "HSE officer", assigned_to: "K. Silva", due_date: "2026-11-21", status: "Closed" }
    ],
    inspections: [
      { title: "Pipe bedding check Zone A", inspection_type: "Hold point", location: "Zone A, Ch 0+000–0+450", inspector: "A. Wickramasinghe", inspection_date: "2026-10-14", defects: 0, status: "Passed" },
      { title: "Hydrostatic pressure test Zone A", description: "Pressure drop at joint 34", inspection_type: "Witness point", location: "Zone A, Ch 0+450–0+900", inspector: "A. Wickramasinghe", inspection_date: "2026-11-28", defects: 1, status: "Failed" },
      { title: "Pressure re-test Zone A", inspection_type: "Witness point", location: "Zone A, Ch 0+450–0+900", inspector: "A. Wickramasinghe", inspection_date: "2026-12-15", defects: 0, status: "Scheduled" },
      { title: "Culvert base levels Zone C", inspection_type: "Hold point", location: "Zone C, culvert 3", inspector: "D. Gunawardena", inspection_date: "2026-12-04", defects: 2, status: "Re-inspection" },
      { title: "Backfill compaction Zone A", inspection_type: "Surveillance", location: "Zone A", inspector: "D. Gunawardena", inspection_date: "2026-11-10", defects: 0, status: "Passed" }
    ],
    wbs_packages: [
      { title: "Water main replacement", description: "DN300 ductile iron main, Zones A–B", code: "1.1", discipline: "Utilities", area: "Zones A–B", budget: 1250000, start_date: "2026-09-01", end_date: "2027-02-28", status: "In progress" },
      { title: "Storm drainage upgrade", description: "Culverts, manholes and outfalls", code: "1.2", discipline: "Civil", area: "Zones C–D", budget: 860000, start_date: "2026-10-15", end_date: "2027-04-30", status: "In progress" },
      { title: "Pump station civil works", description: "Wet well, valve chamber and building", code: "1.3", discipline: "Structural", area: "Pump station site", budget: 540000, start_date: "2027-01-10", end_date: "2027-05-31", status: "Not started" },
      { title: "Road reinstatement", description: "Asphalt and kerb reinstatement after trenching", code: "1.4", discipline: "Civil", area: "All zones", budget: 310000, start_date: "2027-03-01", end_date: "2027-06-30", status: "Not started" },
      { title: "Site establishment", description: "Compound, offices and temporary services", code: "1.0", discipline: "Civil", area: "Main compound", budget: 95000, start_date: "2026-08-15", end_date: "2026-09-05", status: "Complete" }
    ],
    schedule_activities: [
      { title: "Trench excavation Zone A", wbs_package_id: "Water main replacement", start_date: "2026-09-08", finish_date: "2026-10-20", percent_complete: 100, responsible: "R. Fernando", status: "Completed" },
      { title: "Pipe laying Zone A", wbs_package_id: "Water main replacement", start_date: "2026-10-01", finish_date: "2026-12-20", percent_complete: 72, responsible: "R. Fernando", status: "In progress" },
      { title: "Pipe laying Zone B", description: "Waiting on valve delivery", wbs_package_id: "Water main replacement", start_date: "2026-11-15", finish_date: "2027-01-31", percent_complete: 18, responsible: "K. Silva", status: "Delayed" },
      { title: "Culvert installation Zone C", wbs_package_id: "Storm drainage upgrade", start_date: "2026-11-01", finish_date: "2027-01-15", percent_complete: 40, responsible: "M. Perera", status: "In progress" },
      { title: "Pump station excavation", wbs_package_id: "Pump station civil works", start_date: "2027-01-10", finish_date: "2027-02-14", percent_complete: 0, responsible: "M. Perera", status: "Not started" }
    ],
    support_requests: [
      { title: "Add subcontractor accounts", description: "Drainage subcontractor needs viewer access", category: "Access", priority: "Medium", contact: "Site manager", status: "Open" },
      { title: "How to export progress data", category: "How-to", priority: "Low", contact: "Planning engineer", status: "Resolved" }
    ]
  },
  workOrders: [
    { activity: "Lay DN300 main Ch 0+900–1+100", location: "Zone A", crew: "Pipe laying crew A", planned_quantity: 200, actual_quantity: 140, unit: "m", status: "in_progress" },
    { activity: "Install gate valves V1–V4", location: "Zone A", crew: "Pipe laying crew A", planned_quantity: 4, actual_quantity: 0, unit: "nr", status: "blocked" },
    { activity: "Excavate trench Ch 0+000–0+350", location: "Zone B", crew: "Plant operators", planned_quantity: 350, actual_quantity: 350, unit: "m", status: "completed" },
    { activity: "Lay DN300 main Ch 0+000–0+200", location: "Zone B", crew: "Pipe laying crew B", planned_quantity: 200, actual_quantity: 110, unit: "m", status: "in_progress" },
    { activity: "Install culverts 1–6", location: "Zone C", crew: "Drainage crew", planned_quantity: 6, actual_quantity: 6, unit: "nr", status: "completed" },
    { activity: "Install culverts 7–12", location: "Zone C", crew: "Drainage crew", planned_quantity: 6, actual_quantity: 2, unit: "nr", status: "in_progress" },
    { activity: "Build manholes MH-08 to MH-11", location: "Zone C", crew: "Drainage crew", planned_quantity: 4, actual_quantity: 0, unit: "nr", status: "ready" },
    { activity: "Backfill and compact Ch 0+450–0+900", location: "Zone A", crew: "Plant operators", planned_quantity: 450, actual_quantity: 0, unit: "m", status: "ready" }
  ]
};

const east: SeedProject = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "East Transit Hub",
  status: "planning",
  notes: "Bus terminal building, canopy and access roads. Mobilization planned for January 2027.",
  entities: {
    cost_items: [
      { title: "Enabling works", cost_code: "E-100", category: "Subcontract", budget: 420000, committed: 395000, actual: 62000, status: "Committed" },
      { title: "Piling", cost_code: "E-200", category: "Subcontract", budget: 620000, committed: 0, actual: 0, status: "Planned" },
      { title: "Preliminaries", cost_code: "E-900", category: "Overheads", budget: 260000, committed: 120000, actual: 18500, status: "Committed" }
    ],
    suppliers: [
      { name: "Modular Units Ltd", category: "Plant hire", contact_name: "S. Ratnayake", phone: "+94 11 259 3300", status: "Active" },
      { name: "SiteSafe", category: "Materials", contact_name: "J. Mendis", email: "orders@sitesafe.example", status: "Active" }
    ],
    purchase_orders: [
      { material: "Bored piles (subcontract)", specification: "600 mm diameter, 18 m deep", quantity: 140, unit: "nr", order_value: 588000, required_date: "2027-01-25", status: "Requested" },
      { material: "Site cabins", specification: "Office, welfare and storage", supplier_id: "Modular Units Ltd", po_number: "PO-2026-0221", quantity: 6, unit: "nr", order_value: 32400, required_date: "2027-01-05", status: "Ordered" },
      { material: "Hoarding panels", supplier_id: "SiteSafe", po_number: "PO-2026-0215", quantity: 420, unit: "m", order_value: 18900, required_date: "2026-12-01", status: "Delivered" }
    ],
    deliveries: [
      { delivery_note: "SS-0912", purchase_order_id: "Hoarding panels", delivered_date: "2026-11-28", quantity_received: 420, received_by: "T. Rajapaksha", status: "Accepted" }
    ],
    crews: [
      { name: "Enabling works crew", assignment: "Clearance and hoarding", trade: "General labour", headcount: 7, supervisor: "T. Rajapaksha", area: "Whole site", daily_cost: 980, status: "Active" },
      { name: "Site engineering team", trade: "Supervisor", headcount: 3, supervisor: "T. Rajapaksha", area: "Site office", daily_cost: 750, status: "Active" }
    ],
    attendance: [
      { crew_id: "Enabling works crew", attendance_date: "2026-12-10", present: 7, absent: 0, hours: 63, status: "Approved" },
      { crew_id: "Site engineering team", attendance_date: "2026-12-10", present: 3, absent: 0, hours: 27, status: "Approved" }
    ],
    equipment: [
      { name: "Mini excavator 5 t", description: "Trial pits and diversions", asset_tag: "EX-051", category: "Earthmoving", operator: "L. Herath", hours_used: 74, next_service: "2027-01-20", daily_rate: 240, status: "Operating" },
      { name: "Generator 60 kVA", asset_tag: "GN-60", category: "Power & pumps", hours_used: 30, daily_rate: 110, status: "Idle" }
    ],
    service_records: [
      { equipment_id: "Generator 60 kVA", service_date: "2026-12-02", service_type: "Inspection", performed_by: "Hire company", cost: 0, notes: "On-hire inspection", status: "Completed" }
    ],
    progress_entries: [
      { title: "Utility diversions", report_date: "2026-12-10", wbs_code: "2.1", planned_qty: 400, actual_qty: 60, unit: "m", percent_complete: 15, status: "Submitted" }
    ],
    site_issues: [
      { title: "RFI-003 Canopy column grid", description: "Grid C conflicts with drainage line", type: "RFI", priority: "High", raised_by: "T. Rajapaksha", assigned_to: "Architect", due_date: "2026-12-18", status: "Response due" },
      { title: "Power supply application", type: "Request", priority: "Medium", raised_by: "MEP coordinator", assigned_to: "Utility company", due_date: "2027-01-10", status: "Open" }
    ],
    inspections: [
      { title: "Hoarding foundations", inspection_type: "Surveillance", location: "Site boundary", inspector: "QA engineer", inspection_date: "2026-12-03", defects: 0, status: "Passed" },
      { title: "Test pile integrity", inspection_type: "Witness point", location: "Test pile TP-1", inspector: "Geotechnical consultant", inspection_date: "2027-02-20", defects: 0, status: "Scheduled" }
    ],
    wbs_packages: [
      { title: "Enabling works", description: "Demolition, clearance and diversions", code: "2.1", discipline: "Civil", area: "Whole site", budget: 420000, start_date: "2026-12-01", end_date: "2027-02-15", status: "In progress" },
      { title: "Terminal building substructure", description: "Piling, pile caps and ground beams", code: "2.2", discipline: "Structural", area: "Terminal footprint", budget: 1900000, start_date: "2027-02-01", end_date: "2027-06-30", status: "Not started" },
      { title: "Bus canopy steelwork", code: "2.3", discipline: "Structural", area: "Bus bays 1–12", budget: 1150000, start_date: "2027-05-01", end_date: "2027-09-30", status: "Not started" },
      { title: "Building services", description: "Electrical, plumbing and ventilation", code: "2.4", discipline: "MEP", area: "Terminal building", budget: 980000, start_date: "2027-07-01", end_date: "2027-12-15", status: "Not started" }
    ],
    schedule_activities: [
      { title: "Design freeze", start_date: "2026-11-01", finish_date: "2026-12-20", percent_complete: 85, responsible: "Design manager", status: "In progress" },
      { title: "Site mobilization", wbs_package_id: "Enabling works", start_date: "2027-01-05", finish_date: "2027-01-20", percent_complete: 0, responsible: "T. Rajapaksha", status: "Not started" },
      { title: "Utility diversions", wbs_package_id: "Enabling works", start_date: "2026-12-01", finish_date: "2027-02-10", percent_complete: 15, responsible: "T. Rajapaksha", status: "In progress" },
      { title: "Test piling", wbs_package_id: "Terminal building substructure", start_date: "2027-02-01", finish_date: "2027-02-28", percent_complete: 0, responsible: "Piling subcontractor", status: "Not started" }
    ],
    support_requests: [
      { title: "Set up cost codes for new project", category: "How-to", priority: "Medium", contact: "Quantity surveyor", status: "In progress" }
    ]
  },
  workOrders: [
    { activity: "Erect site hoarding", location: "Site boundary", crew: "Enabling works crew", planned_quantity: 420, actual_quantity: 420, unit: "m", status: "completed" },
    { activity: "Dig trial pits TP-1 to TP-6", location: "Terminal footprint", crew: "Enabling works crew", planned_quantity: 6, actual_quantity: 4, unit: "nr", status: "in_progress" },
    { activity: "Divert water main", location: "North access road", crew: "Enabling works crew", planned_quantity: 160, actual_quantity: 0, unit: "m", status: "blocked" },
    { activity: "Set out pile positions", location: "Terminal footprint", crew: "Site engineering team", planned_quantity: 140, actual_quantity: 0, unit: "nr", status: "ready" }
  ]
};

export const seedProjects = [north, east];
