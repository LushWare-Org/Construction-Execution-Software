import { createService, registerEntityRoutes } from "@cems/shared";
import { registerCompanyRoutes } from "./company-routes.js";

const service = createService("resources", 4003);

registerEntityRoutes(service, "resources");
registerCompanyRoutes(service);

await service.start();
