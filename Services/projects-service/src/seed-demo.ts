import { parseArgs } from "node:util";
import { z } from "zod";
import { createDb, loadEnv } from "@cems/shared";

const env = loadEnv(z.object({ DATABASE_URL: z.string().min(1), INTERNAL_SERVICE_TOKEN: z.string().min(32) }));
const { values } = parseArgs({ options: { email: { type: "string" }, all: { type: "boolean" } } });
const email = z.string().trim().toLowerCase().pipe(z.email()).safeParse(values.email);
if (!email.success) {
  console.error("Usage: pnpm demo:seed --email <company admin email> [--all]");
  process.exit(1);
}

const PROJECT_NAME = "Demo - Riverside Apartments";
const ports = { projects: 4001, field: 4002, resources: 4003, cost: 4004, reporting: 4005 } as const;
type ServiceName = keyof typeof ports;
type Row = Record<string, unknown> & { id: string };

const db = createDb(env.DATABASE_URL, 1);
let userId = "";

function baseUrl(service: ServiceName) {
  const prefix = service.toUpperCase();
  const host = process.env[`${prefix}_HOST`];
  return `http://${!host || host === "0.0.0.0" ? "127.0.0.1" : host}:${process.env[`${prefix}_PORT`] ?? ports[service]}`;
}

async function call<T = Row>(service: ServiceName, method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl(service)}${path}`, {
      method,
      headers: {
        "x-internal-token": env.INTERNAL_SERVICE_TOKEN,
        "x-user-id": userId,
        "x-user-role": "admin",
        ...(body === undefined ? {} : { "content-type": "application/json" })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    throw new Error(`The ${service} service is not running at ${baseUrl(service)}. Start the app with pnpm dev first.`);
  }
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${method} ${path} failed (${response.status}): ${data?.error ?? "unknown error"}${data?.details ? ` ${JSON.stringify(data.details)}` : ""}`);
  return data as T;
}

const day = (offset: number) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};
const isWeekday = (offset: number) => { const value = new Date(day(offset)).getUTCDay(); return value !== 0 && value !== 6; };

async function companyItem(resource: string, key: string, value: string, input: Record<string, unknown>) {
  const existing = (await call<Row[]>("resources", "GET", `/company/${resource}`)).find((row) => String(row[key]).toLowerCase() === value.toLowerCase());
  return existing ?? call("resources", "POST", `/company/${resource}`, input);
}

const step = (text: string) => console.log(`- ${text}`);

async function removeProject(projectId: string) {
  const tables = (await db.$queryRaw<Array<{ table_name: string }>>`
    select c.table_name from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
    where c.table_schema = 'public' and c.column_name = 'project_id' and t.table_type = 'BASE TABLE' and c.table_name <> 'projects'
  `).map((row) => row.table_name);
  let remaining = tables;
  while (remaining.length) {
    const blocked: string[] = [];
    for (const table of remaining) {
      try { await db.$executeRawUnsafe(`delete from public."${table}" where project_id = $1::uuid`, projectId); }
      catch { blocked.push(table); }
    }
    if (blocked.length === remaining.length) throw new Error(`Could not remove the old demo project (blocked: ${blocked.join(", ")})`);
    remaining = blocked;
  }
  await db.project.delete({ where: { id: projectId } });
}

