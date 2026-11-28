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
  alumno: string;
  companeros: number | null;
  notaCoach: number | null;
  final: number | null;
  clave: string;
};

async function graphql(query: string, variables: Record<string, unknown>) {
  const r = await fetch(URL_API, {
    method: "POST",
    headers: {
      Authorization: TOKEN,
      "Content-Type": "application/json",
      "API-Version": "2024-10",
    },
    body: JSON.stringify({ query, variables }),
  });
  const j = (await r.json()) as { data?: unknown; errors?: { message: string }[] };
  if (j.errors?.length) throw new Error(j.errors[0].message);
  return j.data;
}

/** Lee las claves ya existentes en el tablero, para no duplicar. */
async function clavesExistentes(): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  let cursor: string | null = null;

  for (let vuelta = 0; vuelta < 10; vuelta += 1) {
    const data = (await graphql(
      cursor
        ? `query ($cursor: String) { boards(ids: [${TABLERO}]) { items_page(limit: 100, cursor: $cursor) { cursor items { id name column_values(ids: ["${COL.clave}"]) { id text } } } } }`
        : `query { boards(ids: [${TABLERO}]) { items_page(limit: 100) { cursor items { id name column_values(ids: ["${COL.clave}"]) { id text } } } } }`,
      cursor ? { cursor } : {}
    )) as {
      boards: {
        items_page: {
          cursor: string | null;
          items: { id: string; name: string; column_values: { id: string; text: string }[] }[];
        };
      }[];
    };

    const pagina = data.boards[0]?.items_page;
    for (const item of pagina?.items ?? []) {
      const clave = item.column_values.find((v) => v.id === COL.clave)?.text;
      if (clave) mapa.set(clave, item.id);
    }

    cursor = pagina?.cursor ?? null;
    if (!cursor) break;
  }

  return mapa;
}

/** Crea o actualiza un elemento por clave. Devuelve si lo creó. */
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

  const existentes = await clavesExistentes();
  let creados = 0;
  let actualizados = 0;

  for (const consejo of consejos ?? []) {
    const { data: resultados } = await db
      .from("relevancia_resultados")
      .select("nombre, alumno_email, promedio_companeros, nota_coach, final")
      .eq("consejo_id", consejo.id);

    for (const fila of resultados ?? []) {
      const clave = `${ronda.periodo}|${consejo.nombre}|${fila.alumno_email}`;
      const columnas = {
        [COL.periodo]: ronda.periodo,
        [COL.consejo]: consejo.nombre,
        [COL.coach]: consejo.coach_nombre ?? "",
        [COL.companeros]: fila.promedio_companeros,
        [COL.notaCoach]: fila.nota_coach,
        [COL.final]: fila.final,
        [COL.clave]: clave,
      };

      const valores = JSON.stringify(columnas);
      const idExistente = existentes.get(clave);

      try {
        if (idExistente) {
          await graphql(
            `mutation ($board: ID!, $item: ID!, $values: JSON!) {
              change_multiple_column_values(board_id: $board, item_id: $item, column_values: $values) { id }
            }`,
            { board: TABLERO, item: idExistente, values: valores }
          );
          actualizados += 1;
        } else {
          const data = (await graphql(
            `mutation ($board: ID!, $item: String!, $values: JSON!) {
              create_item(board_id: $board, item_name: $item, column_values: $values) { id }
            }`,
            { board: TABLERO, item: fila.nombre, values: valores }
          )) as { create_item: { id: string } };
          existentes.set(clave, data.create_item.id);
          creados += 1;
        }
      } catch (e) {
        return { ok: false, error: `monday: ${(e as Error).message}` };
      }
    }
  }

  return { ok: true, creados, actualizados };
}
