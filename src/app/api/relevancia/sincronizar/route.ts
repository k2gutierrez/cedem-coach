import { NextResponse } from "next/server";
import { usuarioActual } from "@/lib/sesion";
import { calcular, consejosDeRonda, guardarResultados, respuestasDeConsejo } from "@/lib/relevancia";
import { sincronizarRonda } from "@/lib/monday-relevancia";

export const maxDuration = 60;

/** Envía los resultados de una ronda al tablero de monday (solo admin). */
export async function POST(req: Request) {
  const usuario = await usuarioActual();
  if (!usuario || usuario.rol !== "admin") {
    return NextResponse.json({ error: "Solo la coordinación sincroniza." }, { status: 403 });
  }

  const { rondaId } = (await req.json().catch(() => ({}))) as { rondaId?: string };
  if (!rondaId) return NextResponse.json({ error: "Falta la ronda." }, { status: 400 });

  for (const consejo of await consejosDeRonda(rondaId)) {
    const respuestas = await respuestasDeConsejo(consejo.id);
    await guardarResultados(rondaId, consejo.id, calcular(consejo, respuestas));
  }

  const r = await sincronizarRonda(rondaId);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 502 });

  return NextResponse.json({ creados: r.creados, actualizados: r.actualizados });
}
