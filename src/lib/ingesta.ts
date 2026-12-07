import { db } from "./supabase";
import { analizarSesion } from "./agente";
import { ErrorIngesta, extraer } from "./extraer";
import { tareasHasta } from "./datos";
import type { Usuario } from "./sesion";

export const LIMITE_BYTES = 50 * 1024 * 1024; // 50 MB: lo que acepta el bucket

type Fallo = { ok: false; error: string; codigo?: string };

/**
 * Paso 1: convierte el archivo en texto y guarda la sesión. Sin IA, para que
 * la función del servidor no se acerque al tiempo máximo.
 */
export async function guardarArchivo({
  usuario,
  alumnoId,
  fecha,
  archivo,
  tipo = "individual",
  sesionId,
  reemplazar = false,
}: {
  usuario: Usuario;
  alumnoId: string;
  fecha: string;
  archivo: File;
  tipo?: "individual" | "consejo";
  sesionId?: string;
  reemplazar?: boolean;
}): Promise<{ ok: true; sesionId: string; alumnoId: string | null; caracteres: number } | Fallo> {
  const esConsejo = tipo === "consejo";
  if (!alumnoId && !esConsejo) return { ok: false, error: "Elige el alumno.", codigo: "sin_alumno" };
  if (!archivo || archivo.size === 0) return { ok: false, error: "Elige el archivo de la sesión.", codigo: "sin_archivo" };
  if (archivo.size > LIMITE_BYTES) {
    return { ok: false, codigo: "archivo_muy_grande", error: "El archivo pasa de 50 MB." };
  }

  const alumno = esConsejo
    ? null
    : (await db.from("alumnos").select("id, nombre, coach_id").eq("id", alumnoId).maybeSingle()).data;

  if (!esConsejo) {
    if (!alumno) return { ok: false, error: "Ese alumno no existe.", codigo: "alumno_inexistente" };
    if (usuario.rol !== "admin" && alumno.coach_id !== usuario.id) {
      return { ok: false, error: "Ese alumno no es tuyo.", codigo: "sin_permiso" };
    }
  }

  let leido;
  try {
    const buffer = Buffer.from(await archivo.arrayBuffer());
    leido = await extraer(buffer, archivo.name, archivo.type);
  } catch (e) {
    if (e instanceof ErrorIngesta) return { ok: false, error: e.message, codigo: e.codigo };
    return { ok: false, error: `No se pudo leer el archivo: ${(e as Error).message}`, codigo: "lectura" };
  }

  // Si el coach eligió una sesión ya agendada, se completa esa.
  let idPrevia: string | null = null;
  if (sesionId) {
    const { data: elegida } = await db
      .from("sesiones")
      .select("id, coach_id")
      .eq("id", sesionId)
      .maybeSingle();
    if (!elegida) return { ok: false, error: "Esa sesión no existe.", codigo: "no_existe" };
    if (usuario.rol !== "admin" && elegida.coach_id !== usuario.id) {
      return { ok: false, error: "Esa sesión no es tuya.", codigo: "sin_permiso" };
    }
    idPrevia = elegida.id;
  }

  // Si ya hay una sesión de ese alumno en esa fecha: se avisa, o se reemplaza.
  if (!idPrevia && !esConsejo) {
    const { data: yaExiste } = await db
      .from("sesiones")
      .select("id")
      .eq("alumno_id", alumnoId)
      .eq("fecha", fecha)
      .not("transcripcion", "is", null)
      .limit(1)
      .maybeSingle();

    if (yaExiste) idPrevia = yaExiste.id;
  }

  let fechaFinal = fecha;
  if (idPrevia) {
    const { data: original } = await db.from("sesiones").select("fecha").eq("id", idPrevia).maybeSingle();
    if (original?.fecha) fechaFinal = original.fecha;
  }

  // Si la sesión ya tenía transcripción, el nuevo archivo se suma.
  let acumulada: string | null = null;
  if (idPrevia && !reemplazar) {
    const { data: anterior } = await db
      .from("sesiones")
      .select("transcripcion, titulo")
      .eq("id", idPrevia)
      .maybeSingle();
    const previo = (anterior?.transcripcion ?? "").trim();
    if (previo) {
      acumulada = `${previo}\n\n--- ${leido.tipo.toUpperCase()} · ${archivo.name} ---\n\n${leido.texto}`;
    }
  }

  const datos = {
    // La sesión pertenece al coach del alumno; si quien sube es admin, no se la queda.
    coach_id: esConsejo ? usuario.id : (alumno?.coach_id ?? usuario.id),
    alumno_id: esConsejo ? null : alumnoId,
    tipo: esConsejo ? "consejo" : "individual",
    fecha: fechaFinal,
    titulo: esConsejo ? "Consejo" : `Sesión con ${alumno!.nombre}`,
    estado: "realizada",
    transcripcion: acumulada ?? leido.texto,
    entrada_tipo: leido.tipo,
  };

  const { data: previa } = idPrevia
    ? { data: { id: idPrevia } }
    : await db
    .from("sesiones")
    .select("id")
    .eq("alumno_id", esConsejo ? "00000000-0000-0000-0000-000000000000" : alumnoId)
    .eq("fecha", fecha)
    .eq("estado", "agendada")
    .limit(1)
    .maybeSingle();

  if (previa?.id) {
    const { error } = await db.from("sesiones").update(datos).eq("id", previa.id);
    if (error) {
      console.error("[ingesta] guardar:", error);
      return { ok: false, error: "No se pudo guardar. Intenta de nuevo.", codigo: "guardado" };
    }
    await guardarComoAnexo({ usuario, sesionId: previa.id, alumnoId: esConsejo ? null : alumnoId, archivo, texto: leido.texto, coachId: datos.coach_id });
    return { ok: true, sesionId: previa.id, alumnoId: esConsejo ? null : alumnoId, caracteres: leido.caracteres };
  }

  const { data: creada, error } = await db.from("sesiones").insert(datos).select("id").single();
  if (error || !creada) return { ok: false, error: `No se pudo guardar: ${error?.message}`, codigo: "guardado" };

  await guardarComoAnexo({ usuario, sesionId: creada.id, alumnoId: esConsejo ? null : alumnoId, archivo, texto: leido.texto, coachId: datos.coach_id });
  return { ok: true, sesionId: creada.id, alumnoId: esConsejo ? null : alumnoId, caracteres: leido.caracteres };
}

