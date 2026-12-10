import { db, BUCKET } from "./supabase";
import { extraer } from "./extraer";
import { generarEmbeddings } from "./embeddings";
import { trocearAnexo } from "./anexos";
import type { Usuario } from "./sesion";

export type Junta = {
  id: string;
  coach_id: string;
  fecha: string;
  titulo: string;
  alumnos: { id: string; nombre: string }[];
  formato: string | null;
  nombre_archivo: string | null;
  archivo_url: string | null;
  caracteres: number;
  creado_en: string;
  monday_estado: "pendiente" | "enviado" | "error";
  monday_error: string | null;
};

const CAMPOS =
  "id, coach_id, fecha, titulo, alumnos, formato, nombre_archivo, archivo_url, caracteres, creado_en, monday_estado, monday_error";

/** Lista las juntas que ese usuario puede ver: admin todas, coach las suyas. */
export async function listarJuntas(usuario: Usuario, limite = 200): Promise<Junta[]> {
  let consulta = db
    .from("juntas_tecnicas")
    .select(CAMPOS)
    .order("fecha", { ascending: false })
    .limit(limite);

  if (usuario.rol !== "admin") consulta = consulta.eq("coach_id", usuario.id);

  const { data } = await consulta;
  return (data ?? []) as Junta[];
}

export function juntaVisible(usuario: Usuario, junta: Junta) {
  return usuario.rol === "admin" || junta.coach_id === usuario.id;
}

/** Sube o reemplaza una junta técnica. */
export async function guardarJunta({
  usuario,
  fecha,
  titulo,
  alumnos,
  archivo,
}: {
  usuario: Usuario;
  fecha: string;
  titulo?: string;
  alumnos: string[];
  archivo: File;
}): Promise<{ ok: true; id: string; reemplazada: boolean; caracteres: number } | { ok: false; error: string }> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { ok: false, error: "La fecha no es válida." };
  if (!archivo || archivo.size === 0) return { ok: false, error: "Elige el documento de la junta." };
  if (archivo.size > 50 * 1024 * 1024) return { ok: false, error: "El archivo pasa de 50 MB." };

  // Alumnos etiquetados: solo los que existen y, si es coach, los suyos.
  let etiquetados: { id: string; nombre: string }[] = [];
  if (alumnos.length) {
    const { data } = await db.from("alumnos").select("id, nombre, coach_id, activo").in("id", alumnos);
    const validos = (data ?? []).filter(
      (a) => a.activo !== false && (usuario.rol === "admin" || a.coach_id === usuario.id)
    );
    etiquetados = validos.map((a) => ({ id: a.id, nombre: a.nombre }));
  }

  // El texto se extrae antes de tocar la base: si el archivo no se lee, no se guarda nada.
  let texto = "";
  try {
    const leido = await extraer(Buffer.from(await archivo.arrayBuffer()), archivo.name, archivo.type);
    texto = leido.texto;
  } catch (e) {
    return { ok: false, error: (e as Error).message || "No se pudo leer el documento." };
  }

  const nombreArchivo = archivo.name;
  const tituloFinal =
    (titulo ?? "").trim() ||
    ["Junta técnica", etiquetados[0]?.nombre ?? usuario.nombre, fecha].filter(Boolean).join(" · ");

  // ¿Ya existe la misma? Se reemplaza.
  const { data: previa } = await db
    .from("juntas_tecnicas")
    .select("id, archivo_url")
    .eq("coach_id", usuario.id)
    .eq("fecha", fecha)
    .eq("titulo", tituloFinal)
    .maybeSingle();

  const ruta = `juntas/${usuario.id}/${Date.now()}-${nombreArchivo.replace(/[^\w.\-]+/g, "_")}`;
  const subida = await db.storage.from(BUCKET).upload(ruta, Buffer.from(await archivo.arrayBuffer()), {
    contentType: archivo.type || "application/octet-stream",
    upsert: false,
  });
  if (subida.error) return { ok: false, error: `No se pudo guardar el archivo: ${subida.error.message}` };

  const fila = {
    coach_id: usuario.id,
    fecha,
    titulo: tituloFinal,
    alumnos: etiquetados,
    formato: (archivo.name.split(".").pop() ?? "").toLowerCase(),
    nombre_archivo: nombreArchivo,
    archivo_url: ruta,
    texto,
    caracteres: texto.length,
    creado_por: usuario.id,
    actualizado_en: new Date().toISOString(),
    monday_estado: "pendiente" as const,
    monday_error: null,
    monday_item: null,
    monday_asset: null,
  };

  let id: string;
  if (previa) {
    const { error } = await db.from("juntas_tecnicas").update(fila).eq("id", previa.id);
    if (error) return { ok: false, error: error.message };
    id = previa.id;
    await db.from("junta_fragmentos").delete().eq("junta_id", id);
    if (previa.archivo_url && previa.archivo_url !== ruta) {
      await db.storage.from(BUCKET).remove([previa.archivo_url]);
    }
  } else {
    const { data, error } = await db.from("juntas_tecnicas").insert(fila).select("id").single();
    if (error || !data) return { ok: false, error: error?.message ?? "No se pudo guardar la junta." };
    id = data.id;
  }

  // Fragmentos y vectores, para que el agente la consulte.
  const partes = trocearAnexo(texto);
  if (partes.length) {
    const { data: filas } = await db
      .from("junta_fragmentos")
      .insert(partes.map((t, orden) => ({ junta_id: id, orden, texto: t })))
      .select("id, texto");

    try {
      const lista = filas ?? [];
      const vectores = await generarEmbeddings(lista.map((f) => f.texto));
      if (vectores.length === lista.length) {
        await Promise.all(
          lista.map((f, i) => db.from("junta_fragmentos").update({ embedding: vectores[i] }).eq("id", f.id))
        );
      }
    } catch (e) {
      console.error("[juntas] sin vectores:", e);
    }
  }

  return { ok: true, id, reemplazada: Boolean(previa), caracteres: texto.length };
}

