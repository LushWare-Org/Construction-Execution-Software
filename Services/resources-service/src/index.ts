import { createService, registerEntityRoutes } from "@cems/shared";

const service = createService("resources", 4003);

registerEntityRoutes(service, "resources");

await service.start();