/** Notas y documentos que el coach subió de esa sesión o de ese alumno. */
async function notasParaMinuta(
  sesionId: string,
  alumnoId: string | null,
  coachId: string
): Promise<string> {
  // Notas de esa sesión, del alumno y del espacio del Consejo del coach.
  const filtros = [`sesion_id.eq.${sesionId}`];
  if (alumnoId) filtros.push(`alumno_id.eq.${alumnoId}`);
  else filtros.push(`and(coach_id.eq.${coachId},alumno_id.is.null,sesion_id.is.null)`);

  const { data } = await db
    .from("anexos")
    .select("nombre, texto, sesion_id, alumno_id")
    .or(filtros.join(","))
    .order("creado_en", { ascending: false })
    .limit(8);

  return (data ?? [])
    .filter((a) => (a.texto ?? "").trim().length > 20)
    .map((a) => `— ${a.nombre}: ${String(a.texto).slice(0, 1200)}`)
    .join("\n\n");
}

/** Lista de personas que pueden aparecer en la sesión, para que el modelo las nombre bien. */
async function rosterDeSesion(
  coachId: string,
  esConsejo: boolean,
  alumno: { nombre: string; empresa?: string | null } | null
): Promise<string> {
  const { data: coach } = await db.from("coaches").select("nombre").eq("id", coachId).maybeSingle();
  const partes: string[] = [coach?.nombre ? `${coach.nombre} (coach)` : "El coach"];

  if (esConsejo) {
    const { data: alumnos } = await db.from("alumnos").select("nombre, empresa").eq("coach_id", coachId).order("nombre");
    for (const a of alumnos ?? []) partes.push(`${a.nombre}${a.empresa ? ` (${a.empresa})` : ""}`);
  } else if (alumno) {
    partes.push(`${alumno.nombre} (alumno)${alumno.empresa ? ` · ${alumno.empresa}` : ""}`);
  }

  return partes.join(" · ");
}

