import { createService, registerEntityRoutes } from "@cems/shared";
import { registerCompanyRoutes } from "./company-routes.js";
import { registerProcurementRoutes } from "./procurement-routes.js";
import { registerProcurementReminderJob } from "./procurement-reminder-job.js";
import { registerProcurementAutomationRoutes } from "./procurement-automation-routes.js";

const service = createService("resources", 4003);

registerEntityRoutes(service, "resources");
registerCompanyRoutes(service);
registerProcurementRoutes(service);
registerProcurementReminderJob(service);
registerProcurementAutomationRoutes(service);

await service.start();
