import { createService } from "@cems/shared";

const service = createService("platform", 4006);
const { app } = service;

app.get("/public/branding", async () => ({
  name: process.env.COMPANY_NAME?.trim() || "CEMS",
  logo_url: process.env.COMPANY_LOGO_URL?.trim() || null
}));

await service.start();
