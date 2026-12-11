import { EntityPage } from "./entity/EntityPage";
import type { SectionConfig } from "./entity/EntitySection";
import type { ModulePageProps } from "./modules/types";

const sections: SectionConfig[] = [
  {
    entity: "purchase_orders",
    columns: ["supplier_id", "po_number", "quantity", "unit", "order_value", "required_date"],
    totals: ["order_value"]
  },
  {
    entity: "deliveries",
    columns: ["purchase_order_id", "delivered_date", "quantity_received", "received_by"]
  },
  {
    entity: "suppliers",
    columns: ["category", "contact_name", "phone", "email"]
  }
];

export function MaterialsProcurement(props: ModulePageProps) {
  return <EntityPage {...props} title="Materials & Procurement" description="Purchase orders, deliveries and suppliers." sections={sections} />;
}