try {
  const user = await db.user.findUnique({ where: { email: email.data }, select: { id: true } });
  if (!user) throw new Error(`No login exists for ${email.data}.`);
  userId = user.id;
  const admin = await db.userRole.findFirst({ where: { user_id: user.id, role: { key: "company_admin" } }, select: { user_id: true } });
  if (!admin) throw new Error(`${email.data} is not a company admin. Use a company admin login.`);
  const previous = await db.project.findFirst({ where: { name: PROJECT_NAME }, select: { id: true } });
  if (previous) {
    const logs = await db.$queryRaw<Array<{ count: bigint }>>`select count(*) as count from public.daily_logs where project_id = ${previous.id}::uuid and status = 'Approved'`;
    if (Number(logs[0]?.count ?? 0) === 0) {
      await removeProject(previous.id);
      step("Removed an unfinished demo project from an earlier run");
    }
  }

  step("Company lists");
  const units = {
    m3: await companyItem("units", "code", "m3", { code: "m3", name: "Cubic metre" }),
    m2: await companyItem("units", "code", "m2", { code: "m2", name: "Square metre" }),
    t: await companyItem("units", "code", "t", { code: "t", name: "Tonne" }),
    bag: await companyItem("units", "code", "bag", { code: "bag", name: "Bag" }),
    nos: await companyItem("units", "code", "nos", { code: "nos", name: "Number" })
  };
  const trades = {
    mason: await companyItem("trades", "code", "MASON", { code: "MASON", name: "Mason" }),
    steel: await companyItem("trades", "code", "STEEL", { code: "STEEL", name: "Steel fixer" }),
    labour: await companyItem("trades", "code", "LABOUR", { code: "LABOUR", name: "General labour" }),
    operator: await companyItem("trades", "code", "OPERATOR", { code: "OPERATOR", name: "Plant operator" })
  };
  const costCodes = {
    prelim: await companyItem("cost-codes", "code", "01-PRE", { code: "01-PRE", name: "Preliminaries and site works", default_category: "Equipment" }),
    concrete: await companyItem("cost-codes", "code", "03-CON", { code: "03-CON", name: "Concrete", default_category: "Materials" }),
    rebar: await companyItem("cost-codes", "code", "05-STL", { code: "05-STL", name: "Reinforcement", default_category: "Materials" }),
    masonry: await companyItem("cost-codes", "code", "04-MAS", { code: "04-MAS", name: "Masonry", default_category: "Labour" }),
    electrical: await companyItem("cost-codes", "code", "16-ELE", { code: "16-ELE", name: "Electrical", default_category: "Subcontract" })
  };
  const workerSeed = [
    ["DEMO-W01", "Kamal Perera", trades.mason, 6.5],
    ["DEMO-W02", "Nimal Silva", trades.mason, 6.5],
    ["DEMO-W03", "Ruwan Fernando", trades.steel, 7],
    ["DEMO-W04", "Sunil Jayasinghe", trades.labour, 4.5],
    ["DEMO-W05", "Ajith Kumara", trades.labour, 4.5],
    ["DEMO-W06", "Chaminda Bandara", trades.operator, 8]
  ] as const;
  const workers: Row[] = [];
  for (const [employeeNo, name, trade] of workerSeed) {
    workers.push(await companyItem("workers", "employee_no", employeeNo, { employee_no: employeeNo, name, trade_id: trade.id, employment_type: "Employee" }));
  }
  const crews = {
    concrete: await companyItem("crews", "code", "DEMO-CR1", { code: "DEMO-CR1", name: "Concrete crew A", trade_id: trades.mason.id }),
    masonry: await companyItem("crews", "code", "DEMO-CR2", { code: "DEMO-CR2", name: "Brickwork crew B", trade_id: trades.mason.id })
  };
  const plant = {
    excavator: await companyItem("equipment", "asset_tag", "DEMO-EX01", { asset_tag: "DEMO-EX01", name: "Excavator 20t", class: "Excavator", ownership: "Own" }),
    mixer: await companyItem("equipment", "asset_tag", "DEMO-MX01", { asset_tag: "DEMO-MX01", name: "Concrete mixer", class: "Mixer", ownership: "Rented" })
  };
  const supplier = await companyItem("suppliers", "code", "DEMO-SUP1", { code: "DEMO-SUP1", name: "City Building Supplies", category: "Materials", contact_name: "Store desk", phone: "011 000 0000" });
  const subcontractor = await companyItem("subcontractors", "code", "DEMO-SUB1", { code: "DEMO-SUB1", name: "Brightline Electrical Works" });
  const materials = {
    cement: await companyItem("materials", "code", "DEMO-CEM", { code: "DEMO-CEM", name: "Cement 50kg", unit_id: units.bag.id, stocked: true, category: "Concrete" }),
    sand: await companyItem("materials", "code", "DEMO-SAND", { code: "DEMO-SAND", name: "River sand", unit_id: units.m3.id, stocked: true, category: "Aggregates" }),
    rebar: await companyItem("materials", "code", "DEMO-REBAR", { code: "DEMO-REBAR", name: "Rebar 12mm", unit_id: units.t.id, stocked: true, category: "Steel" }),
    bricks: await companyItem("materials", "code", "DEMO-BRICK", { code: "DEMO-BRICK", name: "Clay bricks", unit_id: units.nos.id, stocked: true, category: "Masonry" })
  };

  step("Pay and plant rates");
  const rateFrom = day(-90);
  const labourRates = await call<Row[]>("cost", "GET", "/company/labour-rates");
  for (let index = 0; index < workers.length; index += 1) {
    if (labourRates.some((rate) => rate.worker_id === workers[index].id)) continue;
    const regular = workerSeed[index][3];
    await call("cost", "POST", "/company/labour-rates", { worker_id: workers[index].id, regular, overtime: regular * 1.5, effective_from: rateFrom });
  }
  const plantRates = await call<Row[]>("cost", "GET", "/company/equipment-rates");
  for (const [item, hourly, idle] of [[plant.excavator, 45, 15], [plant.mixer, 12, 4]] as const) {
    if (plantRates.some((rate) => rate.equipment_id === item.id)) continue;
    await call("cost", "POST", "/company/equipment-rates", { equipment_id: item.id, hourly, idle_hourly: idle, effective_from: rateFrom });
  }

  const targets: Row[] = [];
  if (!await db.project.findFirst({ where: { name: PROJECT_NAME }, select: { id: true } })) {
    const created = await call("projects", "POST", "/projects", { name: PROJECT_NAME, status: "active" });
    await call("projects", "PUT", `/projects/${created.id}/settings`, { name: PROJECT_NAME, timezone: "Asia/Colombo", currency: "USD", notes: "Demo data to show how the tabs connect." });
    targets.push(created);
  }
  if (values.all) {
    for (const existing of await db.project.findMany({ orderBy: { created_at: "asc" }, select: { id: true, name: true } })) {
      if (targets.some((target) => target.id === existing.id)) continue;
      if (await db.wbsNode.count({ where: { project_id: existing.id } })) {
        const seeded = await db.workOrder.findFirst({ where: { project_id: existing.id, activity: "Cast pad foundations" }, select: { id: true } });
        const finished = await db.$queryRaw<Array<{ count: bigint }>>`select count(*) as count from public.daily_logs where project_id = ${existing.id}::uuid and summary = 'Setting out column starter bars.'`;
        if (seeded && Number(finished[0]?.count ?? 0) === 0) { targets.push({ ...existing, resume: true }); continue; }
        console.log(`\nSkipping "${existing.name}": it already has a WBS.`);
        continue;
      }
      targets.push(existing);
    }
  }
  for (const project of targets) {
  console.log(`\nProject "${String(project.name)}"`);
  const p = `/projects/${project.id}`;
  let excavationWbs: Row, foundationWbs: Row, woExcavate: Row, woFoundation: Row, woColumns: Row, store: Row;
  if (project.resume) {
    step("Continuing from where the last run stopped");
    const node = async (code: string) => (await db.wbsNode.findFirst({ where: { project_id: project.id, code }, select: { id: true } }))!;
    const order = async (activity: string) => (await db.workOrder.findFirst({ where: { project_id: project.id, activity }, select: { id: true } }))!;
    excavationWbs = await node("1.1");
    foundationWbs = await node("1.2");
    woExcavate = await order("Excavate foundation trenches");
    woFoundation = await order("Cast pad foundations");
    woColumns = await order("Ground floor columns");
    store = (await call<Row[]>("resources", "GET", `${p}/stores`)).find((row) => row.code === "MAIN")!;
  } else {
  step("Assign people, crews, plant, supplier and materials to the project");
  const assign = (resource_type: string, resource_id: string) => call("projects", "POST", `${p}/assignments`, { resource_type, resource_id, from_date: day(-45) });
  for (const worker of workers) await assign("worker", worker.id);
  for (const crew of Object.values(crews)) await assign("crew", crew.id);
  for (const item of Object.values(plant)) await assign("equipment", item.id);
  await assign("supplier", supplier.id);
  await assign("subcontractor", subcontractor.id);
  for (const material of Object.values(materials)) await assign("material", material.id);

  step("Locations and WBS");
  const site = await call("projects", "POST", `${p}/locations`, { code: "SITE", name: "Main site", type: "site" });
  const block = await call("projects", "POST", `${p}/locations`, { parent_id: site.id, code: "BLK-A", name: "Block A", type: "building" });
  const ground = await call("projects", "POST", `${p}/locations`, { parent_id: block.id, code: "A-GF", name: "Ground floor", type: "level" });
  const first = await call("projects", "POST", `${p}/locations`, { parent_id: block.id, code: "A-L1", name: "Level 1", type: "level" });
  const wbs = async (code: string, name: string, type: string, parent: Row | null, start: number, finish: number, location: Row) =>
    call("projects", "POST", `${p}/wbs`, { parent_id: parent?.id ?? null, location_ids: [location.id], code, name, type, planned_start: day(start), planned_finish: day(finish) });
  const substructure = await wbs("1", "Substructure", "phase", null, -40, 10, block);
  excavationWbs = await wbs("1.1", "Excavation", "package", substructure, -40, -20, ground);
  foundationWbs = await wbs("1.2", "Foundations", "package", substructure, -22, 10, ground);
  const superstructure = await wbs("2", "Superstructure", "phase", null, 5, 75, block);
  const frameWbs = await wbs("2.1", "Columns and slabs", "package", superstructure, 5, 50, first);
  const brickWbs = await wbs("2.2", "Brickwork", "package", superstructure, 35, 75, first);

  step("Budget");
  const budget = [
    [costCodes.prelim, excavationWbs, "Equipment", 9000],
    [costCodes.prelim, excavationWbs, "Labour", 3000],
    [costCodes.concrete, foundationWbs, "Materials", 18000],
    [costCodes.rebar, foundationWbs, "Materials", 9000],
    [costCodes.concrete, foundationWbs, "Labour", 6000],
    [costCodes.concrete, frameWbs, "Materials", 32000],
    [costCodes.concrete, frameWbs, "Labour", 14000],
    [costCodes.masonry, brickWbs, "Materials", 11000],
    [costCodes.masonry, brickWbs, "Labour", 8000],
    [costCodes.electrical, superstructure, "Subcontract", 30000]
  ] as const;
  for (const [code, node, category, amount] of budget) {
    await call("cost", "POST", `${p}/budget-lines`, { cost_code_id: code.id, wbs_node_id: node.id, category, amount });
  }

  step("Schedule with linked activities");
  const activity = (title: string, start: number, finish: number, percent: number, status: string) =>
    call("projects", "POST", `${p}/schedule-activities`, { title, start_date: day(start), finish_date: day(finish), percent_complete: percent, status, responsible: "Site engineer" });
  const actExcavate = await activity("Excavate foundations", -40, -21, 100, "Completed");
  const actFoundations = await activity("Cast foundations", -20, 8, 55, "In progress");
  const actColumns = await activity("Columns and ground slab", 9, 30, 0, "Not started");
  const actSlab = await activity("Level 1 slab", 31, 50, 0, "Not started");
  const actBrick = await activity("Brickwork Level 1", 45, 75, 0, "Not started");
  for (const [from, to, lag] of [[actExcavate, actFoundations, 0], [actFoundations, actColumns, 0], [actColumns, actSlab, 0], [actSlab, actBrick, -5]] as const) {
    await call("projects", "POST", `${p}/schedule/links`, { predecessor_id: from.id, successor_id: to.id, lag_days: lag });
  }

  step("Work orders");
  const workOrder = (activity: string, wbsNode: Row, schedule: Row, location: Row, crew: Row | null, costCode: Row, qty: number, unit: string, start: number, finish: number, priority = "Normal") =>
    call("field", "POST", `${p}/work-orders`, {
      activity, location: String(location.name), crew: crew ? String(crew.name) : undefined, planned_quantity: qty, unit,
      wbs_node_id: wbsNode.id, activity_id: schedule.id, location_id: location.id, cost_code_id: costCode.id, crew_id: crew?.id ?? null,
      planned_start: day(start), planned_finish: day(finish), priority, instructions: "Demo work order."
    });
  woExcavate = await workOrder("Excavate foundation trenches", excavationWbs, actExcavate, ground, null, costCodes.prelim, 320, "m3", -40, -21);
  woFoundation = await workOrder("Cast pad foundations", foundationWbs, actFoundations, ground, crews.concrete, costCodes.concrete, 90, "m3", -20, 8, "High");
  woColumns = await workOrder("Ground floor columns", frameWbs, actColumns, ground, crews.concrete, costCodes.concrete, 45, "m3", 9, 30);
  await workOrder("Level 1 brick walls", brickWbs, actBrick, first, crews.masonry, costCodes.masonry, 1200, "m2", 45, 75);
  await call("field", "POST", `${p}/work-orders/${woExcavate.id}/start`);
  await call("field", "POST", `${p}/work-orders/${woFoundation.id}/start`);

  step("Store, BOQ and material requirements");
  store = (await call<Row[]>("resources", "GET", `${p}/stores`)).find((row) => row.code === "MAIN")
    ?? await call("resources", "POST", `${p}/stores`, { code: "MAIN", name: "Main site store" });
  const boq = [
    ["1.1", "Excavation in ordinary soil", 320, units.m3, 22, excavationWbs, costCodes.prelim],
    ["1.2", "Grade 25 concrete in foundations", 90, units.m3, 210, foundationWbs, costCodes.concrete],
    ["1.3", "Reinforcement in foundations", 9, units.t, 980, foundationWbs, costCodes.rebar],
    ["2.1", "Grade 30 concrete in columns and slabs", 140, units.m3, 230, frameWbs, costCodes.concrete],
    ["2.2", "Brick walls 225mm", 1200, units.m2, 16, brickWbs, costCodes.masonry]
  ] as const;
  for (const [itemNo, description, qty, unit, rate, node, code] of boq) {
    await call("resources", "POST", `${p}/boq`, { item_no: itemNo, description, qty, unit_id: unit.id, rate, wbs_node_id: node.id, cost_code_id: code.id });
  }
  for (const [material, qty, needBy] of [[materials.cement, 900, -15], [materials.sand, 70, -15], [materials.rebar, 9, -18], [materials.bricks, 26000, 40]] as const) {
    await call("resources", "POST", `${p}/material-requirements`, { material_id: material.id, qty, need_by: day(needBy) });
  }

  step("Requisition, purchase order and goods receipt");
  const requisition = await call("resources", "POST", `${p}/requisitions`, {
    need_by: day(-18),
    lines: [{ material_id: materials.cement.id, qty: 600 }, { material_id: materials.sand.id, qty: 50 }, { material_id: materials.rebar.id, qty: 9 }]
  });
  await call("resources", "POST", `${p}/requisitions/${requisition.id}/submit`);
  await call("resources", "POST", `${p}/requisitions/${requisition.id}/approve`);
  const requisitionLines = await call<Row[]>("resources", "GET", `${p}/requisitions/${requisition.id}/lines`);
  const priceFor: Record<string, number> = { [materials.cement.id]: 9.5, [materials.sand.id]: 28, [materials.rebar.id]: 950 };
  const converted = await call<{ purchase_order_id: string }>("resources", "POST", `${p}/requisitions/${requisition.id}/convert-to-po`, {
    company_supplier_id: supplier.id, po_number: `PO-${Date.now().toString().slice(-6)}`, required_date: day(-16), cost_code_id: costCodes.concrete.id,
    rates: Object.fromEntries(requisitionLines.map((line) => [line.id, priceFor[String(line.material_id)] ?? 0]))
  });
  await call("resources", "POST", `${p}/purchase-orders/${converted.purchase_order_id}/approve`);
  const poLines = await call<Row[]>("resources", "GET", `${p}/purchase-orders/${converted.purchase_order_id}/lines`);
  const receipt = await call("resources", "POST", `${p}/goods-receipts`, {
    purchase_order_id: converted.purchase_order_id, store_id: store.id, receipt_date: day(-16), delivery_note: "DN-1042",
    lines: poLines.map((line) => ({ purchase_order_line_id: line.id, material_id: line.material_id, qty_received: Number(line.qty), qty_rejected: 0, unit_cost: Number(line.rate) }))
  });
  await call("resources", "POST", `${p}/goods-receipts/${receipt.id}/post`);
  const bricksRequest = await call("resources", "POST", `${p}/requisitions`, { need_by: day(35), lines: [{ material_id: materials.bricks.id, qty: 26000 }] });
  await call("resources", "POST", `${p}/requisitions/${bricksRequest.id}/submit`);

  step("Electrical subcontract with one approved claim");
  const subcontract = await call("resources", "POST", `${p}/subcontracts`, { subcontractor_id: subcontractor.id, description: "Electrical first fix and conduits", value: 30000, retention_percent: 5 });
  await call("resources", "POST", `${p}/subcontracts/${subcontract.id}/claims`, { claim_date: day(-5), gross_amount: 6000, approve: true });
  }

  step("Daily logs (approving them posts cost, stock, timesheets and progress)");
  const [kamal, nimal, ruwan, sunil, ajith, chaminda] = workers;
  const logDays = Array.from({ length: 40 }, (_, index) => index - 39).filter((offset) => isWeekday(offset) && offset < 0);
  const excavationDays = logDays.filter((offset) => offset <= -22).slice(-6);
  const foundationDays = logDays.filter((offset) => offset >= -15).slice(-8);
  let approved = 0;
  const existingLogs = await db.$queryRaw<Array<{ id: string; work_order_id: string | null; log_date: Date; status: string }>>`
    select id, work_order_id, log_date, status from public.daily_logs where project_id = ${project.id}::uuid`;
  const createLog = async (order: Row, offset: number, crew: Row | null, summary: string, lines: Record<string, unknown>) => {
    const found = existingLogs.find((log) => log.work_order_id === order.id && log.log_date.toISOString().slice(0, 10) === day(offset));
    if (found) return { id: found.id, status: found.status };
    const log = await call("field", "POST", `${p}/daily-logs`, { log_date: day(offset), work_order_id: order.id, crew_id: crew?.id ?? null, weather: offset % 3 === 0 ? "Light rain" : "Sunny", shift: "Day", summary });
    await call("field", "PUT", `${p}/daily-logs/${log.id}/lines`, { quantities: [], labour: [], equipment: [], materials: [], delays: [], ...lines });
    return log;
  };
  for (const offset of excavationDays) {
    const log = await createLog(woExcavate, offset, null, "Trench excavation for pad footings.", {
      quantities: [{ work_order_id: woExcavate.id, wbs_node_id: excavationWbs.id, cost_code_id: costCodes.prelim.id, qty: 50, unit_id: units.m3.id }],
      labour: [
        { worker_id: chaminda.id, cost_code_id: costCodes.prelim.id, regular_hours: 8, ot_hours: 1 },
        { worker_id: sunil.id, cost_code_id: costCodes.prelim.id, regular_hours: 8, ot_hours: 0 }
      ],
      equipment: [{ equipment_id: plant.excavator.id, cost_code_id: costCodes.prelim.id, worked_hours: 7, idle_hours: 1 }]
    });
    if (log.status === "Approved") continue;
    if (log.status !== "Submitted") await call("field", "POST", `${p}/daily-logs/${log.id}/submit`);
    await call("field", "POST", `${p}/daily-logs/${log.id}/approve`);
    approved += 1;
  }
  for (const [index, offset] of foundationDays.entries()) {
    const last = index === foundationDays.length - 1;
    const log = await createLog(woFoundation, offset, crews.concrete, "Rebar fixing and concreting of pad footings.", {
      quantities: [{ work_order_id: woFoundation.id, wbs_node_id: foundationWbs.id, cost_code_id: costCodes.concrete.id, qty: 6, unit_id: units.m3.id }],
      labour: [
        { worker_id: kamal.id, cost_code_id: costCodes.concrete.id, regular_hours: 8, ot_hours: index % 2 },
        { worker_id: nimal.id, cost_code_id: costCodes.concrete.id, regular_hours: 8, ot_hours: 0 },
        { worker_id: ruwan.id, cost_code_id: costCodes.rebar.id, regular_hours: 8, ot_hours: 1 },
        { worker_id: ajith.id, cost_code_id: costCodes.concrete.id, regular_hours: 8, ot_hours: 0 }
      ],
      equipment: [{ equipment_id: plant.mixer.id, cost_code_id: costCodes.concrete.id, worked_hours: 6, idle_hours: 2 }],
      materials: [
        { material_id: materials.cement.id, store_id: store.id, cost_code_id: costCodes.concrete.id, qty: 45, unit_id: units.bag.id },
        { material_id: materials.sand.id, store_id: store.id, cost_code_id: costCodes.concrete.id, qty: 3, unit_id: units.m3.id },
        { material_id: materials.rebar.id, store_id: store.id, cost_code_id: costCodes.rebar.id, qty: 0.5, unit_id: units.t.id }
      ],
      delays: index === 2 ? [{ reason: "Rain", hours: 2, note: "Concreting paused." }] : []
    });
    if (log.status === "Approved") continue;
    if (log.status !== "Submitted") await call("field", "POST", `${p}/daily-logs/${log.id}/submit`);
    if (!last) { await call("field", "POST", `${p}/daily-logs/${log.id}/approve`); approved += 1; }
  }
  await createLog(woColumns, -1, crews.concrete, "Setting out column starter bars.", {
    labour: [{ worker_id: ruwan.id, cost_code_id: costCodes.rebar.id, regular_hours: 4, ot_hours: 0 }]
  });

  step("Timesheets: approve all but the current week");
  const timesheets = await call<Row[]>("field", "GET", `${p}/timesheets`);
  const thisWeek = day(-((new Date().getUTCDay() + 6) % 7));
  for (const sheet of timesheets) {
    if (String(sheet.week_start).slice(0, 10) >= thisWeek || sheet.status !== "Draft") continue;
    await call("field", "POST", `${p}/timesheets/${sheet.id}/submit`);
    await call("field", "POST", `${p}/timesheets/${sheet.id}/approve`);
  }

  step("Inspections and site issues");
  const inspection = (title: string, type: string, location: string, offset: number, status: string, defects: number) =>
    call("field", "POST", `${p}/inspections`, { title, inspection_type: type, location, inspection_date: day(offset), status, defects, inspector: "QA engineer" });
  await inspection("Trench formation level check", "Hold point", "Block A ground floor", -21, "Passed", 0);
  await inspection("Foundation rebar before concreting", "Hold point", "Block A pads P1-P6", -12, "Passed", 1);
  await inspection("Foundation rebar before concreting", "Hold point", "Block A pads P7-P12", -4, "Re-inspection", 3);
  await inspection("Column starter bars", "Witness point", "Block A ground floor", 3, "Scheduled", 0);
  const issue = (title: string, type: string, priority: string, status: string, due: number) =>
    call("field", "POST", `${p}/site-issues`, { title, type, priority, status, raised_by: "Site engineer", assigned_to: "Design consultant", due_date: day(due) });
  await issue("Clarify footing depth at grid C4", "RFI", "High", "Answered", -10);
  await issue("Water in trench after rain", "Site issue", "Medium", "Closed", -14);
  await issue("Missing edge protection at stair void", "Safety observation", "Critical", "Open", 1);
  await issue("Confirm column concrete grade", "RFI", "Medium", "Response due", 4);

  console.log(`  ${approved} daily logs approved, 1 waiting for approval, 1 draft; 1 requisition waiting for approval.`);
  }
  console.log(targets.length ? `\nDone: ${targets.length} project(s) filled.` : "\nNothing to do: every project already has data.");
} catch (error) {
  console.error(`\nStopped: ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
