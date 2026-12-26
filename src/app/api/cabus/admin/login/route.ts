import { NextRequest, NextResponse } from "next/server";
import {
  checkPassword,
  clearFailures,
  clientIp,
  isThrottled,
  issueToken,
  recordFailure,
} from "@/src/lib/cabus/adminAuth";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const ip = clientIp(request);
  if (isThrottled(ip)) {
    return NextResponse.json(
      { error: "Demasiados intentos. Espera 15 minutos e intenta de nuevo." },
      { status: 429 }
    );
  }

  let body: { password?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const password = typeof body.password === "string" ? body.password : "";

  try {
    if (!password || !checkPassword(password)) {
      recordFailure(ip);
      return NextResponse.json({ error: "Contraseña incorrecta" }, { status: 401 });
    }
    clearFailures(ip);
    return NextResponse.json(issueToken());
  } catch (err) {
    console.error("[cabus/admin/login]", err);
    return NextResponse.json(
      { error: "El panel no está configurado en el servidor" },
      { status: 500 }
    );
  }
}
