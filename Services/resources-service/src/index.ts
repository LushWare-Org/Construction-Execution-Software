import { createService, registerEntityRoutes } from "@cems/shared";
import { registerCompanyRoutes } from "./company-routes.js";
import { registerProcurementRoutes } from "./procurement-routes.js";
import { registerProcurementReminderJob } from "./procurement-reminder-job.js";
import { registerProcurementAutomationRoutes } from "./procurement-automation-routes.js";
import { registerInvoiceRoutes } from "./invoice-routes.js";
import { registerReturnRoutes } from "./return-routes.js";
import { registerPoChangeRoutes } from "./po-change-routes.js";
import { registerPoDocumentRoutes } from "./po-document-routes.js";

const service = createService("resources", 4003);

registerEntityRoutes(service, "resources");
registerCompanyRoutes(service);
registerProcurementRoutes(service);
registerProcurementReminderJob(service);
registerProcurementAutomationRoutes(service);
registerInvoiceRoutes(service);
registerReturnRoutes(service);
registerPoChangeRoutes(service);
registerPoDocumentRoutes(service);

await service.start();
