import { NextResponse } from "next/server";
import { db } from "@/lib/supabase";
import { usuarioActual } from "@/lib/sesion";

/** Entrega el documento con una liga firmada que caduca rápido. */
export async function GET(req: Request) {
  const usuario = await usuarioActual();
  if (!usuario) return NextResponse.json({ error: "Tu sesión venció." }, { status: 401 });

  const id = new URL(req.url).searchParams.get("id") || "";
  const { data: junta } = await db
    .from("juntas_tecnicas")
    .select("coach_id, archivo_url, nombre_archivo")
    .eq("id", id)
    .maybeSingle();

  if (!junta) return NextResponse.json({ error: "no_existe" }, { status: 404 });
  if (usuario.rol !== "admin" && junta.coach_id !== usuario.id) {
    return NextResponse.json({ error: "no_existe" }, { status: 404 });
  }
  if (!junta.archivo_url) return NextResponse.json({ error: "sin_archivo" }, { status: 404 });

  const { data: firma } = await db.storage.from("sesiones").createSignedUrl(junta.archivo_url, 120);
  if (!firma?.signedUrl) return NextResponse.json({ error: "sin_archivo" }, { status: 404 });

  return NextResponse.redirect(firma.signedUrl);
}
