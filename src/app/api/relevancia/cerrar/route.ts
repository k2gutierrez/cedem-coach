import { NextResponse } from "next/server";
import { usuarioActual } from "@/lib/sesion";
import { calcular, cerrarConsejo, cerrarRondaSiCompleta, consejosDeRonda, guardarResultados, respuestasDeConsejo } from "@/lib/relevancia";

export const maxDuration = 30;

/** Cierra un Consejo: calcula, congela y avisa si falta el coach. */
export async function POST(req: Request) {
  const usuario = await usuarioActual();
  if (!usuario || usuario.rol !== "admin") {
    return NextResponse.json({ error: "Solo la coordinación cierra." }, { status: 403 });
  }

  const { rondaId, consejoId } = (await req.json().catch(() => ({}))) as {
    rondaId?: string;
    consejoId?: string;
  };
  if (!rondaId || !consejoId) return NextResponse.json({ error: "Falta el Consejo." }, { status: 400 });

  const consejos = await consejosDeRonda(rondaId);
  const consejo = consejos.find((c) => c.id === consejoId);
  if (!consejo) return NextResponse.json({ error: "Ese Consejo no es de esta ronda." }, { status: 404 });
  if (consejo.cerrada_en) return NextResponse.json({ error: "Ese Consejo ya estaba cerrado." }, { status: 409 });

  const respuestas = await respuestasDeConsejo(consejoId);
  const coach = respuestas.find((r) => r.rol === "coach");
  if (!coach || Object.keys(coach.votos ?? {}).length === 0) {
    return NextResponse.json(
      { error: "Todavía no califica el coach de ese Consejo." },
      { status: 409 }
    );
  }

  await guardarResultados(rondaId, consejoId, calcular(consejo, respuestas));
  await cerrarConsejo(consejoId, usuario.id);
  await cerrarRondaSiCompleta(rondaId, usuario.id);

  return NextResponse.json({ ok: true, consejo: consejo.nombre });
}
