import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.js";

export type Db = PrismaClient;

export function createDb(databaseUrl: string, poolMax = Number(process.env.DB_POOL_MAX ?? 3)): Db {
  const adapter = new PrismaPg({ connectionString: databaseUrl, max: poolMax, idleTimeoutMillis: 10_000 });
  return new PrismaClient({ adapter, transactionOptions: { maxWait: 10_000, timeout: 60_000 } });
}
