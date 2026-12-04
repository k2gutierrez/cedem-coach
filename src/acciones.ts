"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "./lib/supabase";
import { analizarSesion } from "./lib/agente";
import { ErrorIngesta, extraer } from "./lib/extraer";
import { tareasDelMes } from "./lib/datos";
import { cerrarSesion, exigirAdmin, exigirUsuario, iniciarSesion } from "./lib/sesion";
import { limitar } from "./lib/limites";
import { generarEmbeddings } from "./lib/embeddings";
import { olvidarIndiceMaterial } from "./lib/material-indice";
import {
  calcular,
  cerrarConsejo,
  cerrarRondaSiCompleta,
  consejosDeRonda,
  crearRonda,
  guardarResultados,
  respuestasDeConsejo,
} from "./lib/relevancia";
import { sincronizarRonda } from "./lib/monday-relevancia";
import { periodoPorCodigo } from "./lib/periodos";

export type Estado = { error?: string; ok?: string };

/* ------------------------------------------------------------------ */
/* Sesión                                                              */
/* ------------------------------------------------------------------ */

export async function accionEntrar(_prev: Estado, formData: FormData): Promise<Estado> {
  const email = String(formData.get("email") || "").trim();
  const password = String(formData.get("password") || "");
  if (!email || !password) return { error: "Escribe tu correo y tu contraseña." };

  const r = await iniciarSesion(email, password);
  if (!r.ok) return { error: r.error };
  redirect("/");
}

export async function accionSalir(): Promise<void> {
  await cerrarSesion();
  redirect("/login");
}

/* ------------------------------------------------------------------ */
/* Alumnos                                                             */
/* ------------------------------------------------------------------ */

export async function crearAlumno(_prev: Estado, formData: FormData): Promise<Estado> {
  const usuario = await exigirUsuario();
  const nombre = String(formData.get("nombre") || "").trim();
  if (nombre.length < 3) return { error: "Escribe el nombre completo del alumno." };

  const { error } = await db.from("alumnos").insert({
    nombre,
    empresa: String(formData.get("empresa") || "").trim() || null,
    cargo: String(formData.get("cargo") || "").trim() || null,
    ciudad: String(formData.get("ciudad") || "").trim() || null,
    giro: String(formData.get("giro") || "").trim() || null,
    generacion: String(formData.get("generacion") || "").trim() || null,
    reto: String(formData.get("reto") || "").trim() || null,
    coach_id:
      usuario.rol === "admin" ? String(formData.get("coachId") || usuario.id) : usuario.id,
  });

  if (error) {
    console.error("[acciones] guardar:", error);
    return { error: "No se pudo guardar. Intenta de nuevo." };
  }

  revalidatePath("/alumnos");
  revalidatePath("/");
  return { ok: `${nombre} quedó registrado.` };
}

/* ------------------------------------------------------------------ */
/* Sesión de coaching: archivo → texto → análisis → base               */
/* ------------------------------------------------------------------ */

function trocear(texto: string, tamano = 1200, traslape = 150): string[] {
  const limpio = texto.replace(/\s+/g, " ").trim();
  const partes: string[] = [];
  let i = 0;
  while (i < limpio.length) {
    partes.push(limpio.slice(i, i + tamano));
    i += tamano - traslape;
    if (partes.length > 400) break;
  }
  return partes;
}

