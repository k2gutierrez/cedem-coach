import { NextResponse } from "next/server";
import { db } from "@/lib/supabase";
import { usuarioActual } from "@/lib/sesion";
import { sincronizarJunta } from "@/lib/monday-juntas";

export const maxDuration = 60;

/** Reintenta el envío de una junta o de todas las pendientes. */
export async function POST(req: Request) {
  const usuario = await usuarioActual();
  if (!usuario) return NextResponse.json({ error: "Tu sesión venció." }, { status: 401 });

  const { id, pendientes } = (await req.json().catch(() => ({}))) as { id?: string; pendientes?: boolean };

  if (pendientes) {
    let consulta = db.from("juntas_tecnicas").select("id, coach_id").neq("monday_estado", "enviado");
    if (usuario.rol !== "admin") consulta = consulta.eq("coach_id", usuario.id);
    const { data } = await consulta;

    let bien = 0;
    let mal = 0;
    for (const j of data ?? []) {
      const r = await sincronizarJunta(j.id);
      if (r.ok && r.archivo) bien += 1;
      else mal += 1;
    }
    return NextResponse.json({ ok: true, enviadas: bien, con_error: mal });
  }

  if (!id) return NextResponse.json({ error: "Falta la junta." }, { status: 400 });

  const { data: junta } = await db.from("juntas_tecnicas").select("coach_id").eq("id", id).maybeSingle();
  if (!junta) return NextResponse.json({ error: "Esa junta no existe." }, { status: 404 });
  if (usuario.rol !== "admin" && junta.coach_id !== usuario.id) {
    return NextResponse.json({ error: "Esa junta no es tuya." }, { status: 403 });
  }

  const r = await sincronizarJunta(id);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 502 });
  return NextResponse.json({ ok: true, archivo: r.archivo });
}
