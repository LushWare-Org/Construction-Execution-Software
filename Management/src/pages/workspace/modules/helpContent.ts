import type { ModuleName } from "./types";

export interface Guide { title: string; module: ModuleName; steps: string[]; roles?: string[]; memory?: Array<[string, string]>; needs?: string }
export interface Term { term: string; also?: string; meaning: string }
export interface TourStep { text: string; module: ModuleName; memory?: Array<[string, string]> }
export interface Tour { intro: string; steps: TourStep[] }

export const guides: Guide[] = [
  { title: "Set up a new project", module: "Dashboard", roles: ["company_admin", "project_manager"], steps: [
    "Create the project from the project picker at the top.",
    "Follow the \"Get this project ready\" list on My work today — it ticks itself off as you go.",
    "Most lists can be pasted straight from Excel with \"Add many from Excel\"."
  ] },
  { title: "Write a daily report", module: "Daily Logs", roles: ["foreman", "site_engineer"], memory: [["dailylogs.new", "1"]], needs: "daily_logs.create", steps: [
    "Open Daily reports and press \"New daily report\".",
    "Pick the crew. Its people are filled in for you — change hours where needed.",
    "Add the work done, machines, materials, weather and any delays. Take photos if useful.",
    "Press \"Send for approval\"."
  ] },
  { title: "Approve or send back a daily report", module: "Daily Logs", roles: ["site_engineer", "project_manager"], needs: "daily_logs.approve", steps: [
    "Open Daily reports and press \"Waiting for approval\".",
    "Open a report and check it.",
    "Press Approve, or Send back and say what to fix. Approving books the cost and updates progress."
  ] },
  { title: "Give a crew a work order", module: "Work Orders", roles: ["site_engineer", "project_manager"], needs: "work_orders.create", steps: [
    "Open Work orders and press \"New work order\".",
    "Say what needs to be done, where, which crew, how much and by when.",
    "Save. The crew's foreman sees it and reports against it each day."
  ] },
  { title: "Find out why work is stopped", module: "Work Orders", needs: "work_orders.view", steps: [
    "Open Work orders and choose \"What is stopping work\".",
    "Each blocker says what is missing and who must sort it. Mark it as cleared when done."
  ] },
  { title: "Ask for materials", module: "Materials & Procurement", roles: ["foreman", "site_engineer", "storekeeper"], memory: [["tab.materials", "Requisitions"], ["materials.newRequest", "1"]], needs: "requisitions.create", steps: [
    "Open Materials → Requests and press \"Request materials\".",
    "Add each material and how much, and the date you need it by.",
    "Send it. A manager approves it, then it becomes a purchase order."
  ] },
  { title: "See what materials to order now", module: "Materials & Procurement", roles: ["procurement", "project_manager", "planner"], memory: [["tab.materials", "Requirements"]], needs: "material_requirements.view", steps: [
    "Open Materials → What to order.",
    "Red lines must be ordered now to arrive in time. The last day to order allows for the delivery time.",
    "Press \"Request this\" on a line, or \"Request all urgent\", to start a request."
  ] },
  { title: "Turn an approved request into a purchase order", module: "Materials & Procurement", roles: ["procurement"], memory: [["tab.materials", "Requisitions"]], needs: "purchase_orders.create", steps: [
    "Open Materials → Requests and find the approved request.",
    "Press \"Create purchase order\", pick the supplier and check the prices.",
    "Save, then approve the purchase order in the Purchase orders step."
  ] },
  { title: "Record a delivery and add it to stock", module: "Materials & Procurement", roles: ["storekeeper"], memory: [["tab.materials", "Goods receipts"]], needs: "goods_receipts.create", steps: [
    "Open Materials → Purchase orders and press \"Record delivery\" on the order.",
    "Enter what actually arrived.",
    "Press \"Add to stock\". The stock goes up and the money moves from promised to spent."
  ] },
  { title: "Use material from the store", module: "Materials & Procurement", roles: ["storekeeper", "foreman"], memory: [["tab.materials", "Stock"]], needs: "stock.edit", steps: [
    "Open Materials → Stock and press \"Issue or move stock\".",
    "Choose \"Use on the job\", the material, how much, and what it was used for. Its cost is booked."
  ] },
  { title: "Split the job into work packages", module: "WBS & Work Packages", roles: ["planner", "project_manager"], needs: "wbs_nodes.create", steps: [
    "Open Work breakdown. If it is empty, pick a ready-made list.",
    "Rename, add or delete items to match your job. Use \"Add under\" to put a package inside a phase.",
    "Or paste the whole list with \"Add many from Excel\"."
  ] },
  { title: "Plan activities and their order", module: "Planning & Schedule", roles: ["planner", "project_manager"], needs: "schedule_activities.create", steps: [
    "Open Schedule and press \"Add activity\" — or paste many from Excel.",
    "In each activity, add the earlier work under \"What must happen first\".",
    "For common work, like a column: rebar → formwork → pour, use a standard work sequence to add all the steps at once."
  ] },
  { title: "See what can start this week", module: "Planning & Schedule", memory: [["planning.readiness", "Ready to start"]], needs: "schedule_activities.view", steps: [
    "Open Schedule and press \"Ready to start\".",
    "Anything waiting shows why: earlier work, material, or a check."
  ] },
  { title: "Enter the budget", module: "Cost Control", roles: ["cost_controller", "project_manager"], memory: [["tab.cost", "Budget"]], needs: "cost_items.edit", steps: [
    "Open Costs & budget → Budget.",
    "Add one line per cost code, and work package if you like, or paste them from Excel."
  ] },
  { title: "Add labour and machine rates", module: "Cost Control", roles: ["cost_controller", "company_admin"], memory: [["tab.cost", "Rates"]], needs: "labour_rates.create", steps: [
    "Open Costs & budget → Rates and press \"Add labour rate\".",
    "Set it for a whole trade or one worker, with a normal and an overtime rate and a start date.",
    "Hours approved before a rate existed can be priced later with \"Add the missing costs\"."
  ] },
  { title: "See where the money is going", module: "Cost Control", roles: ["cost_controller", "project_manager"], needs: "cost_items.view", steps: [
    "Open Costs & budget → Overview.",
    "Each cost code shows its budget, what is promised, what is spent, and what is left.",
    "\"Download for Excel\" gives you the whole table."
  ] },
  { title: "Bring a list in from Excel", module: "Company & Project Setup", roles: ["company_admin"], needs: "company_resources.create", steps: [
    "Open the list, for example Company setup → Workers, and press \"Add many from Excel\".",
    "Download the blank sheet, fill it in Excel, then copy the rows with the heading row and paste them in.",
    "Press \"Check the rows\". Fix any red rows in Excel, then press Add."
  ] },
  { title: "Add a person to the project", module: "Settings", roles: ["project_manager", "company_admin"], memory: [["tab.settings", "Project team"]], steps: [
    "A company admin first makes their login in Settings → User logins.",
    "Then open Settings → Project team, press \"Add a person\" and choose their job."
  ] },
  { title: "Book an inspection", module: "Quality & Inspections", roles: ["qa_qc", "site_engineer"], memory: [["new.inspections", "1"]], needs: "inspections.create", steps: [
    "Open Inspections and press \"New inspection\".",
    "Say what is being checked, where and when. Record the result after the check."
  ] },
  { title: "Report a site issue or question", module: "Site Coordination", memory: [["new.site_issues", "1"]], needs: "site_issues.create", steps: [
    "Open Site issues and press \"New site issue\".",
    "Describe the problem or question, add a photo if useful, and say who must answer."
  ] },
  { title: "Approve timesheets", module: "Workforce", roles: ["site_engineer", "project_manager"], needs: "timesheets.approve", steps: [
    "Open Labour & timesheets.",
    "Check the hours and approve, or send back."
  ] },
  { title: "Change my password", module: "Settings", memory: [["tab.settings", "Profile"]], steps: [
    "Open Settings → My profile and password.",
    "Type your current password and the new one twice."
  ] }
];

