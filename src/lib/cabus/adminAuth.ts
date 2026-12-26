import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

function sha256(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function getSecret(): string {
  const secret = process.env.CABUS_ADMIN_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("CABUS_ADMIN_SECRET falta o es muy corto (mínimo 32 caracteres)");
  }
  return secret;
}

function getPassword(): string {
  const password = process.env.CABUS_ADMIN_PASSWORD;
  if (!password) throw new Error("Falta CABUS_ADMIN_PASSWORD");
  return password;
}

// La firma incluye la contraseña: cambiarla en Render cierra todas las sesiones abiertas.
function sign(payload: string): string {
  return createHmac("sha256", getSecret())
    .update(`${payload}|${sha256(getPassword()).toString("hex")}`)
    .digest("base64url");
}

export function checkPassword(input: string): boolean {
  return timingSafeEqual(sha256(input), sha256(getPassword()));
}

export function issueToken(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + SESSION_MS;
  const payload = `v1.${expiresAt}`;
  return { token: `${payload}.${sign(payload)}`, expiresAt };
}

export function verifyToken(token: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const expiresAt = Number(parts[1]);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return false;
  const expected = Buffer.from(sign(`v1.${parts[1]}`));
  const received = Buffer.from(parts[2]);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

/** Devuelve una respuesta 401 si la petición no trae una sesión válida; null si está autorizada. */
export function requireAdmin(request: NextRequest): NextResponse | null {
  const match = (request.headers.get("authorization") || "").match(/^Bearer (.+)$/);
  if (!match || !verifyToken(match[1])) {
    return NextResponse.json({ error: "Sesión inválida o expirada" }, { status: 401 });
  }
  return null;
}

// Freno simple a fuerza bruta: en memoria, suficiente para una sola instancia en Render.
const failures = new Map<string, { count: number; first: number }>();

export function clientIp(request: NextRequest): string {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    "unknown"
  );
}

export function isThrottled(ip: string): boolean {
  const entry = failures.get(ip);
  if (!entry) return false;
  if (Date.now() - entry.first > FAILURE_WINDOW_MS) {
    failures.delete(ip);
    return false;
  }
  return entry.count >= MAX_FAILURES;
}

export function recordFailure(ip: string): void {
  const now = Date.now();
  const entry = failures.get(ip);
  if (!entry || now - entry.first > FAILURE_WINDOW_MS) {
    failures.set(ip, { count: 1, first: now });
  } else {
    entry.count += 1;
  }
}

export function clearFailures(ip: string): void {
  failures.delete(ip);
}
