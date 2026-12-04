import { db } from "./supabase";
import type { Usuario } from "./sesion";

export type FilaAgenda = { fecha: string; hora: string; duracion: number };

/** Inserta varias sesiones de una vez, validando dueño y fechas. */
export async function agendarVariasBD({
  usuario,
  tipo,
  alumnoId,
  filas,
}: {
  usuario: Usuario;
  tipo: "consejo" | "individual";
  alumnoId?: string;
  filas: FilaAgenda[];
}): Promise<{ ok: true; creadas: number; repetidas: number } | { ok: false; error: string }> {
  if (!filas.length) return { ok: false, error: "Agrega al menos una fecha." };
  if (filas.length > 60) return { ok: false, error: "Máximo 60 fechas por vez." };

  let coachId = usuario.id;
  let nombreAlumno = "";

  if (tipo === "individual") {
    if (!alumnoId) return { ok: false, error: "Falta el alumno." };
    const { data: alumno } = await db
      .from("alumnos")
      .select("id, nombre, coach_id")
      .eq("id", alumnoId)
      .maybeSingle();

    if (!alumno) return { ok: false, error: "Ese alumno no existe." };
    if (usuario.rol !== "admin" && alumno.coach_id !== usuario.id) {
      return { ok: false, error: "Ese alumno no es tuyo." };
    }
    coachId = alumno.coach_id;
    nombreAlumno = alumno.nombre;
  }

  // Si ya existe una sesión del mismo tipo a la misma fecha y hora, no se repite.
  const fechas = [...new Set(filas.map((f) => f.fecha))];
  const { data: previas } = await db
    .from("sesiones")
    .select("fecha, hora, tipo")
    .eq("coach_id", coachId)
    .eq("tipo", tipo)
    .in("fecha", fechas);

  const ocupadas = new Set(
    (previas ?? []).map((p) => `${p.fecha}|${String(p.hora ?? "09:00").slice(0, 5)}`)
  );

  const nuevas = filas.filter((f) => !ocupadas.has(`${f.fecha}|${f.hora}`));
  if (!nuevas.length) {
    return { ok: true, creadas: 0, repetidas: filas.length };
  }

  const registros = nuevas.map((f) => ({
    coach_id: coachId,
    alumno_id: tipo === "individual" ? alumnoId : null,
    tipo,
    fecha: f.fecha,
    hora: f.hora,
    duracion_min: f.duracion,
    estado: "agendada",
    titulo: tipo === "consejo" ? "Consejo" : `Sesión con ${nombreAlumno}`,
    zoom_url: usuario.zoom_url,
  }));

  const { error } = await db.from("sesiones").insert(registros);
  if (error) return { ok: false, error: "No se pudieron agendar. Intenta de nuevo." };

  return { ok: true, creadas: registros.length, repetidas: filas.length - registros.length };
}
