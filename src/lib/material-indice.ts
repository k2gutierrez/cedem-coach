import { db } from "./supabase";

type Fila = { titulo: string; tipo: string };

/**
 * Índice de material cacheado cinco minutos. Cambia poco y se consultaba en
 * cada mensaje del chat; así se ahorra una consulta por turno.
 */
let cache: { cuando: number; datos: Fila[] } | null = null;

export function olvidarIndiceMaterial() {
  cache = null;
}

export async function indiceMaterial(): Promise<Fila[]> {
  if (cache && Date.now() - cache.cuando < 5 * 60_000) return cache.datos;

  const { data } = await db
    .from("material")
    .select("titulo, tipo")
    .order("creado_en", { ascending: false })
    .limit(30);

  cache = { cuando: Date.now(), datos: (data ?? []) as Fila[] };
  return cache.datos;
}
