import { nanoid } from "nanoid";
import { getClient } from "./db";

export type LngLat = [number, number];

export interface Zone {
  id: string;
  name: string;
  color: string;
  price: number;
  /** Anillo exterior cerrado (primer punto == último), en orden [lng, lat]. */
  coordinates: LngLat[];
}

export interface ZoneVersion {
  id: number;
  savedAt: number;
  zoneCount: number;
}

const MAX_ZONES = 200;
const MAX_POINTS = 1000;
const MAX_VERSIONS = 30;

let schemaReady: Promise<void> | null = null;

function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = getClient()
      .batch(
        [
          `CREATE TABLE IF NOT EXISTS cabus_zones (
            id          TEXT PRIMARY KEY,
            name        TEXT NOT NULL,
            color       TEXT NOT NULL,
            price       INTEGER NOT NULL,
            coordinates TEXT NOT NULL,
            position    INTEGER NOT NULL,
            updated_at  INTEGER NOT NULL
          )`,
          `CREATE TABLE IF NOT EXISTS cabus_zone_versions (
            id       INTEGER PRIMARY KEY AUTOINCREMENT,
            saved_at INTEGER NOT NULL,
            data     TEXT NOT NULL
          )`,
        ],
        "write"
      )
      .then(() => undefined)
      .catch((err) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

type ValidationResult = { ok: true; zones: Zone[] } | { ok: false; error: string };

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function validateRing(raw: unknown): LngLat[] | string {
  if (!Array.isArray(raw)) return "la forma de la zona no es válida";
  const points: LngLat[] = [];
  for (const p of raw) {
    if (!Array.isArray(p) || p.length < 2 || !isFiniteNumber(p[0]) || !isFiniteNumber(p[1])) {
      return "tiene un punto con coordenadas inválidas";
    }
    const [lng, lat] = p;
    if (lng < -180 || lng > 180 || lat < -90 || lat > 90) {
      return "tiene un punto fuera del rango de coordenadas";
    }
    points.push([lng, lat]);
  }
  const first = points[0];
  const last = points[points.length - 1];
  if (points.length > 1 && first[0] === last[0] && first[1] === last[1]) {
    points.pop();
  }
  if (points.length < 3) return "necesita al menos 3 puntos";
  if (points.length > MAX_POINTS) return `tiene más de ${MAX_POINTS} puntos`;
  return [...points, [points[0][0], points[0][1]]];
}

export function validateZones(input: unknown): ValidationResult {
  if (!Array.isArray(input)) return { ok: false, error: "Se esperaba una lista de zonas" };
  if (input.length === 0) return { ok: false, error: "Debe haber al menos una zona" };
  if (input.length > MAX_ZONES) return { ok: false, error: `Máximo ${MAX_ZONES} zonas` };

  const seenIds = new Set<string>();
  const zones: Zone[] = [];

  for (let i = 0; i < input.length; i++) {
    const z = input[i] as Record<string, unknown> | null;
    if (!z || typeof z !== "object") return { ok: false, error: `La zona #${i + 1} no es válida` };

    const name = typeof z.name === "string" ? z.name.trim() : "";
    const label = name ? `Zona "${name}"` : `La zona #${i + 1}`;

    if (!name) return { ok: false, error: `${label} necesita un nombre` };
    if (name.length > 60) return { ok: false, error: `${label}: el nombre es muy largo (máx. 60)` };

    const color = typeof z.color === "string" ? z.color.trim() : "";
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
      return { ok: false, error: `${label}: el color no es válido` };
    }

    const price = z.price;
    if (!isFiniteNumber(price) || !Number.isInteger(price) || price < 1 || price > 100000) {
      return { ok: false, error: `${label}: el precio debe ser un número entero mayor a 0` };
    }

    const ring = validateRing(z.coordinates);
    if (typeof ring === "string") return { ok: false, error: `${label} ${ring}` };

    let id = typeof z.id === "string" && /^[\w-]{1,40}$/.test(z.id) ? z.id : "";
    if (!id || seenIds.has(id)) id = nanoid(10);
    seenIds.add(id);

    zones.push({ id, name, color: color.toUpperCase(), price, coordinates: ring });
  }

  return { ok: true, zones };
}

export async function getZones(): Promise<{ zones: Zone[]; updatedAt: number | null }> {
  await ensureSchema();
  const result = await getClient().execute(
    `SELECT id, name, color, price, coordinates, updated_at
     FROM cabus_zones ORDER BY position ASC`
  );
  let updatedAt: number | null = null;
  const zones = result.rows.map((row) => {
    const rowUpdated = Number(row.updated_at);
    if (updatedAt === null || rowUpdated > updatedAt) updatedAt = rowUpdated;
    return {
      id: String(row.id),
      name: String(row.name),
      color: String(row.color),
      price: Number(row.price),
      coordinates: JSON.parse(String(row.coordinates)) as LngLat[],
    };
  });
  return { zones, updatedAt };
}

/** Reemplaza todas las zonas de forma atómica y guarda la nueva versión en el historial. */
export async function replaceZones(zones: Zone[]): Promise<number> {
  await ensureSchema();
  const now = Date.now();
  await getClient().batch(
    [
      "DELETE FROM cabus_zones",
      ...zones.map((z, position) => ({
        sql: `INSERT INTO cabus_zones (id, name, color, price, coordinates, position, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [z.id, z.name, z.color, z.price, JSON.stringify(z.coordinates), position, now],
      })),
      {
        sql: "INSERT INTO cabus_zone_versions (saved_at, data) VALUES (?, ?)",
        args: [now, JSON.stringify(zones)],
      },
      {
        sql: `DELETE FROM cabus_zone_versions WHERE id NOT IN (
                SELECT id FROM cabus_zone_versions ORDER BY id DESC LIMIT ?
              )`,
        args: [MAX_VERSIONS],
      },
    ],
    "write"
  );
  return now;
}

export async function listVersions(): Promise<ZoneVersion[]> {
  await ensureSchema();
  const result = await getClient().execute(
    `SELECT id, saved_at, json_array_length(data) AS zone_count
     FROM cabus_zone_versions ORDER BY id DESC`
  );
  return result.rows.map((row) => ({
    id: Number(row.id),
    savedAt: Number(row.saved_at),
    zoneCount: Number(row.zone_count),
  }));
}

/** Vuelve a aplicar una versión del historial. Devuelve null si la versión no existe. */
export async function restoreVersion(id: number): Promise<number | null> {
  await ensureSchema();
  const result = await getClient().execute({
    sql: "SELECT data FROM cabus_zone_versions WHERE id = ?",
    args: [id],
  });
  if (result.rows.length === 0) return null;
  const parsed = validateZones(JSON.parse(String(result.rows[0].data)));
  if (!parsed.ok) throw new Error(`Versión ${id} corrupta: ${parsed.error}`);
  return replaceZones(parsed.zones);
}

export function toFeatureCollection(zones: Zone[], updatedAt: number | null) {
  return {
    type: "FeatureCollection" as const,
    updatedAt,
    features: zones.map((z) => ({
      type: "Feature" as const,
      id: z.id,
      properties: { name: z.name, color: z.color, price: z.price },
      geometry: { type: "Polygon" as const, coordinates: [z.coordinates] },
    })),
  };
}