/**
 * Cambia los nombres que devolvió el modelo por los del catálogo (alumnos del
 * coach y el coach), para que la minuta no diga "Guillermo Uru" o "Diego Aviles".
 */
async function normalizarAsistentes(nombres: string[], coachId: string): Promise<string[]> {
  if (!nombres.length) return [];

  const sinAcentos = (t: string) =>
    t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z ]/g, " ").trim();

  const [{ data: alumnos }, { data: coach }] = await Promise.all([
    db.from("alumnos").select("nombre").eq("coach_id", coachId),
    db.from("coaches").select("nombre").eq("id", coachId).maybeSingle(),
  ]);

  const catalogo = [...(alumnos ?? []).map((a) => a.nombre), ...(coach?.nombre ? [coach.nombre] : [])];
  const salida: string[] = [];

  for (const nombre of nombres) {
    const dicho = sinAcentos(nombre);
    const palabras = dicho.split(" ").filter((p) => p.length > 2);
    const primero = palabras[0] ?? "";

    const encontrado = catalogo.find((oficial) => {
      const real = sinAcentos(oficial);
      const suyas = real.split(" ").filter((p) => p.length > 2);
      if (!suyas.length) return false;
      if (suyas[0] !== primero) return false;
      // Coincide el nombre: basta con que comparta un apellido o sea el mismo.
      return suyas.some((p) => palabras.includes(p)) || palabras.length === 1;
    });

    const final = encontrado ?? nombre;
    if (!salida.some((x) => sinAcentos(x) === sinAcentos(final))) salida.push(final);
  }

  return salida.slice(0, 20);
}

/** Cada archivo de sesión se guarda además como anexo: queda el rastro y sus vectores. */
async function guardarComoAnexo({
  usuario,
  sesionId,
  alumnoId,
  archivo,
  texto,
  coachId,
}: {
  usuario: Usuario;
  sesionId: string;
  alumnoId: string | null;
  archivo: File;
  texto: string;
  coachId: string;
}) {
  try {
    const { crearAnexo } = await import("./anexos");
    await crearAnexo({
      coachId,
      creadoPor: usuario.id,
      alumnoId,
      sesionId,
      nombre: archivo.name,
      texto,
      archivo: null, // el binario ya está en el bucket de la sesión
    });
  } catch (e) {
    console.error("[ingesta] no se pudo guardar el anexo de la sesión:", e);
  }
}

/**
 * Paso 2: analiza una sesión ya guardada. Es la parte lenta (IA), así que va en
 * su propia petición para no arrastrar a la subida.
 */
