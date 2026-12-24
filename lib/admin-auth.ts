import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";

export const ADMIN_COOKIE_NAME = "uma_admin_session_v1";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export type AdminRole = "owner" | "mod";

export interface AdminSession {
  role: AdminRole;
  actorName: string;
}

function getOwnerSecret(): string {
  return process.env.OWNER_SECRET?.trim() || "";
}

function getModSecret(): string {
  return (
    process.env.ADMIN_SECRET?.trim() ||
    process.env.REVALIDATE_SECRET?.trim() ||
    ""
  );
}

function getSigningKey(): string {
  return getOwnerSecret() || getModSecret();
}

function signPayload(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function hasConfiguredAdminSecret(): boolean {
  return Boolean(getOwnerSecret() || getModSecret());
}

export function hasSeparateOwnerSecret(): boolean {
  return Boolean(getOwnerSecret() && getModSecret() && getOwnerSecret() !== getModSecret());
}

export function authenticateAdminPassword(
  input: string,
  rawActorName?: string
): AdminSession | null {
  const password = input.trim();
  if (!password) return null;

  const ownerSecret = getOwnerSecret();
  const modSecret = getModSecret();
  const cleanName = (rawActorName || "")
    .replace(/[\r\n:]/g, " ")
    .trim()
    .slice(0, 40);

  if (ownerSecret && safeEqual(password, ownerSecret)) {
    return { role: "owner", actorName: cleanName || "Owner" };
  }

  if (modSecret && safeEqual(password, modSecret)) {
    // If OWNER_SECRET is not separately configured yet, ADMIN_SECRET grants owner access
    // so the site owner can inspect/restore audit logs out of the box.
    const role: AdminRole = ownerSecret ? "mod" : "owner";
    return {
      role,
      actorName: cleanName || (role === "owner" ? "Owner" : "Moderator"),
    };
  }

  return null;
}

export function verifyAdminPassword(input: string): boolean {
  return authenticateAdminPassword(input) !== null;
}

export function createAdminSessionToken(session?: AdminSession): string | null {
  const key = getSigningKey();
  if (!key) return null;

  const resolved: AdminSession = session || { role: "owner", actorName: "Owner" };
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const encodedName = Buffer.from(resolved.actorName, "utf8").toString("base64url");
  const payload = `v2:${resolved.role}:${encodedName}:${expiresAt}`;
  const sig = signPayload(payload, key);
  return `${payload}.${sig}`;
}

export function parseAdminSessionToken(token?: string | null): AdminSession | null {
  const key = getSigningKey();
  if (!key || !token) return null;

  const dotIdx = token.lastIndexOf(".");
  if (dotIdx <= 0) return null;

  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);

  const expectedSig = signPayload(payload, key);
  if (!safeEqual(sig, expectedSig)) return null;

  const now = Math.floor(Date.now() / 1000);
  const parts = payload.split(":");

  // New v2 format: v2:<role>:<base64url(name)>:<expiresAt>
  if (parts.length === 4 && parts[0] === "v2") {
    const role = parts[1];
    if (role !== "owner" && role !== "mod") return null;
    const expiresAt = Number(parts[3]);
    if (!Number.isFinite(expiresAt) || expiresAt < now) return null;
    let actorName = role === "owner" ? "Owner" : "Moderator";
    try {
      const decoded = Buffer.from(parts[2], "base64url").toString("utf8").trim();
      if (decoded) actorName = decoded.slice(0, 40);
    } catch {
      // keep default
    }
    return { role, actorName };
  }

  // Backward-compatible v1 format: admin:<expiresAt>
  if (parts.length === 2 && parts[0] === "admin") {
    const expiresAt = Number(parts[1]);
    if (!Number.isFinite(expiresAt) || expiresAt < now) return null;
    const role: AdminRole = getOwnerSecret() ? "mod" : "owner";
    return { role, actorName: role === "owner" ? "Owner" : "Admin" };
  }

  return null;
}

export function verifyAdminSessionToken(token?: string | null): boolean {
  return parseAdminSessionToken(token) !== null;
}

export async function getAdminSession(): Promise<AdminSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  return parseAdminSessionToken(token);
}

export async function isAdminAuthenticated(): Promise<boolean> {
  return (await getAdminSession()) !== null;
}

export async function isOwnerAuthenticated(): Promise<boolean> {
  const session = await getAdminSession();
  return session?.role === "owner";
}

export const ADMIN_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: SESSION_TTL_SECONDS,
};
