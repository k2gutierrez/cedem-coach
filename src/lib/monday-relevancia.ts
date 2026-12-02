import { db } from "./supabase";

const URL_API = "https://api.monday.com/v2";
const TABLERO = process.env.MONDAY_TABLERO_RELEVANCIA || "";
const TOKEN = process.env.MONDAY_API_TOKEN || "";

/** Columnas del tablero "Relevancia" (ids reales). */
const COL = {
  periodo: "text_mm9hsm8v",
  consejo: "text_mm9hk0w5",
  coach: "text_mm9h3hbm",
  companeros: "numeric_mm9hefm8",
  notaCoach: "numeric_mm9hh6bj",
  final: "numeric_mm9h722w",
  clave: "text_mm9hc4hp",
};

type Fila = {
  periodo: string;
  consejo: string;
  coach: string;
  nombre: string;
  companeros: number | null;
  notaCoach: number | null;
  final: number | null;
  clave: string;
};

async function graphql(query: string, variables: Record<string, unknown> = {}) {
  const r = await fetch(URL_API, {
    method: "POST",
    headers: {
      Authorization: TOKEN,
      "Content-Type": "application/json",
      "API-Version": "2024-10",
    },
    body: JSON.stringify({ query, variables }),
  });

  const texto = await r.text();
  let j: { data?: Record<string, unknown>; errors?: { message: string }[] };
  try {
    j = JSON.parse(texto);
  } catch {
    throw new Error(`monday devolvió una respuesta inesperada (${r.status}).`);
  }

  if (j.errors?.length) throw new Error(j.errors[0].message);
  return j.data ?? {};
}

/** Lee las claves ya existentes en el tablero, para no duplicar. */
async function clavesExistentes(): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  let cursor: string | null = null;

  for (let vuelta = 0; vuelta < 10; vuelta += 1) {
    const data = await graphql(
      cursor
        ? `query ($cursor: String) { boards(ids: [${TABLERO}]) { items_page(limit: 100, cursor: $cursor) { cursor items { id name column_values(ids: ["${COL.clave}"]) { id text } } } } }`
        : `query { boards(ids: [${TABLERO}]) { items_page(limit: 100) { cursor items { id name column_values(ids: ["${COL.clave}"]) { id text } } } } }`,
      cursor ? { cursor } : {}
    );

    const tableros = data.boards as
      | { items_page: { cursor: string | null; items: { id: string; name: string; column_values: { id: string; text: string }[] }[] } }[]
      | undefined;

    const pagina = tableros?.[0]?.items_page;
    for (const item of pagina?.items ?? []) {
      const clave = item.column_values.find((v) => v.id === COL.clave)?.text;
      if (clave) mapa.set(clave, item.id);
    }

    cursor = pagina?.cursor ?? null;
    if (!cursor) break;
  }

  return mapa;
}

/** Envía en lotes: monday corta si se le mandan muchas peticiones seguidas. */
async function enLotes<T>(filas: T[], tamano: number, trabajo: (lote: T[]) => Promise<void>) {
  for (let i = 0; i < filas.length; i += tamano) {
    await trabajo(filas.slice(i, i + tamano));
    if (i + tamano < filas.length) await new Promise((r) => setTimeout(r, 400));
  }
}

export async function sincronizarRonda(
  rondaId: string
): Promise<{ ok: true; creados: number; actualizados: number } | { ok: false; error: string }> {
  if (!TOKEN || !TABLERO) return { ok: false, error: "Falta el token o el tablero de monday." };

  const { data: ronda } = await db.from("rondas").select("id, periodo").eq("id", rondaId).maybeSingle();
  if (!ronda) return { ok: false, error: "Esa ronda no existe." };

  const { data: consejos } = await db
    .from("ronda_consejos")
    .select("id, nombre, coach_nombre")
    .eq("ronda_id", rondaId);

  let existentes: Map<string, string>;
  try {
    existentes = await clavesExistentes();
  } catch (e) {
    return { ok: false, error: `monday: ${(e as Error).message}` };
  }

  const filas: Fila[] = [];
  for (const consejo of consejos ?? []) {
    const { data: resultados } = await db
      .from("relevancia_resultados")
      .select("nombre, alumno_email, promedio_companeros, nota_coach, final")
      .eq("consejo_id", consejo.id);

    for (const fila of resultados ?? []) {
      filas.push({
        periodo: ronda.periodo,
        consejo: consejo.nombre,
        coach: consejo.coach_nombre ?? "",
        nombre: fila.nombre,
        companeros: fila.promedio_companeros,
        notaCoach: fila.nota_coach,
        final: fila.final,
        clave: `${ronda.periodo}|${consejo.nombre}|${fila.alumno_email}`,
      });
    }
  }

  let creados = 0;
  let actualizados = 0;

  try {
    // Primero los que ya existen: se actualizan
    const porActualizar = filas.filter((f) => existentes.has(f.clave));
    const porCrear = filas.filter((f) => !existentes.has(f.clave));

    await enLotes(porActualizar, 8, async (lote) => {
      const partes = lote.map((f, i) => {
        const id = existentes.get(f.clave);
        const valores = JSON.stringify({
          [COL.periodo]: f.periodo,
          [COL.consejo]: f.consejo,
          [COL.coach]: f.coach,
          [COL.companeros]: f.companeros,
          [COL.notaCoach]: f.notaCoach,
          [COL.final]: f.final,
          [COL.clave]: f.clave,
        });
        return `a${i}: change_multiple_column_values(board_id: ${TABLERO}, item_id: ${id}, column_values: ${JSON.stringify(valores)}) { id }`;
      });

      const data = await graphql(`mutation { ${partes.join(" ")} }`);
      for (let i = 0; i < lote.length; i += 1) {
        if (data[`a${i}`]) actualizados += 1;
      }
    });

    await enLotes(porCrear, 8, async (lote) => {
      const partes = lote.map((f, i) => {
        const valores = JSON.stringify({
          [COL.periodo]: f.periodo,
          [COL.consejo]: f.consejo,
          [COL.coach]: f.coach,
          [COL.companeros]: f.companeros,
          [COL.notaCoach]: f.notaCoach,
          [COL.final]: f.final,
          [COL.clave]: f.clave,
        });
        return `a${i}: create_item(board_id: ${TABLERO}, item_name: ${JSON.stringify(f.nombre)}, column_values: ${JSON.stringify(valores)}) { id }`;
      });

      const data = await graphql(`mutation { ${partes.join(" ")} }`);
      for (let i = 0; i < lote.length; i += 1) {
        const creado = data[`a${i}`] as { id: string } | undefined;
        if (creado?.id) {
          creados += 1;
          existentes.set(lote[i].clave, creado.id);
        }
      }
    });
  } catch (e) {
    return { ok: false, error: `monday: ${(e as Error).message} (guardados ${creados} de ${filas.length})` };
  }

  return { ok: true, creados, actualizados };
}
