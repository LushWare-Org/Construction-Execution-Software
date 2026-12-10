import { createHash, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";

const ISSUER = "cems-auth";
const AUDIENCE = "cems-api";

export interface AccessClaims {
  sub: string;
  role: string;
  email: string;
}

export function createTokenService(secret: string, accessTtlSeconds: number) {
  const key = new TextEncoder().encode(secret);

  return {
    accessTtlSeconds,

    async signAccessToken(claims: AccessClaims): Promise<string> {
      return new SignJWT({ role: claims.role, email: claims.email })
        .setProtectedHeader({ alg: "HS256", typ: "JWT" })
        .setSubject(claims.sub)
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime(`${accessTtlSeconds}s`)
        .sign(key);
    },

    /** Returns the claims of a valid access token, or null for anything else. */
    async verifyAccessToken(token: string): Promise<AccessClaims | null> {
      try {
        const { payload } = await jwtVerify(token, key, {
          issuer: ISSUER,
          audience: AUDIENCE,
          algorithms: ["HS256"]
        });
        if (typeof payload.sub !== "string" || typeof payload.role !== "string" || typeof payload.email !== "string") {
          return null;
        }
        return { sub: payload.sub, role: payload.role, email: payload.email };
      } catch {
        return null;
      }
    }
  };
}

/** A random, opaque refresh token. Only its hash is stored in the database. */
export function newRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
