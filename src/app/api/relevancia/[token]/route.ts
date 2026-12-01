import { NextResponse } from "next/server";
import { db } from "@/lib/supabase";
import { guardarAsistencia } from "@/lib/relevancia";
import { usuarioActual } from "@/lib/sesion";
import {
  calcular,
  consejoAbierto,
  respuestasDeConsejo,
  guardarRespuesta,
  rondaAbierta,
  rondaPorId,
  type ConsejoRonda,
  type Ronda,
} from "@/lib/relevancia";

async function cargar(token: string): Promise<{ consejo: ConsejoRonda; ronda: Ronda } | null> {
  const { data: consejo } = await db
    .from("ronda_consejos")
    .select("id, ronda_id, clave, nombre, coach_email, coach_nombre, alumnos, token, cerrada_en, asistencia_en")
    .eq("token", token)
    .maybeSingle();

  if (!consejo) return null;
  const ronda = await rondaPorId(consejo.ronda_id);
  if (!ronda) return null;
  return { consejo: consejo as ConsejoRonda, ronda };
}

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const cargado = await cargar(token);
  if (!cargado) return NextResponse.json({ error: "Liga no válida." }, { status: 404 });

  const { consejo, ronda } = cargado;
  const cuerpo = (await req.json().catch(() => ({}))) as {
    accion?: "cargar" | "votar" | "asistencia";
    email?: string;
    votos?: Record<string, number>;
    asistencia?: Record<string, boolean>;
  };

  const email = String(cuerpo.email || "").trim().toLowerCase();
  if (!email) return NextResponse.json({ error: "Escribe tu correo." }, { status: 400 });

  const alumnos = consejo.alumnos ?? [];
  const esCoach = email === consejo.coach_email.toLowerCase();
  const esAlumno = alumnos.some((a) => a.email.toLowerCase() === email);

  if (!esCoach && !esAlumno) {
    return NextResponse.json(
      { error: "Ese correo no está en este Consejo. Revisa que sea el que registraste para el máster." },
      { status: 403 }
    );
  }

  const respuestas = await respuestasDeConsejo(consejo.id);
  const coachResp = respuestas.find((r) => r.rol === "coach");

  // El coach puede cambiar la asistencia en el mismo envío: se valida contra
  // la asistencia nueva, no contra la que estaba guardada.
  const asistenciaNueva = cuerpo.accion === "votar" && esCoach ? cuerpo.asistencia ?? {} : null;
  const asistencia = asistenciaNueva ?? coachResp?.asistencia ?? {};

  const abierta = consejoAbierto(ronda, consejo);

  // Primero el pase de lista del coach; después los alumnos.
  const sinLista = !esCoach && !consejo.asistencia_en;
  const ausente = !esCoach && coachResp?.asistencia?.[email] === false;


  if (cuerpo.accion === "asistencia") {
    if (!esCoach) {
      return NextResponse.json({ error: "Solo el coach puede registrar la asistencia." }, { status: 403 });
    }
    if (!abierta) {
      return NextResponse.json({ error: "La evaluación está cerrada." }, { status: 409 });
    }

    const enviada = cuerpo.asistencia ?? {};
    const limpia: Record<string, boolean> = {};
    for (const a of alumnos) limpia[a.email.toLowerCase()] = enviada[a.email.toLowerCase()] !== false;

    const r = await guardarAsistencia(consejo.id, limpia);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 409 });

    return NextResponse.json({ ok: true, asistencia: limpia });
  }

  if (cuerpo.accion !== "votar") {
    if (ausente) {
      return NextResponse.json(
        { error: "No asististe a este Consejo, por eso no puedes contestar la evaluación." },
        { status: 403 }
      );
    }
    if (sinLista) {
      return NextResponse.json(
        { error: "Tu coach todavía no ha pasado lista. Vuelve a intentarlo en unos minutos." },
        { status: 409 }
      );
    }

    return NextResponse.json({
      ok: true,
      abierta,
      ronda: { nombre: ronda.nombre, periodo: ronda.periodo, cierra: ronda.cierra_en, estado: consejo.cerrada_en ? "cerrada" : ronda.estado },
      consejo: { nombre: consejo.nombre, coach: consejo.coach_nombre },
      rol: esCoach ? "coach" : "alumno",
      email,
      participantes: alumnos.map((a) => ({
        nombre: a.nombre,
        email: a.email.toLowerCase(),
        presente: asistencia[a.email.toLowerCase()] !== false,
      })),
      coachContesto: Boolean(coachResp),
      asistenciaRegistrada: Boolean(consejo.asistencia_en),
      miVoto: respuestas.find((r) => r.evaluador_email.toLowerCase() === email)?.votos ?? null,
      miAsistencia: coachResp?.asistencia ?? null,
    });
  }

  if (!abierta) {
    return NextResponse.json({ error: "La evaluación está cerrada." }, { status: 409 });
  }

  if (ausente) {
    return NextResponse.json(
      { error: "No asististe a este Consejo, por eso no puedes contestar la evaluación." },
      { status: 403 }
    );
  }

  if (sinLista) {
    return NextResponse.json(
      { error: "Tu coach todavía no ha pasado lista. Vuelve a intentarlo en unos minutos." },
      { status: 409 }
    );
  }


  const votos = { ...(cuerpo.votos ?? {}) };
  const presente = (e: string) => asistencia[e] !== false;

  // Si el coach marca a alguien como ausente, su calificación sobra: se ignora.
  if (esCoach) {
    for (const clave of Object.keys(votos)) if (!presente(clave)) delete votos[clave];
    if (!consejo.asistencia_en) {
      return NextResponse.json(
        { error: "Primero registra la asistencia; después podrás calificar." },
        { status: 409 }
      );
    }
  }
  const evaluables = esCoach
    ? alumnos.map((a) => a.email.toLowerCase()).filter(presente)
    : alumnos
        .map((a) => a.email.toLowerCase())
        .filter((e) => e !== email && presente(e));

  // Reglas: solo los evaluables, sin auto-calificarse, un 100 y un 60 como máximo.
  const claves = Object.keys(votos);
  if (claves.some((k) => !evaluables.includes(k))) {
    return NextResponse.json({ error: "Hay una calificación para alguien que no está en este Consejo." }, { status: 400 });
  }
  if (claves.some((k) => ![100, 80, 60].includes(votos[k]))) {
    return NextResponse.json({ error: "Las calificaciones solo pueden ser 100, 80 o 60." }, { status: 400 });
  }

  const hayCien = claves.filter((k) => votos[k] === 100).length;
  const haySesenta = claves.filter((k) => votos[k] === 60).length;
  if (evaluables.length > 1 && (hayCien > 1 || haySesenta > 1)) {
    return NextResponse.json(
      { error: "Elige un solo más relevante y un solo menos relevante." },
      { status: 400 }
    );
  }

  // Si el coach no marcó a alguien, ese alguien va con 80 (el "resto").
  if (esCoach && Object.keys(votos).length > 0) {
    for (const e of evaluables) if (typeof votos[e] !== "number") votos[e] = 80;
  }

  // El coach además marca la asistencia de todos.
  const asistenciaFinal = coachResp?.asistencia ?? {};


  const guardado = await guardarRespuesta({
    rondaId: ronda.id,
    consejoId: consejo.id,
    email,
    rol: esCoach ? "coach" : "alumno",
    votos,
    asistencia: asistenciaFinal,
  });

  if (!guardado.ok) return NextResponse.json({ error: guardado.error }, { status: 500 });

  return NextResponse.json({ ok: true, guardado: true, rol: esCoach ? "coach" : "alumno" });
}

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const usuario = await usuarioActual();
  if (!usuario || usuario.rol !== "admin") {
    return NextResponse.json({ error: "Solo la coordinación ve las calificaciones." }, { status: 403 });
  }

  const { token } = await params;
  const cargado = await cargar(token);
  if (!cargado) return NextResponse.json({ error: "Liga no válida." }, { status: 404 });

  const respuestas = await respuestasDeConsejo(cargado.consejo.id);
  const filas = calcular(cargado.consejo, respuestas);

  return NextResponse.json({
    abierta: consejoAbierto(cargado.ronda, cargado.consejo),
    ronda: cargado.ronda.nombre,
    consejo: cargado.consejo.nombre,
    resultados: filas,
  });
}
