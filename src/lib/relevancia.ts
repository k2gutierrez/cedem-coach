import fs from "node:fs";
import path from "node:path";
import { db } from "./supabase";
import { createHmac } from "node:crypto";

/* ------------------------------------------------------------------ */
/* Consejos (definición en datos/consejos-2026-27.json)                */
/* ------------------------------------------------------------------ */

export type AlumnoConsejo = { nombre: string; email: string };
export type ConsejoConfig = {
  n: string;
  coach: string;
  coachEmail: string;
  alumnos: AlumnoConsejo[];
  prueba?: boolean;
};

const RUTA_DATOS = path.join(process.cwd(), "datos", "consejos-2026-27.json");

export function consejosConfig(): ConsejoConfig[] {
  try {
    const j = JSON.parse(fs.readFileSync(RUTA_DATOS, "utf8")) as { consejos: ConsejoConfig[] };
    return j.consejos ?? [];
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ */
/* Tokens                                                              */
/* ------------------------------------------------------------------ */

const SECRETO =
  process.env.CALENDARIO_SECRETO || process.env.SUPABASE_SERVICE_ROLE_KEY || "cedem-relevancia";

export function tokenConsejo(id: string): string {
  return createHmac("sha256", SECRETO).update(`relevancia:${id}`).digest("hex").slice(0, 32);
}

/* ------------------------------------------------------------------ */
/* Rondas                                                              */
/* ------------------------------------------------------------------ */

export type Ronda = {
  id: string;
  nombre: string;
  periodo: string;
  abre_en: string;
  cierra_en: string | null;
  estado: "abierta" | "cerrada";
  cerrado_en: string | null;
  prueba?: boolean;
};

export type ConsejoRonda = {
  id: string;
  ronda_id: string;
  clave: string;
  nombre: string;
  coach_email: string;
  coach_nombre: string | null;
  alumnos: AlumnoConsejo[];
  token: string;
  cerrada_en?: string | null;
  asistencia_en?: string | null;
};

export async function listarRondas(): Promise<Ronda[]> {
  const { data } = await db
    .from("rondas")
    .select("id, nombre, periodo, abre_en, cierra_en, estado, cerrado_en, prueba")
    .order("creado_en", { ascending: false });
  return (data ?? []) as Ronda[];
}

export async function rondaPorId(id: string): Promise<Ronda | null> {
  const { data } = await db
    .from("rondas")
    .select("id, nombre, periodo, abre_en, cierra_en, estado, cerrado_en, prueba")
    .eq("id", id)
    .maybeSingle();
  return (data as Ronda) ?? null;
}

export async function consejosDeRonda(rondaId: string): Promise<ConsejoRonda[]> {
  const { data } = await db
    .from("ronda_consejos")
    .select("id, ronda_id, clave, nombre, coach_email, coach_nombre, alumnos, token, cerrada_en, asistencia_en")
    .eq("ronda_id", rondaId)
    .order("clave");
  return (data ?? []) as ConsejoRonda[];
}

/** Crea una ronda con todos los consejos del archivo. */
export async function crearRonda({
  nombre,
  periodo,
  creadoPor,
  soloPrueba = false,
  prueba = false,
}: {
  nombre: string;
  periodo: string;
  creadoPor: string;
  soloPrueba?: boolean;
  prueba?: boolean;
}): Promise<{ ok: true; rondaId: string } | { ok: false; error: string }> {
  const { data: ronda, error } = await db
    .from("rondas")
    .insert({
      nombre,
      periodo,
      abre_en: new Date().toISOString(),
      creado_por: creadoPor,
      prueba,
    })
    .select("id")
    .single();

  if (error || !ronda) return { ok: false, error: error?.message ?? "No se pudo crear la ronda." };

  const configs = consejosConfig().filter((c) => (soloPrueba ? c.prueba : !c.prueba));
  if (!configs.length) return { ok: false, error: "No hay consejos en el archivo de datos." };

  const filas = configs.map((c, i) => ({
    ronda_id: ronda.id,
    clave: `C${i + 1}`,
    nombre: c.n,
    coach_email: c.coachEmail.toLowerCase(),
    coach_nombre: c.coach,
    alumnos: c.alumnos,
    token: "",
  }));

  const { data: insertados, error: err2 } = await db
    .from("ronda_consejos")
    .insert(filas.map((f) => ({ ...f, token: `tmp-${crypto.randomUUID()}` })))
    .select("id");

  if (err2 || !insertados) return { ok: false, error: err2?.message ?? "No se pudieron crear los consejos." };

  // Token firmado con el id real
  await Promise.all(
    insertados.map((row, i) =>
      db.from("ronda_consejos").update({ token: tokenConsejo(row.id) }).eq("id", row.id)
    )
  );

  return { ok: true, rondaId: ronda.id };
}

/** La ronda ya no tiene fecha límite: se cierra a mano. */
export function rondaAbierta(ronda: Ronda): boolean {
  return ronda.estado === "abierta";
}

/** Cada Consejo se cierra por su cuenta. */
export function consejoAbierto(ronda: Ronda, consejo: ConsejoRonda): boolean {
  return rondaAbierta(ronda) && !consejo.cerrada_en;
}

/** Registra la asistencia una sola vez y la deja cerrada. */
export async function guardarAsistencia(
  consejoId: string,
  asistencia: Record<string, boolean>
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data: consejo } = await db
    .from("ronda_consejos")
    .select("asistencia_en")
    .eq("id", consejoId)
    .maybeSingle();

  if (consejo?.asistencia_en) {
    return { ok: false, error: "La asistencia de este Consejo ya quedó registrada." };
  }

  const { data: coach } = await db
    .from("relevancia_respuestas")
    .select("id")
    .eq("consejo_id", consejoId)
    .eq("rol", "coach")
    .maybeSingle();

  const ahora = new Date().toISOString();

  if (coach) {
    const { error } = await db
      .from("relevancia_respuestas")
      .update({ asistencia, actualizado_en: ahora })
      .eq("id", coach.id);
    if (error) return { ok: false, error: error.message };
  } else {
    const { data: fila } = await db
      .from("ronda_consejos")
      .select("ronda_id, coach_email")
      .eq("id", consejoId)
      .maybeSingle();
    if (!fila) return { ok: false, error: "Ese Consejo no existe." };

    const { error } = await db.from("relevancia_respuestas").insert({
      ronda_id: fila.ronda_id,
      consejo_id: consejoId,
      evaluador_email: String(fila.coach_email).toLowerCase(),
      rol: "coach",
      votos: {},
      asistencia,
    });
    if (error) return { ok: false, error: error.message };
  }

  await db.from("ronda_consejos").update({ asistencia_en: ahora }).eq("id", consejoId);
  return { ok: true };
}

export async function cerrarConsejo(consejoId: string, usuarioId: string) {
  await db
    .from("ronda_consejos")
    .update({ cerrada_en: new Date().toISOString(), cerrada_por: usuarioId })
    .eq("id", consejoId);
}

/** Cierra la ronda completa cuando ya no queda ningún Consejo abierto. */
export async function cerrarRondaSiCompleta(rondaId: string, usuarioId: string) {
  const consejos = await consejosDeRonda(rondaId);
  if (consejos.every((c) => c.cerrada_en)) await cerrarRonda(rondaId, usuarioId);
}

/* ------------------------------------------------------------------ */
/* Respuestas                                                          */
/* ------------------------------------------------------------------ */

export type Respuesta = {
  id: string;
  consejo_id: string;
  evaluador_email: string;
  rol: "alumno" | "coach";
  votos: Record<string, number>;
  asistencia: Record<string, boolean>;
  actualizado_en: string;
};

export async function respuestasDeConsejo(consejoId: string): Promise<Respuesta[]> {
  const { data } = await db
    .from("relevancia_respuestas")
    .select("id, consejo_id, evaluador_email, rol, votos, asistencia, actualizado_en")
    .eq("consejo_id", consejoId);
  return (data ?? []) as Respuesta[];
}

export async function guardarRespuesta({
  rondaId,
  consejoId,
  email,
  rol,
  votos,
  asistencia = {},
}: {
  rondaId: string;
  consejoId: string;
  email: string;
  rol: "alumno" | "coach";
  votos: Record<string, number>;
  asistencia?: Record<string, boolean>;
}) {
  const { error } = await db.from("relevancia_respuestas").upsert(
    {
      ronda_id: rondaId,
      consejo_id: consejoId,
      evaluador_email: email.toLowerCase(),
      rol,
      votos,
      asistencia,
      actualizado_en: new Date().toISOString(),
    },
    { onConflict: "consejo_id,evaluador_email" }
  );
  return error ? { ok: false as const, error: error.message } : { ok: true as const };
}

/* ------------------------------------------------------------------ */
/* Cálculo                                                             */
/* ------------------------------------------------------------------ */

export type Resultado = {
  email: string;
  nombre: string;
  promedio: number | null;
  notaCoach: number | null;
  final: number | null;
  ausente: boolean;
  contesto: boolean;
};

const redondear = (n: number) => Math.round(n * 10) / 10;

/**
 * Valor que cuenta una calificación. Si en el Consejo hubo algún ausente, el
 * "menos relevante" ya está ocupado por esa persona (que tiene 60 automático),
 * así que ningún presente baja de 80.
 */
export function votoEfectivo(valor: number, hayAusente: boolean): number {
  return hayAusente && valor === 60 ? 80 : valor;
}

/**
 * Aplica las reglas acordadas:
 * - Ausente: 60 automático, sin fórmula, y no puede contestar.
 * - Quien no contestó (o no asistió) cuenta como si diera 80 a todos.
 * - Si hubo ausente, el 60 de un presente cuenta como 80.
 * - Final = 40% promedio de compañeros + 60% nota del coach.
 */
export function calcular(consejo: ConsejoRonda, respuestas: Respuesta[]): Resultado[] {
  const alumnos = consejo.alumnos ?? [];
  const coach = respuestas.find((r) => r.rol === "coach");
  const asistencia = coach?.asistencia ?? {};
  const votosCoach = coach?.votos ?? {};

  const alumnosResp = new Map(
    respuestas.filter((r) => r.rol === "alumno").map((r) => [r.evaluador_email.toLowerCase(), r])
  );

  const ausente = (email: string) => asistencia[email] === false;
  const hayAusente = alumnos.some((a) => ausente(a.email));

  return alumnos.map((alumno) => {
    const email = alumno.email.toLowerCase();
    const contesto = alumnosResp.has(email);

    if (ausente(email)) {
      return { email, nombre: alumno.nombre, promedio: null, notaCoach: null, final: 60, ausente: true, contesto };
    }

    // Todos los demás alumnos cuentan: si no votaron (o no asistieron),
    // aportan 80; si votaron, su calificación.
    const companeros = alumnos.filter((p) => p.email.toLowerCase() !== email);
    const calificaciones = companeros.map((p) => {
      const resp = alumnosResp.get(p.email.toLowerCase());
      if (!resp) return 80;
      const valor = resp.votos[email];
      return typeof valor === "number" ? votoEfectivo(valor, hayAusente) : 80;
    });

    const promedio = calificaciones.length
      ? redondear(calificaciones.reduce((a, b) => a + b, 0) / calificaciones.length)
      : 80;

    const nota = votosCoach[email];
    const notaCoach =
      typeof nota === "number" ? votoEfectivo(nota, hayAusente) : null;
    const final = notaCoach === null ? null : redondear(0.4 * promedio + 0.6 * notaCoach);

    return { email, nombre: alumno.nombre, promedio, notaCoach, final, ausente: false, contesto };
  });
}

export async function guardarResultados(rondaId: string, consejoId: string, filas: Resultado[]) {
  const payload = filas
    .filter((f) => f.final !== null)
    .map((f) => ({
      ronda_id: rondaId,
      consejo_id: consejoId,
      alumno_email: f.email,
      nombre: f.nombre,
      promedio_companeros: f.promedio,
      nota_coach: f.notaCoach,
      final: f.final,
      ausente: f.ausente,
      actualizado_en: new Date().toISOString(),
    }));

  if (!payload.length) return;
  await db.from("relevancia_resultados").upsert(payload, { onConflict: "consejo_id,alumno_email" });
}

/**
 * ¿Puede cerrarse la ronda? Solo se exige al coach: quien no contesta cuenta
 * como si diera 80 a todos, así que no bloquea el cierre.
 */
export async function faltantesParaCerrar(
  rondaId: string
): Promise<{ consejo: string; faltan: string[] }[]> {
  const consejos = await consejosDeRonda(rondaId);
  const salida: { consejo: string; faltan: string[] }[] = [];

  for (const consejo of consejos) {
    const respuestas = await respuestasDeConsejo(consejo.id);
    if (!respuestas.some((r) => r.rol === "coach")) {
      salida.push({ consejo: consejo.nombre, faltan: ["el coach"] });
    }
  }

  return salida;
}

export async function cerrarRonda(rondaId: string, usuarioId: string) {
  await db
    .from("rondas")
    .update({ estado: "cerrada", cerrado_por: usuarioId, cerrado_en: new Date().toISOString() })
    .eq("id", rondaId);
}

export type AvanceConsejo = {
  consejo: ConsejoRonda;
  alumnos: number;
  contestaron: number;
  coach: boolean;
  asistencia: Record<string, boolean>;
  asistenciaRegistrada: boolean;
};

/**
 * Avance de todas las rondas en dos consultas (no una por Consejo).
 * Con 5 Consejos da igual; con 50, la diferencia es de 100 consultas a 2.
 */
export async function avanceDeRondas(
  rondaIds: string[]
): Promise<Map<string, { avance: AvanceConsejo[]; faltan: { consejo: string; faltan: string[] }[] }>> {
  const salida = new Map<string, { avance: AvanceConsejo[]; faltan: { consejo: string; faltan: string[] }[] }>();
  if (!rondaIds.length) return salida;

  const { data: consejosData } = await db
    .from("ronda_consejos")
    .select("id, ronda_id, clave, nombre, coach_email, coach_nombre, alumnos, token, cerrada_en, asistencia_en")
    .in("ronda_id", rondaIds)
    .order("clave");

  const consejos = (consejosData ?? []) as ConsejoRonda[];
  const ids = consejos.map((c) => c.id);

  let respuestas: {
    consejo_id: string;
    rol: "alumno" | "coach";
    votos: Record<string, number>;
    asistencia: Record<string, boolean>;
  }[] = [];
  if (ids.length) {
    const { data } = await db
      .from("relevancia_respuestas")
      .select("consejo_id, rol, votos, asistencia")
      .in("consejo_id", ids);
    respuestas = (data ?? []) as typeof respuestas;
  }

  const porConsejo = new Map<
    string,
    { alumnos: number; coach: boolean; asistencia: Record<string, boolean> }
  >();
  for (const r of respuestas) {
    const actual = porConsejo.get(r.consejo_id) ?? { alumnos: 0, coach: false, asistencia: {} };
    if (r.rol === "alumno") actual.alumnos += 1;
    // El coach "contestó" cuando ya calificó, no solo cuando pasó lista.
    if (r.rol === "coach") {
      if (Object.keys(r.votos ?? {}).length > 0) actual.coach = true;
      actual.asistencia = r.asistencia ?? {};
    }
    porConsejo.set(r.consejo_id, actual);
  }

  for (const rondaId of rondaIds) salida.set(rondaId, { avance: [], faltan: [] });

  for (const consejo of consejos) {
    const grupo = salida.get(consejo.ronda_id);
    if (!grupo) continue;

    const dato = porConsejo.get(consejo.id) ?? { alumnos: 0, coach: false, asistencia: {} };
    grupo.avance.push({
      consejo,
      alumnos: (consejo.alumnos ?? []).length,
      contestaron: dato.alumnos,
      coach: dato.coach,
      asistencia: dato.asistencia,
      asistenciaRegistrada: Boolean(consejo.asistencia_en),
    });

    if (!dato.coach) grupo.faltan.push({ consejo: consejo.nombre, faltan: ["el coach"] });
  }

  return salida;
}