export async function borrarJunta(id: string, usuario: Usuario) {
  const { data } = await db.from("juntas_tecnicas").select("id, coach_id, archivo_url").eq("id", id).maybeSingle();
  if (!data) return false;
  if (usuario.rol !== "admin" && data.coach_id !== usuario.id) return false;

  await db.from("juntas_tecnicas").delete().eq("id", id);
  if (data.archivo_url) await db.storage.from(BUCKET).remove([data.archivo_url]);
  return true;
}

/** Busca en las juntas técnicas: del coach, o de todas si es coordinación. */
export async function buscarJuntas(
  consulta: string,
  coachId: string | null,
  limite = 4
): Promise<{ titulo: string; fecha: string; fragmento: string }[]> {
  try {
    const vectores = await generarEmbeddings([consulta]);
    if (vectores.length) {
      const { data } = await db.rpc("buscar_juntas", {
        consulta_vector: vectores[0],
        p_coach: coachId,
        limite,
      });
      const filas = (data ?? []) as { titulo: string; fecha: string; fragmento: string; distancia: number }[];
      const buenas = filas.filter((f) => f.distancia < 0.78);
      if (buenas.length) return buenas.map((f) => ({ titulo: f.titulo, fecha: f.fecha, fragmento: f.fragmento }));
    }
  } catch {
    /* sigue con texto */
  }

  const palabras = consulta
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9ñ]+/)
    .filter((p) => p.length > 3)
    .slice(0, 8);

  if (!palabras.length) return [];

  const { data } = await db.rpc("buscar_juntas_texto", {
    consulta: palabras.join(" or "),
    p_coach: coachId,
    limite,
  });

  return ((data ?? []) as { titulo: string; fecha: string; fragmento: string }[]).map((f) => ({
    titulo: f.titulo,
    fecha: f.fecha,
    fragmento: f.fragmento,
  }));
}