export async function analizarGuardada({
  usuario,
  sesionId,
  forzar = false,
}: {
  usuario: Usuario;
  sesionId: string;
  forzar?: boolean;
}): Promise<{ ok: true; sesionId: string; alumnoId: string | null; resumen: string } | Fallo> {
  const { data: sesion } = await db
    .from("sesiones")
    .select("id, coach_id, alumno_id, tipo, fecha, duracion_min, transcripcion, resumen_ejecutivo, alumnos(id, nombre, empresa, reto, etapa)")
    .eq("id", sesionId)
    .maybeSingle();

  if (!sesion) return { ok: false, error: "Esa sesión no existe.", codigo: "no_existe" };
  if (usuario.rol !== "admin" && sesion.coach_id !== usuario.id) {
    return { ok: false, error: "Esa sesión no es tuya.", codigo: "sin_permiso" };
  }
  if (!sesion.transcripcion) {
    return { ok: false, error: "La sesión no tiene texto que analizar.", codigo: "sin_texto" };
  }
  if (sesion.resumen_ejecutivo && !forzar) {
    return { ok: true, sesionId, alumnoId: sesion.alumno_id, resumen: sesion.resumen_ejecutivo };
  }

  const alumno = (sesion.alumnos as unknown as {
    nombre: string;
    empresa: string | null;
    reto: string | null;
    etapa: string | null;
  } | null);

  const contextoAlumno = alumno ?? {
    nombre: sesion.tipo === "consejo" ? "Consejo del grupo (todos los alumnos)" : "Alumno",
    empresa: null,
    reto: null,
    etapa: null,
  };

  let analisis;
  try {
    const tareas = await tareasHasta(sesion.fecha);
    analisis = await analizarSesion({
      transcripcion: sesion.transcripcion,
      alumno: contextoAlumno,
      duracionMin: sesion.duracion_min,
      esConsejo: sesion.tipo === "consejo",
      roster: await rosterDeSesion(sesion.coach_id, sesion.tipo === "consejo", alumno),
      notasCoach: await notasParaMinuta(sesionId, sesion.alumno_id, sesion.coach_id),
      tareas: tareas.map((t) => ({ id: t.id, titulo: t.titulo, asignatura: (t as { asignatura?: string }).asignatura })),
    });
  } catch (e) {
    if (e instanceof ErrorIngesta) return { ok: false, error: e.message, codigo: e.codigo };
    return { ok: false, error: `El agente no pudo analizar: ${(e as Error).message}`, codigo: "analisis" };
  }

  // Los nombres que detecta el modelo se ajustan a los del catálogo.
  const asistentes = await normalizarAsistentes(analisis.asistentes, sesion.coach_id);

  const cambios: Record<string, unknown> = {
    resumen_ejecutivo: analisis.resumen,
    conclusiones: analisis.conclusiones || null,
    nota_coach: analisis.nota || null,
  };

  // Se guarda en orden: si la base todavía no tiene alguna columna nueva, se omite.
  const intentos = [
    {
      ...cambios,
      asistentes: asistentes.length ? asistentes : null,
      participantes: analisis.participantes.length ? analisis.participantes : null,
      temas_abiertos: analisis.temasAbiertos.length ? analisis.temasAbiertos : null,
      riesgos: analisis.riesgos.length ? analisis.riesgos : null,
    },
    {
      ...cambios,
      asistentes: asistentes.length ? asistentes : null,
      participantes: analisis.participantes.length ? analisis.participantes : null,
    },
    { ...cambios, asistentes: asistentes.length ? asistentes : null },
    cambios,
  ];

  for (const intento of intentos) {
    const { error } = await db.from("sesiones").update(intento).eq("id", sesionId);
    if (!error) break;
  }

  await db.from("hallazgos").delete().eq("sesion_id", sesionId);
  await db.from("compromisos").delete().eq("sesion_id", sesionId);
  await db.from("tarea_sesion").delete().eq("sesion_id", sesionId);

  if (analisis.hallazgos.length) {
    const filas = analisis.hallazgos.map((h) => ({
      sesion_id: sesionId,
      persona: h.persona ?? null,
      titulo: h.titulo,
      detalle: h.detalle,
      seguimiento: h.seguimiento ?? null,
      cita: h.cita ?? null,
    }));

    // Si la base todavía no tiene la columna de persona, se guarda sin ella.
    const { error } = await db.from("hallazgos").insert(filas);
    if (error) {
      await db.from("hallazgos").insert(filas.map(({ persona, ...resto }) => resto));
    }
  }

  if (analisis.compromisos.length) {
    await db.from("compromisos").insert(
      analisis.compromisos.map((c) => ({
        sesion_id: sesionId,
        alumno_id: sesion.alumno_id,
        texto: c.texto,
        responsable: c.responsable ?? null,
        fecha: c.fecha ?? null,
        estado: "abierto",
      }))
    );
  }

  if (analisis.tareas.length) {
    await db.from("tarea_sesion").insert(
      analisis.tareas.map((t) => ({
        sesion_id: sesionId,
        tarea_id: t.tarea_id,
        abordada: t.abordada,
        evidencia: t.evidencia ?? null,
        confianza: t.confianza ?? null,
      }))
    );
  }

  return { ok: true, sesionId, alumnoId: sesion.alumno_id, resumen: analisis.resumen };
}