export const glossary: Term[] = [
  { term: "Activity", meaning: "One piece of work in the schedule, with a start date and a number of working days, e.g. \"Pour ground floor slab\"." },
  { term: "Approval", meaning: "A check by a senior person before something counts — e.g. a daily report books cost only after it is approved." },
  { term: "Blocker", also: "constraint", meaning: "Something stopping a work order: a missing drawing, material, permit, inspection and so on." },
  { term: "BOQ", also: "Bill of Quantities", meaning: "The priced list of all the work in the contract: item, quantity, unit and rate." },
  { term: "Budget", meaning: "The money planned for each cost code." },
  { term: "Cost code", meaning: "A heading that cost is reported under, e.g. 03-200 Concrete slabs. Every cost is booked to one." },
  { term: "Crew", also: "gang", meaning: "A group of workers led by one foreman. Work orders and daily reports are per crew." },
  { term: "Critical path", meaning: "The chain of activities with no spare time. If any of them is late, the whole project finishes late." },
  { term: "Daily report", also: "daily log", meaning: "The foreman's record of one day: work done, people, machines, materials, weather and delays." },
  { term: "Delivery", also: "goods receipt, GRN", meaning: "A record of what actually arrived from a supplier. Adding it to stock raises the stock and books the cost." },
  { term: "Float", also: "spare time", meaning: "How many days an activity can slip without making the project late. Critical activities have none." },
  { term: "Hold point", also: "check", meaning: "An inspection or approval that must be cleared before work can carry on, e.g. rebar inspection before a pour." },
  { term: "Lead time", also: "delivery time", meaning: "Days from ordering a material until it arrives on site." },
  { term: "Location", meaning: "A place on site: a block, a floor or a zone." },
  { term: "Milestone", meaning: "An activity with 0 days — a key date, like \"Roof complete\"." },
  { term: "NCR", also: "non-conformance report", meaning: "A record that work does not meet the specification, and what will be done about it." },
  { term: "Predecessor", also: "earlier work", meaning: "An activity that must happen before another one can start or finish." },
  { term: "Progress", meaning: "How much of the work is done, worked out from approved daily reports and completed activities." },
  { term: "Promised", also: "committed, commitment", meaning: "Money you have agreed to pay — approved purchase orders and subcontracts — that is not yet delivered or claimed." },
  { term: "Purchase order", also: "PO", meaning: "An order to a supplier for materials at agreed prices." },
  { term: "Rate", meaning: "The price per hour for a worker, trade or machine. Approved hours × rate = cost." },
  { term: "Readiness", also: "can it start?", meaning: "Whether an activity can start now, or what it is waiting for: earlier work, material or a check." },
  { term: "Request", also: "requisition", meaning: "Site asking for materials. Once approved it can become a purchase order." },
  { term: "Retention", meaning: "Part of a subcontractor's payment kept back until the work is finished and defects are fixed." },
  { term: "RFI", also: "request for information", meaning: "A question to the designer or client, e.g. about an unclear drawing." },
  { term: "Spent", also: "actual cost", meaning: "Cost already booked: approved labour and machine hours, materials used, approved claims." },
  { term: "Stock", meaning: "Material in the store that has been delivered but not yet used." },
  { term: "Subcontract", meaning: "Part of the work given to another company, paid through claims." },
  { term: "Timesheet", meaning: "Hours per worker per week, built from approved daily reports." },
  { term: "Trade", meaning: "A worker's skill, e.g. Mason, Carpenter, Steel fixer." },
  { term: "Unit", meaning: "How quantities are measured: m, m², m³, t, nr, bag, hr." },
  { term: "Wait", also: "lag", meaning: "Days to wait after the earlier work before the next can start, e.g. 7 days of curing. A minus number means they overlap." },
  { term: "WBS", also: "work breakdown", meaning: "The whole job split into phases and work packages." },
  { term: "Work order", meaning: "A job given to one crew: what, where, how much and by when." },
  { term: "Work package", meaning: "A part of the job that is planned, priced and tracked together, e.g. \"Ground floor slab\"." },
  { term: "Working days", meaning: "Days the site works, set in Settings → Project details. Durations count only these." }
];

