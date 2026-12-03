import { NextResponse } from "next/server";
import { db } from "@/lib/supabase";
import { usuarioActual } from "@/lib/sesion";
import { consejosDeRonda } from "@/lib/relevancia";

export const maxDuration = 30;

/**
 * Corrige la asistencia de un Consejo (solo coordinación).
 * Se usa cuando el coach se equivocó al pasar lista y ya no puede cambiarla.
 */
export async function POST(req: Request) {
  const usuario = await usuarioActual();
  if (!usuario || usuario.rol !== "admin") {
    return NextResponse.json({ error: "Solo la coordinación corrige la asistencia." }, { status: 403 });
  }

  const { rondaId, consejoId, asistencia } = (await req.json().catch(() => ({}))) as {
    rondaId?: string;
    consejoId?: string;
    asistencia?: Record<string, boolean>;
  };
  if (!rondaId || !consejoId || !asistencia) {
    return NextResponse.json({ error: "Faltan datos del Consejo." }, { status: 400 });
  }

  const consejo = (await consejosDeRonda(rondaId)).find((c) => c.id === consejoId);
  if (!consejo) return NextResponse.json({ error: "Ese Consejo no es de esta ronda." }, { status: 404 });
  if (consejo.cerrada_en) {
    return NextResponse.json(
      { error: "Ese Consejo ya está cerrado: la calificación está congelada." },
      { status: 409 }
    );
  }

  const limpia: Record<string, boolean> = {};
  for (const a of consejo.alumnos ?? []) {
    const email = a.email.toLowerCase();
    limpia[email] = asistencia[email] !== false;
  }

  const { data: coach } = await db
    .from("relevancia_respuestas")
    .select("id, votos")
    .eq("consejo_id", consejoId)
    .eq("rol", "coach")
    .maybeSingle();

  if (!coach) {
    return NextResponse.json({ error: "Ese Consejo todavía no tiene pase de lista." }, { status: 409 });
  }

  // Si el coach ya calificó, se ajustan sus votos: quien ahora está presente y
  // no tenía nota queda en 80; quien ahora falta se le quita la calificación.
  const votos: Record<string, number> = { ...(coach.votos ?? {}) };
  for (const [email, presente] of Object.entries(limpia)) {
    if (presente && typeof votos[email] !== "number") votos[email] = 80;
    if (!presente) delete votos[email];
  }

  const { error } = await db
    .from("relevancia_respuestas")
    .update({ asistencia: limpia, votos, actualizado_en: new Date().toISOString() })
    .eq("id", coach.id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true, asistencia: limpia });
}
