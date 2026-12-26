import { NextResponse } from "next/server";
import { getZones, toFeatureCollection } from "@/src/lib/cabus/zones";

export const dynamic = "force-dynamic";

// Público: la landing lo usa para cotizar. Si falla, la landing usa sus zonas empaquetadas.
export async function GET() {
  try {
    const { zones, updatedAt } = await getZones();
    return NextResponse.json(toFeatureCollection(zones, updatedAt), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[cabus/zones] GET", err);
    return NextResponse.json({ error: "No se pudieron cargar las zonas" }, { status: 500 });
  }
}
