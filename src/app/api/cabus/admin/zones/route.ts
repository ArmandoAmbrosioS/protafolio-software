import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/src/lib/cabus/adminAuth";
import { replaceZones, toFeatureCollection, validateZones } from "@/src/lib/cabus/zones";

export const dynamic = "force-dynamic";

// Reemplaza el conjunto completo de zonas. Body: { zones: [{ id, name, color, price, coordinates }] }
export async function PUT(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  let body: { zones?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const parsed = validateZones(body.zones);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const updatedAt = await replaceZones(parsed.zones);
    return NextResponse.json(toFeatureCollection(parsed.zones, updatedAt));
  } catch (err) {
    console.error("[cabus/admin/zones] PUT", err);
    return NextResponse.json({ error: "No se pudieron guardar las zonas" }, { status: 500 });
  }
}
