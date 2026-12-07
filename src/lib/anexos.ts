import { db, BUCKET } from "./supabase";
import { generarEmbeddings } from "./embeddings";
import { extraer } from "./extraer";

export type Anexo = {
  id: string;
  alumno_id: string | null;
  sesion_id: string | null;
  nombre: string;
  origen: "archivo" | "nota";
  archivo_url: string | null;
  caracteres: number;
  creado_en: string;
};

/** Trocea el texto en fragmentos con traslape, como el material de la firma. */
export function trocearAnexo(texto: string, tamano = 1200, traslape = 150): string[] {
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

/** Guarda los fragmentos del anexo y sus vectores, para que la IA los encuentre. */
async function vectorizar(anexoId: string, texto: string) {
  const partes = trocearAnexo(texto);
  if (!partes.length) return 0;

  const { data: filas } = await db
    .from("anexo_fragmentos")
    .insert(partes.map((t, orden) => ({ anexo_id: anexoId, orden, texto: t })))
    .select("id, texto");

  try {
    const lista = filas ?? [];
    const vectores = await generarEmbeddings(lista.map((f) => f.texto));
    if (vectores.length === lista.length) {
      await Promise.all(
        lista.map((f, i) => db.from("anexo_fragmentos").update({ embedding: vectores[i] }).eq("id", f.id))
      );
    }
  } catch (e) {
    console.error("[anexos] sin vectores:", e);
  }

  return partes.length;
}

export async function listarAnexos({
  coachId,
  alumnoId,
  sesionId,
}: {
  coachId: string;
  alumnoId?: string | null;
  sesionId?: string | null;
}): Promise<Anexo[]> {
  let consulta = db
    .from("anexos")
    .select("id, alumno_id, sesion_id, nombre, origen, archivo_url, caracteres, creado_en")
    .eq("coach_id", coachId)
    .order("creado_en", { ascending: false })
    .limit(60);

  if (sesionId) consulta = consulta.eq("sesion_id", sesionId);
  else if (alumnoId) consulta = consulta.eq("alumno_id", alumnoId).is("sesion_id", null);
  else consulta = consulta.is("alumno_id", null).is("sesion_id", null);

  const { data } = await consulta;
  return (data ?? []) as Anexo[];
}

/** Sube un archivo (o guarda una nota) en el espacio de un alumno o del Consejo. */
/** Convierte un archivo a texto con el mismo extractor de las sesiones. */
export async function textoDeArchivo(buffer: Buffer, nombre: string, mime: string) {
  const leido = await extraer(buffer, nombre, mime);
  return leido.texto;
}

export async function crearAnexo({
  coachId,
  creadoPor,
  alumnoId,
  sesionId,
  nombre,
  texto,
  archivo,
}: {
  coachId: string;
  creadoPor: string;
  alumnoId?: string | null;
  sesionId?: string | null;
  nombre: string;
  texto: string;
  archivo?: { nombre: string; mime: string; buffer: Buffer } | null;
}): Promise<{ ok: true; id: string; fragmentos: number } | { ok: false; error: string }> {
  let url: string | null = null;

  if (archivo) {
    const ruta = `anexos/${coachId}/${Date.now()}-${archivo.nombre.replace(/[^\w.\-]+/g, "_")}`;
    const subida = await db.storage.from(BUCKET).upload(ruta, archivo.buffer, {
      contentType: archivo.mime || "application/octet-stream",
      upsert: false,
    });
    if (!subida.error) url = ruta;
  }

  const { data, error } = await db
    .from("anexos")
    .insert({
      coach_id: coachId,
      alumno_id: alumnoId ?? null,
      sesion_id: sesionId ?? null,
      nombre: nombre.slice(0, 120),
      origen: archivo ? "archivo" : "nota",
      archivo_url: url,
      texto,
      caracteres: texto.length,
      creado_por: creadoPor,
    })
    .select("id")
    .single();

  if (error || !data) return { ok: false, error: error?.message ?? "No se pudo guardar." };

  const fragmentos = await vectorizar(data.id, texto);
  return { ok: true, id: data.id, fragmentos };
}

export async function borrarAnexo(id: string, coachId: string) {
  const { data } = await db.from("anexos").select("id, archivo_url").eq("id", id).eq("coach_id", coachId).maybeSingle();
  if (!data) return false;
  if (data.archivo_url) await db.storage.from(BUCKET).remove([data.archivo_url]);
  await db.from("anexos").delete().eq("id", id);
  return true;
}

/** Busca en los documentos y notas del coach: primero por significado, luego por texto. */
export async function buscarAnexos(
  consulta: string,
  coachId: string | null,
  alumnoId?: string | null,
  limite = 6
): Promise<{ nombre: string; fragmento: string }[]> {
  try {
    const vectores = await generarEmbeddings([consulta]);
    if (vectores.length) {
      const { data } = await db.rpc("buscar_anexos", {
        consulta_vector: vectores[0],
        p_coach: coachId,
        p_alumno: alumnoId ?? null,
        limite,
      });
      const filas = (data ?? []) as { nombre: string; fragmento: string; distancia: number }[];
      const buenos = filas.filter((f) => f.distancia < 0.78);
      if (buenos.length) return buenos.map((f) => ({ nombre: f.nombre, fragmento: f.fragmento }));
    }
  } catch {
    /* sigue con la búsqueda por texto */
  }

  const palabras = consulta
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9ñ]+/)
    .filter((p) => p.length > 3)
    .slice(0, 8);

  if (!palabras.length) return [];

  const { data } = await db.rpc("buscar_anexos_texto", {
    consulta: palabras.join(" or "),
    p_coach: coachId,
    p_alumno: alumnoId ?? null,
    limite,
  });

  return ((data ?? []) as { nombre: string; fragmento: string }[]).map((f) => ({
    nombre: f.nombre,
    fragmento: f.fragmento,
  }));
}
