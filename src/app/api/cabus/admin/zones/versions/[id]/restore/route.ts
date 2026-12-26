import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/src/lib/cabus/adminAuth";
import { getZones, restoreVersion, toFeatureCollection } from "@/src/lib/cabus/zones";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) {
    return NextResponse.json({ error: "Versión inválida" }, { status: 400 });
  }

  try {
    const updatedAt = await restoreVersion(id);
    if (updatedAt === null) {
      return NextResponse.json({ error: "Esa versión ya no existe" }, { status: 404 });
    }
    const { zones } = await getZones();
    return NextResponse.json(toFeatureCollection(zones, updatedAt));
  } catch (err) {
    console.error("[cabus/admin/zones/versions/restore] POST", err);
    return NextResponse.json({ error: "No se pudo restaurar la versión" }, { status: 500 });
  }
}
