import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/src/lib/cabus/adminAuth";
import { listVersions } from "@/src/lib/cabus/zones";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    return NextResponse.json({ versions: await listVersions() });
  } catch (err) {
    console.error("[cabus/admin/zones/versions] GET", err);
    return NextResponse.json({ error: "No se pudo cargar el historial" }, { status: 500 });
  }
}
