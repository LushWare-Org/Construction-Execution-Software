import { Prisma } from "./generated/prisma/client.js";

type Client = { $queryRaw: <T>(query: Prisma.Sql) => Promise<T> };

export const DIRECTOR_PERMISSION = "company_admin";

export interface BudgetCodeInput { cost_code_id: string | null; code: string | null; name: string | null; budget: number; committed: number; actual: number; this_po: number }
export interface PriceInput { line_id: string; material: string; rate: number; agreed_rate: number | null; price_note: string }

const cents = (value: number) => Math.round(value * 100) / 100;

export function isPriceRise(rate: number, agreed: number | null | undefined) {
  return agreed !== null && agreed !== undefined && rate - agreed > 0.00005;
}

export function assessPoApproval(input: { total: number; limit: number | null; has_budget: boolean; codes: readonly BudgetCodeInput[]; prices: readonly PriceInput[] }) {
  const codes = input.codes.map((code) => {
    const left = cents(code.budget - code.committed - code.actual);
    const leftAfter = cents(left - code.this_po);
    const over = input.has_budget && code.this_po > 0 && (code.cost_code_id === null || leftAfter < 0);
    return { ...code, left, left_after: leftAfter, over };
  });
  const overLimit = input.limit !== null && cents(input.total) > input.limit;
  const overBudget = codes.some((code) => code.over);
  return {
    total: cents(input.total),
    limit: input.limit,
    has_budget: input.has_budget,
    over_limit: overLimit,
    over_budget: overBudget,
    needs_director: overLimit || overBudget,
    codes,
    price_rises: input.prices.filter((line) => isPriceRise(line.rate, line.agreed_rate))
  };
}

export type PoApprovalCheck = ReturnType<typeof assessPoApproval>;

export function approvalReasons(check: PoApprovalCheck) {
  return [
    ...(check.over_limit ? [`it is more than the project manager's limit of ${check.limit}`] : []),
    ...check.codes.filter((code) => code.over).map((code) => code.cost_code_id
      ? `${code.code} ${code.name ?? ""}`.trim() + ` goes over budget by ${-code.left_after}`
      : "some lines have no cost code, so the budget cannot be checked")
  ];
}

export async function loadPoApprovalCheck(client: Client, projectId: string, poId: string) {
  const [codes, prices, settings] = await Promise.all([
    client.$queryRaw<BudgetCodeInput[]>(Prisma.sql`
      select pol.cost_code_id::text as cost_code_id, code.code, code.name, sum(pol.amount)::float8 as this_po,
        coalesce((select sum(b.amount) from public.budget_lines b where b.project_id = ${projectId}::uuid and b.cost_code_id = pol.cost_code_id), 0)::float8 as budget,
        coalesce((select sum(c.remaining) from public.commitments c where c.project_id = ${projectId}::uuid and c.cost_code_id = pol.cost_code_id and c.source_id <> ${poId}::uuid), 0)::float8 as committed,
        coalesce((select sum(t.amount) from public.cost_transactions t where t.project_id = ${projectId}::uuid and t.cost_code_id = pol.cost_code_id), 0)::float8 as actual
      from public.purchase_order_lines pol
      left join public.cost_codes code on code.id = pol.cost_code_id
      where pol.project_id = ${projectId}::uuid and pol.purchase_order_id = ${poId}::uuid
      group by pol.cost_code_id, code.code, code.name
      order by code.code nulls last`),
    client.$queryRaw<PriceInput[]>(Prisma.sql`
      select pol.id::text as line_id, coalesce(material.name, pol.description) as material, pol.rate::float8 as rate,
        pol.agreed_rate::float8 as agreed_rate, pol.price_note
      from public.purchase_order_lines pol
      left join public.materials material on material.id = pol.material_id
      where pol.project_id = ${projectId}::uuid and pol.purchase_order_id = ${poId}::uuid
      order by pol.created_at`),
    client.$queryRaw<Array<{ approval_limit: number | null; has_budget: boolean }>>(Prisma.sql`
      select (select po_approval_limit from public.project_settings where project_id = ${projectId}::uuid) as approval_limit,
        exists (select 1 from public.budget_lines where project_id = ${projectId}::uuid and amount > 0) as has_budget`)
  ]);
  return assessPoApproval({
    total: codes.reduce((sum, code) => sum + code.this_po, 0),
    limit: settings[0]?.approval_limit ?? null,
    has_budget: settings[0]?.has_budget ?? false,
    codes,
    prices
  });
}

export async function loadAgreedRates(client: Client, projectSupplierId: string | null, materialIds: readonly string[]) {
  if (!projectSupplierId || materialIds.length === 0) return new Map<string, number>();
  const rows = await client.$queryRaw<Array<{ material_id: string; rate: number }>>(Prisma.sql`
    select distinct on (link.material_id) link.material_id::text as material_id, link.rate::float8 as rate
    from public.suppliers supplier
    join public.company_suppliers company on lower(company.name) = lower(supplier.name)
    join public.supplier_materials link on link.supplier_id = company.id
    where supplier.id = ${projectSupplierId}::uuid and link.rate is not null and link.material_id = any(${[...materialIds]}::uuid[])
    order by link.material_id, link.updated_at desc`);
  return new Map(rows.map((row) => [row.material_id, row.rate]));
}
