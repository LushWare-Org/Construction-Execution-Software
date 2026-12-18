import { createService, registerEntityRoutes } from "@cems/shared";
import { registerCompanyRoutes } from "./company-routes.js";
import { registerProcurementRoutes } from "./procurement-routes.js";
import { registerMaterialAlertJob } from "./material-alert-job.js";

const service = createService("resources", 4003);

registerEntityRoutes(service, "resources");
registerCompanyRoutes(service);
registerProcurementRoutes(service);
registerMaterialAlertJob(service);

await service.start();