export async function subirSesion(_prev: Estado, formData: FormData): Promise<Estado> {
  let destino = "";
  try {
    const usuario = await exigirUsuario();
    const alumnoId = String(formData.get("alumnoId") || "");
    const fecha = String(formData.get("fecha") || new Date().toISOString().slice(0, 10));
    const archivo = formData.get("archivo");

    if (!alumnoId) return { error: "Elige el alumno." };
    if (!(archivo instanceof File) || archivo.size === 0) return { error: "Elige el archivo de la sesión." };
    if (archivo.size > 60 * 1024 * 1024) return { error: "El archivo pasa de 60 MB. Recórtalo o expórtalo más ligero." };

    const { data: alumno } = await db
      .from("alumnos")
      .select("id, nombre, empresa, reto, etapa, coach_id")
      .eq("id", alumnoId)
      .maybeSingle();

    if (!alumno) return { error: "Ese alumno no existe." };
    if (usuario.rol !== "admin" && alumno.coach_id !== usuario.id) return { error: "Ese alumno no es tuyo." };

    const buffer = Buffer.from(await archivo.arrayBuffer());
    const leido = await extraer(buffer, archivo.name, archivo.type);
    const tareas = await tareasDelMes();
    const analisis = await analizarSesion({
      transcripcion: leido.texto,
      alumno,
      tareas: tareas.map((t) => ({ id: t.id, titulo: t.titulo })),
    });

    const datos = {
      coach_id: alumno.coach_id,
      alumno_id: alumnoId,
      tipo: "individual",
      fecha,
      titulo: `Sesión con ${alumno.nombre}`,
      estado: "realizada",
      transcripcion: leido.texto,
      resumen_ejecutivo: analisis.resumen,
      nota_coach: analisis.nota,
      entrada_tipo: leido.tipo,
    };

    // Si ya estaba agendada para ese día, se completa en vez de duplicar.
    const { data: previa } = await db
      .from("sesiones")
      .select("id")
      .eq("alumno_id", alumnoId)
      .eq("fecha", fecha)
      .eq("estado", "agendada")
      .limit(1)
      .maybeSingle();

    let sesionId: string;

    if (previa?.id) {
      sesionId = previa.id;
      const { error } = await db.from("sesiones").update(datos).eq("id", sesionId);
      if (error) {
        console.error("[acciones] guardar:", error);
        return { error: "No se pudo guardar la sesión. Intenta de nuevo." };
      }
      await db.from("hallazgos").delete().eq("sesion_id", sesionId);
      await db.from("compromisos").delete().eq("sesion_id", sesionId);
      await db.from("tarea_sesion").delete().eq("sesion_id", sesionId);
    } else {
      const { data: creada, error } = await db.from("sesiones").insert(datos).select("id").single();
      if (error || !creada) return { error: `No se pudo guardar la sesión: ${error?.message}` };
      sesionId = creada.id;
    }

    if (analisis.hallazgos.length) {
      await db.from("hallazgos").insert(
        analisis.hallazgos.map((h) => ({
          sesion_id: sesionId,
          titulo: h.titulo,
          detalle: h.detalle,
          cita: h.cita ?? null,
        }))
      );
    }

    if (analisis.compromisos.length) {
      await db.from("compromisos").insert(
        analisis.compromisos.map((c) => ({
          sesion_id: sesionId,
          alumno_id: alumnoId,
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

    // Guarda el archivo original (el audio no se conserva: solo el texto).
    if (leido.tipo !== "audio") {
      const ruta = `${usuario.id}/${sesionId}/${archivo.name.replace(/[^\w.\-áéíóúñ ]/gi, "_")}`;
      const subida = await db.storage.from("sesiones").upload(ruta, buffer, {
        contentType: archivo.type || "application/octet-stream",
        upsert: true,
      });
      await db.from("archivos").insert({
        sesion_id: sesionId,
        nombre: archivo.name,
        mime: archivo.type || null,
        bytes: archivo.size,
        storage_path: subida.error ? null : ruta,
        estado: "extraido",
        caracteres: leido.caracteres,
      });
    }

    revalidatePath("/");
    revalidatePath("/alumnos");
    revalidatePath(`/alumnos/${alumnoId}`);
    destino = `/alumnos/${alumnoId}?nueva=1`;
  } catch (e) {
    if (e instanceof ErrorIngesta) return { error: e.message };
    return { error: `Algo falló: ${(e as Error).message}` };
  }

  redirect(destino);
}

/* ------------------------------------------------------------------ */
/* Material para el agente (solo admin)                                */
/* ------------------------------------------------------------------ */

export async function subirMaterial(_prev: Estado, formData: FormData): Promise<Estado> {
  try {
    const usuario = await exigirAdmin();
    const titulo = String(formData.get("titulo") || "").trim();
    const archivo = formData.get("archivo");
    const tipo = String(formData.get("tipo") || "documento");

    if (titulo.length < 3) return { error: "Ponle un título al material." };
    if (!(archivo instanceof File) || archivo.size === 0) return { error: "Elige el archivo." };

    const buffer = Buffer.from(await archivo.arrayBuffer());
    const leido = await extraer(buffer, archivo.name, archivo.type);

    const campos = {
      titulo,
      tipo,
      asignatura: String(formData.get("asignatura") || "").trim() || null,
      generacion: String(formData.get("generacion") || "").trim() || null,
      autor: String(formData.get("autor") || "").trim() || null,
      texto: leido.texto,
      caracteres: leido.caracteres,
      creado_por: usuario.id,
    };

    // Si ya hay un material con ese título, se reemplaza en lugar de duplicarlo.
    const { data: previo } = await db
      .from("material")
      .select("id")
      .eq("titulo", titulo)
      .maybeSingle();

    const { data, error } = previo
      ? await db.from("material").update(campos).eq("id", previo.id).select("id").single()
      : await db.from("material").insert(campos).select("id").single();

    if (error) {
      const falta = error.code === "42P01" || error.code === "PGRST205";
      return {
        error: falta
          ? "Falta crear la tabla de material: corre sql/002-material.sql en Supabase."
          : "No se pudo guardar. Intenta de nuevo.",
      };
    }

    const partes = trocear(leido.texto);
    if (partes.length) {
      await db.from("material_fragmentos").delete().eq("material_id", data.id);
      const { data: insertados } = await db
        .from("material_fragmentos")
        .insert(partes.map((texto, orden) => ({ material_id: data.id, orden, texto })))
        .select("id, texto");

      // Vectores para la búsqueda semántica. Si falla, la búsqueda por texto
      // sigue funcionando igual.
      try {
        const filas = insertados ?? [];
        const vectores = await generarEmbeddings(filas.map((f) => f.texto));
        if (vectores.length === filas.length) {
          await Promise.all(
            filas.map((f, i) =>
              db.from("material_fragmentos").update({ embedding: vectores[i] }).eq("id", f.id)
            )
          );
        }
      } catch (e) {
        console.error("[material] no se pudieron generar los vectores:", e);
      }
    }

    olvidarIndiceMaterial();
    revalidatePath("/admin");
    return {
      ok: previo
        ? `"${titulo}" se actualizó (${partes.length} fragmentos). El anterior quedó reemplazado.`
        : `"${titulo}" quedó cargado (${partes.length} fragmentos).`,
    };
  } catch (e) {
    if (e instanceof ErrorIngesta) return { error: e.message };
    return { error: `Algo falló: ${(e as Error).message}` };
  }
}

export async function crearTarea(_prev: Estado, formData: FormData): Promise<Estado> {
  try {
    await exigirAdmin();
    const titulo = String(formData.get("titulo") || "").trim();
    if (titulo.length < 3) return { error: "Escribe el nombre de la tarea." };

    const mesCrudo = String(formData.get("fecha") || formData.get("mes") || "");
    const mes = mesCrudo ? (mesCrudo.length === 7 ? `${mesCrudo}-01` : mesCrudo) : null;

    const { error } = await db.from("tareas").insert({
      titulo,
      asignatura: String(formData.get("asignatura") || "").trim() || null,
      mes,
    });

    if (error) {
      console.error("[acciones] guardar:", error);
      return { error: "No se pudo guardar. Intenta de nuevo." };
    }
    revalidatePath("/admin");
    return { ok: "Tarea agregada al catálogo." };
  } catch {
    return { error: "Solo el administrador puede crear tareas." };
  }
}

/* ------------------------------------------------------------------ */
/* Agendar una sesión futura                                           */
/* ------------------------------------------------------------------ */

export async function agendarSesion(_prev: Estado, formData: FormData): Promise<Estado> {
  try {
    const usuario = await exigirUsuario();
    const alumnoId = String(formData.get("alumnoId") || "");
    const fecha = String(formData.get("fecha") || "");
    const hora = String(formData.get("hora") || "09:00");
    const duracion = Number(formData.get("duracion") || 60);
    const tipo = String(formData.get("tipo") || "individual");

    if (!alumnoId || !fecha) return { error: "Elige el alumno y la fecha." };

    const { data: alumno } = await db
      .from("alumnos")
      .select("id, nombre, coach_id")
      .eq("id", alumnoId)
      .maybeSingle();

    if (!alumno) return { error: "Ese alumno no existe." };
    if (usuario.rol !== "admin" && alumno.coach_id !== usuario.id) return { error: "Ese alumno no es tuyo." };

    const { data: creada, error } = await db
      .from("sesiones")
      .insert({
        coach_id: alumno.coach_id,
        alumno_id: alumnoId,
        tipo,
        fecha,
        hora,
        duracion_min: duracion,
        estado: "agendada",
        titulo: tipo === "consejo" ? "Consejo CEDEM" : `Sesión con ${alumno.nombre}`,
        zoom_url: usuario.zoom_url,
      })
      .select("id")
      .single();

    if (error || !creada) return { error: `No se pudo agendar: ${error?.message}` };

    revalidatePath("/");
    revalidatePath(`/alumnos/${alumnoId}`);
    return { ok: "Sesión agendada. Agrega el archivo cuando termines y quedará como realizada." };
  } catch {
    return { error: "No se pudo agendar la sesión." };
  }
}

/* ------------------------------------------------------------------ */
/* Mi cuenta: nombre, liga de Zoom y contraseña                        */
/* ------------------------------------------------------------------ */

export async function actualizarCuenta(_prev: Estado, formData: FormData): Promise<Estado> {
  try {
    const usuario = await exigirUsuario();
    const nombre = String(formData.get("nombre") || "").trim();
    const zoom = String(formData.get("zoom") || "").trim();
    const clave = String(formData.get("password") || "");

    if (nombre.length < 3) return { error: "Escribe tu nombre completo." };
    if (zoom && !/^https?:\/\//i.test(zoom)) {
      return { error: "La liga de Zoom debe empezar con https://" };
    }
    if (clave && clave.length < 8) {
      return { error: "La contraseña nueva necesita 8 caracteres o más." };
    }

    const { error } = await db
      .from("coaches")
      .update({ nombre, zoom_url: zoom || null })
      .eq("id", usuario.id);

    if (error) {
      console.error("[acciones] guardar:", error);
      return { error: "No se pudo guardar. Intenta de nuevo." };
    }

    if (clave) {
      const { error: errorClave } = await db.auth.admin.updateUserById(usuario.id, { password: clave });
      if (errorClave) return { error: `No se pudo cambiar la contraseña: ${errorClave.message}` };
    }

    revalidatePath("/cuenta");
    return { ok: clave ? "Datos y contraseña actualizados." : "Datos actualizados." };
  } catch {
    return { error: "No se pudo guardar. Intenta de nuevo." };
  }
}

/* ------------------------------------------------------------------ */
/* Alumno: editar y dar de baja                                        */
/* ------------------------------------------------------------------ */

export async function editarAlumno(_prev: Estado, formData: FormData): Promise<Estado> {
  try {
    const usuario = await exigirUsuario();
    const id = String(formData.get("id") || "");
    const nombre = String(formData.get("nombre") || "").trim();
    if (!id) return { error: "Falta el alumno." };
    if (nombre.length < 3) return { error: "Escribe el nombre completo." };

    const { data: alumno } = await db.from("alumnos").select("coach_id").eq("id", id).maybeSingle();
    if (!alumno) return { error: "Ese alumno no existe." };
    if (usuario.rol !== "admin" && alumno.coach_id !== usuario.id) return { error: "Ese alumno no es tuyo." };

    const { error } = await db
      .from("alumnos")
      .update({
        nombre,
        empresa: String(formData.get("empresa") || "").trim() || null,
        cargo: String(formData.get("cargo") || "").trim() || null,
        ciudad: String(formData.get("ciudad") || "").trim() || null,
        giro: String(formData.get("giro") || "").trim() || null,
        reto: String(formData.get("reto") || "").trim() || null,
      })
      .eq("id", id);

    if (error) {
      console.error("[acciones] guardar:", error);
      return { error: "No se pudo guardar. Intenta de nuevo." };
    }
    revalidatePath(`/alumnos/${id}`);
    revalidatePath("/alumnos");
    return { ok: "Datos del alumno actualizados." };
  } catch {
    return { error: "No se pudo guardar." };
  }
}

/** Baja lógica: el alumno deja de aparecer a los coaches, pero nada se borra. */
export async function bajaAlumno(_prev: Estado, formData: FormData): Promise<Estado> {
  try {
    const usuario = await exigirAdmin();
    const id = String(formData.get("id") || "");
    const volver = String(formData.get("volver") || "1") === "1";

    if (!id) return { error: "Falta el alumno." };

    const { error } = await db.from("alumnos").update({ activo: volver }).eq("id", id);
    if (error) {
      console.error("[acciones] guardar:", error);
      return { error: "No se pudo actualizar. Intenta de nuevo." };
    }

    revalidatePath("/alumnos");
    revalidatePath(`/alumnos/${id}`);
    return { ok: volver ? "Alumno reactivado." : "Alumno dado de baja. Su historial se conserva." };
  } catch {
    return { error: "Solo la administración puede dar de baja a un alumno." };
  }
}

/* ------------------------------------------------------------------ */
/* Sesiones: reprogramar, cancelar y eliminar                          */
/* ------------------------------------------------------------------ */

export async function actualizarSesion(_prev: Estado, formData: FormData): Promise<Estado> {
  try {
    const usuario = await exigirUsuario();
    const id = String(formData.get("id") || "");
    const fecha = String(formData.get("fecha") || "");
    const hora = String(formData.get("hora") || "09:00");
    const duracion = Number(formData.get("duracion") || 60);
    const alumnoId = String(formData.get("alumnoId") || "");

    if (!id || !fecha) return { error: "Falta la fecha." };

    const { data: sesion } = await db.from("sesiones").select("coach_id").eq("id", id).maybeSingle();
    if (!sesion) return { error: "Esa sesión no existe." };
    if (usuario.rol !== "admin" && sesion.coach_id !== usuario.id) return { error: "Esa sesión no es tuya." };

    const { error } = await db
      .from("sesiones")
      .update({ fecha, hora, duracion_min: duracion })
      .eq("id", id);

    if (error) {
      console.error("[acciones] guardar:", error);
      return { error: "No se pudo actualizar. Intenta de nuevo." };
    }

    revalidatePath("/");
    if (alumnoId) revalidatePath(`/alumnos/${alumnoId}`);
    return { ok: "Sesión reprogramada." };
  } catch {
    return { error: "No se pudo actualizar la sesión." };
  }
}

export async function eliminarSesion(_prev: Estado, formData: FormData): Promise<Estado> {
  try {
    const usuario = await exigirUsuario();
    const id = String(formData.get("id") || "");
    const alumnoId = String(formData.get("alumnoId") || "");

    const { data: sesion } = await db.from("sesiones").select("coach_id").eq("id", id).maybeSingle();
    if (!sesion) return { error: "Esa sesión no existe." };
    if (usuario.rol !== "admin" && sesion.coach_id !== usuario.id) return { error: "Esa sesión no es tuya." };

    const { error } = await db.from("sesiones").delete().eq("id", id);
    if (error) {
      console.error("[acciones] guardar:", error);
      return { error: "No se pudo eliminar. Intenta de nuevo." };
    }

    revalidatePath("/");
    if (alumnoId) revalidatePath(`/alumnos/${alumnoId}`);
    return { ok: "Sesión eliminada." };
  } catch {
    return { error: "No se pudo eliminar la sesión." };
  }
}

/* ------------------------------------------------------------------ */
/* Agendar un Consejo (todos los alumnos)                              */
/* ------------------------------------------------------------------ */

export async function agendarConsejo(_prev: Estado, formData: FormData): Promise<Estado> {
  try {
    const usuario = await exigirUsuario();
    const fecha = String(formData.get("fecha") || "");
    const hora = String(formData.get("hora") || "09:00");
    const duracion = Number(formData.get("duracion") || 120);

    if (!fecha) return { error: "Elige la fecha." };

    const { error } = await db.from("sesiones").insert({
      coach_id: usuario.id,
      alumno_id: null,
      tipo: "consejo",
      fecha,
      hora,
      duracion_min: duracion,
      estado: "agendada",
      titulo: "Consejo",
      zoom_url: usuario.zoom_url,
    });

    if (error) {
      console.error("[acciones] guardar:", error);
      return { error: "No se pudo agendar. Intenta de nuevo." };
    }

    revalidatePath("/");
    return { ok: "Consejo agendado." };
  } catch {
    return { error: "No se pudo agendar el Consejo." };
  }
}

// ---------------------------------------------------------------------------
// Plantillas del agente (solo admin)
// ---------------------------------------------------------------------------

export type EstadoPlantilla = { error?: string; ok?: string };

export async function crearPlantilla(
  _estado: EstadoPlantilla,
  formData: FormData
): Promise<EstadoPlantilla> {
  try {
    const usuario = await exigirAdmin();
    const nombre = String(formData.get("nombre") || "").trim();
    const instrucciones = String(formData.get("instrucciones") || "").trim();
    if (!nombre) return { error: "Ponle nombre a la plantilla." };
    if (instrucciones.length < 40) {
      return { error: "Escribe las instrucciones: qué debe contener el documento." };
    }

    const { error } = await db.from("plantillas").insert({
      nombre,
      descripcion: String(formData.get("descripcion") || "").trim() || null,
      instrucciones,
      creado_por: usuario.id,
    });

    if (error) {
      console.error("[acciones] guardar:", error);
      return { error: "No se pudo guardar. Intenta de nuevo." };
    }

    revalidatePath("/admin/plantillas");
    return { ok: "Plantilla guardada." };
  } catch {
    return { error: "No se pudo guardar la plantilla." };
  }
}

export async function eliminarPlantilla(formData: FormData): Promise<void> {
  const usuario = await exigirAdmin().catch(() => null);
  if (!usuario) return;
  const id = String(formData.get("id") || "");
  if (!id) return;
  await db.from("plantillas").delete().eq("id", id);
  revalidatePath("/admin/plantillas");
}

export async function alternarPlantilla(formData: FormData): Promise<void> {
  const usuario = await exigirAdmin().catch(() => null);
  if (!usuario) return;
  const id = String(formData.get("id") || "");
  const activo = String(formData.get("activo") || "") === "true";
  if (!id) return;
  await db.from("plantillas").update({ activo: !activo }).eq("id", id);
  revalidatePath("/admin/plantillas");
}

/** Cambia la firma de la liga de calendario: la anterior deja de funcionar. */
export async function regenerarCalendario(): Promise<void> {
  const usuario = await exigirUsuario();
  const { data } = await db
    .from("coaches")
    .select("calendario_version")
    .eq("id", usuario.id)
    .maybeSingle();

  await db
    .from("coaches")
    .update({ calendario_version: (data?.calendario_version ?? 0) + 1 })
    .eq("id", usuario.id);

  revalidatePath("/cuenta");
}

/** Quita un material y sus fragmentos (solo admin). */
export async function eliminarMaterial(formData: FormData): Promise<void> {
  const usuario = await exigirAdmin().catch(() => null);
  if (!usuario) return;
  const id = String(formData.get("id") || "");
  if (!id) return;
  await db.from("material").delete().eq("id", id);
  olvidarIndiceMaterial();
  revalidatePath("/admin");
}

/* ------------------------------------------------------------------ */
/* Evaluación de Relevancia                                           */
/* ------------------------------------------------------------------ */

export type EstadoRelevancia = { error?: string; ok?: string };

/** Convierte "2026-11-30T23:59" (hora de la Ciudad de México) a instante real. */
function fechaCDMX(valor: string): Date | null {
  if (!valor) return null;
  const conZona = /Z|[+-]\d{2}:\d{2}$/.test(valor) ? valor : `${valor}:00-06:00`;
  const d = new Date(conZona);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function crearRondaRelevancia(
  _prev: EstadoRelevancia,
  formData: FormData
): Promise<EstadoRelevancia> {
  try {
    const usuario = await exigirAdmin();
    const periodo = String(formData.get("periodo") || "").trim();
    const prueba = String(formData.get("prueba") || "") === "1";

    // La ronda de prueba no consume periodo: se puede repetir siempre.
    let nombre: string;
    let codigo: string;

    if (prueba) {
      nombre = "Consejo prueba";
      codigo = `prueba-${Date.now()}`;
    } else {
      const elegido = periodoPorCodigo(periodo);
      if (!elegido) return { error: "Elige un periodo de la lista." };
      nombre = elegido.nombre;
      codigo = elegido.periodo;
    }

    // Los periodos reales no se repiten; el de prueba sí.
    if (!prueba) {
      const { data: usada } = await db
        .from("rondas")
        .select("id")
        .eq("periodo", periodo)
        .eq("prueba", false)
        .maybeSingle();

      if (usada) return { error: "Ese periodo ya tiene una ronda creada." };
    }

    const r = await crearRonda({ nombre, periodo: codigo, creadoPor: usuario.id, soloPrueba: prueba, prueba });
    if (!r.ok) return { error: r.error };

    revalidatePath("/admin/relevancia");
    return { ok: "Ronda creada." };
  } catch {
    return { error: "Solo la coordinación puede crear rondas." };
  }
}

/** Cierra un Consejo: calcula y congela sus calificaciones. */
export async function cerrarConsejoRelevancia(formData: FormData): Promise<void> {
  const usuario = await exigirAdmin().catch(() => null);
  if (!usuario) return;

  const rondaId = String(formData.get("rondaId") || "");
  const consejoId = String(formData.get("consejoId") || "");
  if (!rondaId || !consejoId) return;

  const consejos = await consejosDeRonda(rondaId);
  const consejo = consejos.find((c) => c.id === consejoId);
  if (!consejo || consejo.cerrada_en) return;

  const respuestas = await respuestasDeConsejo(consejoId);
  const coach = respuestas.find((r) => r.rol === "coach");
  if (!coach || Object.keys(coach.votos ?? {}).length === 0) return; // falta que califique

  await guardarResultados(rondaId, consejoId, calcular(consejo, respuestas));
  await cerrarConsejo(consejoId, usuario.id);
  await cerrarRondaSiCompleta(rondaId, usuario.id);

  revalidatePath("/admin/relevancia");
}

/* ------------------------------------------------------------------ */
/* Agendar varias sesiones de una vez                                  */
/* ------------------------------------------------------------------ */

export type EstadoAgenda = { error?: string; ok?: string };

export async function agendarVarias(
  _prev: EstadoAgenda,
  formData: FormData
): Promise<EstadoAgenda> {
  try {
    const usuario = await exigirUsuario();
    const tipo = String(formData.get("tipo") || "consejo") === "individual" ? "individual" : "consejo";
    const alumnoId = String(formData.get("alumnoId") || "");

    let filas: { fecha?: string; hora?: string; duracion?: number }[] = [];
    try {
      filas = JSON.parse(String(formData.get("filas") || "[]"));
    } catch {
      return { error: "No se pudieron leer las fechas." };
    }

    const limpias = filas
      .map((f) => ({
        fecha: String(f.fecha || "").slice(0, 10),
        hora: String(f.hora || "09:00").slice(0, 5),
        duracion: Number(f.duracion || (tipo === "consejo" ? 120 : 60)),
      }))
      .filter((f) => /^\d{4}-\d{2}-\d{2}$/.test(f.fecha));

    if (!limpias.length) return { error: "Agrega al menos una fecha." };
    if (limpias.length > 60) return { error: "Máximo 60 fechas por vez." };

    let coachId = usuario.id;
    let nombreAlumno = "";

    if (tipo === "individual") {
      if (!alumnoId) return { error: "Falta el alumno." };
      const { data: alumno } = await db
        .from("alumnos")
        .select("id, nombre, coach_id")
        .eq("id", alumnoId)
        .maybeSingle();
      if (!alumno) return { error: "Ese alumno no existe." };
      if (usuario.rol !== "admin" && alumno.coach_id !== usuario.id) return { error: "Ese alumno no es tuyo." };
      coachId = alumno.coach_id;
      nombreAlumno = alumno.nombre;
    }

    const registros = limpias.map((f) => ({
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
    if (error) {
      console.error("[acciones] agendar varias:", error);
      return { error: "No se pudieron agendar. Intenta de nuevo." };
    }

    revalidatePath("/");
    revalidatePath("/consejos");
    if (tipo === "individual") revalidatePath(`/alumnos/${alumnoId}`);

    return {
      ok: `${registros.length} ${registros.length === 1 ? "sesión agendada" : "sesiones agendadas"}.`,
    };
  } catch {
    return { error: "No se pudieron agendar las sesiones." };
  }
}