const tour = (intro: string, ...steps: TourStep[]): Tour => ({ intro, steps });
export const roleTours: Record<string, Tour> = {
  foreman: tour("Your day in three steps.",
    { text: "Check the work orders given to your crew", module: "Work Orders" },
    { text: "Write today's daily report before you leave site", module: "Daily Logs", memory: [["dailylogs.new", "1"]] },
    { text: "Ask for materials you will need", module: "Materials & Procurement", memory: [["tab.materials", "Requisitions"]] }),
  site_engineer: tour("You keep the site moving.",
    { text: "Give crews their jobs with work orders", module: "Work Orders" },
    { text: "Approve the foremen's daily reports", module: "Daily Logs" },
    { text: "See what can start this week", module: "Planning & Schedule", memory: [["planning.readiness", "Ready to start"]] },
    { text: "Record blockers and clear them", module: "Work Orders" }),
  project_manager: tour("You run the project.",
    { text: "Get the project ready with the checklist on this page", module: "Dashboard" },
    { text: "Approve requests and purchase orders", module: "Materials & Procurement", memory: [["tab.materials", "Requisitions"]] },
    { text: "Watch the money: budget, promised, spent", module: "Cost Control" },
    { text: "Watch the schedule and what is late", module: "Planning & Schedule" }),
  planner: tour("You plan the work.",
    { text: "Split the job into work packages", module: "WBS & Work Packages" },
    { text: "Add activities and their order", module: "Planning & Schedule" },
    { text: "Check materials will arrive in time", module: "Materials & Procurement", memory: [["tab.materials", "Requirements"]] }),
  procurement: tour("You get materials to site on time.",
    { text: "See what must be ordered now", module: "Materials & Procurement", memory: [["tab.materials", "Requirements"]] },
    { text: "Turn approved requests into purchase orders", module: "Materials & Procurement", memory: [["tab.materials", "Requisitions"]] }),
  storekeeper: tour("You look after the store.",
    { text: "Record deliveries and add them to stock", module: "Materials & Procurement", memory: [["tab.materials", "Goods receipts"]] },
    { text: "Give out material for use on the job", module: "Materials & Procurement", memory: [["tab.materials", "Stock"]] }),
  qa_qc: tour("You make sure the work is right.",
    { text: "Book and record inspections", module: "Quality & Inspections" },
    { text: "Clear checks so work can carry on", module: "Planning & Schedule", memory: [["planning.readiness", "Waiting for approval"]] }),
  cost_controller: tour("You watch the money.",
    { text: "Enter the budget", module: "Cost Control", memory: [["tab.cost", "Budget"]] },
    { text: "Keep labour and machine rates up to date", module: "Cost Control", memory: [["tab.cost", "Rates"]] },
    { text: "See where the money is going", module: "Cost Control" }),
  company_admin: tour("You set things up for everyone.",
    { text: "Fill in the company lists from Excel", module: "Company & Project Setup" },
    { text: "Make logins for your people", module: "Settings", memory: [["tab.settings", "Users"]] },
    { text: "Set labour and machine rates", module: "Cost Control", memory: [["tab.cost", "Rates"]] }),
  viewer: tour("You can look at everything on this project.",
    { text: "See progress", module: "Progress & Performance" },
    { text: "See the schedule", module: "Planning & Schedule" })
};
