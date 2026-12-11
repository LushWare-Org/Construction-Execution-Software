import { parseArgs } from "node:util";
import { createInterface } from "node:readline";
import { z } from "zod";
import { createDb, loadEnv } from "@cems/shared";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, hashPassword } from "./passwords.js";

const env = loadEnv(z.object({ DATABASE_URL: z.string().min(1) }));

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    name: { type: "string", default: "" },
    role: { type: "string", default: "member" }
  }
});

const input = z
  .object({
    email: z.string().trim().toLowerCase().pipe(z.email()),
    name: z.string().trim().max(200),
    role: z.enum(["admin", "member"])
  })
  .safeParse(values);
if (!input.success) {
  console.error("Usage: pnpm user:create --email <email> [--name <full name>] [--role admin|member]");
  console.error(input.error.issues.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`).join("\n"));
  process.exit(1);
}

// One reader with a line queue, so typed and piped input (two lines) both work.
const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
// Hide what is typed: readline echoes through this method, so it prints nothing.
(rl as unknown as { _writeToOutput: (text: string) => void })._writeToOutput = () => {};
const lines: string[] = [];
const waiting: Array<(line: string) => void> = [];
rl.on("line", (line) => {
  const next = waiting.shift();
  if (next) next(line);
  else lines.push(line);
});
rl.on("close", () => waiting.splice(0).forEach((resolve) => resolve("")));

function askHidden(question: string): Promise<string> {
  process.stdout.write(question);
  return new Promise((resolve) => {
    const done = (line: string) => {
      process.stdout.write("\n");
      resolve(line);
    };
    const queued = lines.shift();
    if (queued !== undefined) done(queued);
    else waiting.push(done);
  });
}

const password = await askHidden("Password: ");
const repeated = await askHidden("Repeat password: ");
rl.close();
if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
  console.error(`Password must be ${MIN_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH} characters.`);
  process.exit(1);
}
if (repeated !== password) {
  console.error("Passwords do not match.");
  process.exit(1);
}

const db = createDb(env.DATABASE_URL);
try {
  const passwordHash = await hashPassword(password);
  const user = await db.user.upsert({
    where: { email: input.data.email },
    create: {
      email: input.data.email,
      full_name: input.data.name,
      role: input.data.role,
      password_hash: passwordHash
    },
    update: {
      password_hash: passwordHash,
      password_changed_at: new Date(),
      failed_login_count: 0,
      locked_until: null,
      role: input.data.role,
      ...(input.data.name ? { full_name: input.data.name } : {})
    }
  });
  if (input.data.role === "admin") {
    const companyAdminRole = await db.role.findUnique({ where: { key: "company_admin" }, select: { id: true } });
    if (!companyAdminRole) throw new Error("Missing seeded company_admin role");
    await db.userRole.upsert({
      where: { user_id_role_id: { user_id: user.id, role_id: companyAdminRole.id } },
      create: { user_id: user.id, role_id: companyAdminRole.id },
      update: {}
    });
  }
  console.log(`Saved user ${user.email} (${user.role}), id ${user.id}`);
} finally {
  await db.$disconnect();
}
