import bcrypt from "bcryptjs";

const COST = 12;

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 200;

const DUMMY_HASH = bcrypt.hashSync("cems-dummy-password", COST);

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, COST);
}
export async function verifyPassword(password: string, hash: string | null | undefined): Promise<boolean> {
  try {
    const ok = await bcrypt.compare(password, hash || DUMMY_HASH);
    return ok && Boolean(hash);
  } catch {
    return false;
  }
}

export function needsRehash(hash: string): boolean {
  try {
    return bcrypt.getRounds(hash) < COST;
  } catch {
    return true;
  }
}
