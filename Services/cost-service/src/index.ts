import { createService, registerEntityRoutes } from "@cems/shared";

const service = createService("cost", 4004);

registerEntityRoutes(service, "cost");

await service.start();
