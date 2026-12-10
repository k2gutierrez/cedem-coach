import { db } from "./supabase";

const URL_API = "https://api.monday.com/v2";
const URL_ARCHIVOS = "https://api.monday.com/v2/file"; // los adjuntos van por aquí
const TABLERO = process.env.MONDAY_TABLERO_JUNTAS || "18443655153";
const TOKEN = process.env.MONDAY_API_TOKEN || "";

const COL = {
  fecha: "date4",
  coach: "text_mm9xskbc",
  casos: "text_mm9xk49e",
  formato: "text_mm9xtcsk",
  clave: "text_mm9x5qp4",
  archivo: "file_mm9xvgjs",
};

type JuntaFila = {
  id: string;
  coach_id: string;
  fecha: string;
  titulo: string;
  alumnos: { id: string; nombre: string }[];
  formato: string | null;
  nombre_archivo: string | null;
  archivo_url: string | null;
  monday_item: string | null;
  monday_asset: string | null;
};

async function graphql(query: string, variables: Record<string, unknown> = {}) {
  const r = await fetch(URL_API, {
    method: "POST",
    headers: { Authorization: TOKEN, "Content-Type": "application/json", "API-Version": "2024-10" },
    body: JSON.stringify({ query, variables }),
  });
  const texto = await r.text();
  let j: { data?: Record<string, unknown>; errors?: { message: string }[] };
  try {
    j = JSON.parse(texto);
  } catch {
    throw new Error(`monday devolvió algo inesperado (${r.status}).`);
  }
  if (j.errors?.length) throw new Error(j.errors[0].message);
  return j.data ?? {};
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function conReintentos<T>(trabajo: () => Promise<T>, intentos = 3): Promise<T> {
  let ultimo: unknown;
  for (let i = 0; i < intentos; i += 1) {
    try {
      return await trabajo();
    } catch (e) {
      ultimo = e;
      if (i < intentos - 1) await esperar(1500 * (i + 1));
    }
  }
  throw ultimo;
}

/** Clave para no duplicar: coach + fecha + título. */
function claveDe(junta: JuntaFila, coachEmail: string) {
  return `${coachEmail}|${junta.fecha}|${junta.titulo}`;
}

async function itemsPorClave(): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  const data = (await graphql(
    `query { boards(ids: [${TABLERO}]) { items_page(limit: 100) { cursor items { id column_values(ids: ["${COL.clave}"]) { text } } } } }`
  )) as { boards?: { items_page?: { items?: { id: string; column_values: { text: string }[] }[] } }[] };

  for (const item of data.boards?.[0]?.items_page?.items ?? []) {
    const clave = item.column_values?.[0]?.text;
    if (clave) mapa.set(clave, item.id);
  }
  return mapa;
}

export async function sincronizarJunta(
  juntaId: string
): Promise<{ ok: true; creado: boolean; archivo: boolean } | { ok: false; error: string }> {
  if (!TOKEN) return { ok: false, error: "Falta el token de monday." };

  const { data: junta } = await db
    .from("juntas_tecnicas")
    .select("id, coach_id, fecha, titulo, alumnos, formato, nombre_archivo, archivo_url, monday_item, monday_asset")
    .eq("id", juntaId)
    .maybeSingle();
  if (!junta) return { ok: false, error: "Esa junta no existe." };

  const { data: coach } = await db.from("coaches").select("nombre, email").eq("id", junta.coach_id).maybeSingle();
  const coachEmail = coach?.email ?? "";
  const clave = claveDe(junta as JuntaFila, coachEmail);

  try {
    const existentes = await conReintentos(itemsPorClave);
    let itemId = junta.monday_item ?? existentes.get(clave) ?? null;

    const valores = JSON.stringify({
      [COL.fecha]: { date: junta.fecha },
      [COL.coach]: coach?.nombre ?? "",
      [COL.casos]: (junta.alumnos ?? []).map((a: { nombre: string }) => a.nombre).join(", "),
      [COL.formato]: (junta.formato ?? "").toUpperCase(),
      [COL.clave]: clave,
    });

    if (itemId) {
      await conReintentos(() =>
        graphql(
          `mutation ($board: ID!, $item: ID!, $values: JSON!) {
            change_multiple_column_values(board_id: $board, item_id: $item, column_values: $values) { id }
          }`,
          { board: TABLERO, item: itemId, values: valores }
        )
      );
    } else {
      const creado = (await conReintentos(() =>
        graphql(
          `mutation ($board: ID!, $name: String!, $values: JSON!) {
            create_item(board_id: $board, item_name: $name, column_values: $values) { id }
          }`,
          { board: TABLERO, name: junta.titulo, values: valores }
        )
      )) as { create_item?: { id: string } };

      itemId = creado.create_item?.id ?? null;
      if (!itemId) throw new Error("monday no devolvió el elemento creado.");
    }

    await db.from("juntas_tecnicas").update({ monday_item: itemId }).eq("id", juntaId);

    // El archivo va aparte: primero se limpia la columna para no dejar el anterior.
    let archivoOk = false;
    if (junta.archivo_url) {
      const { data: blob } = await db.storage.from("sesiones").download(junta.archivo_url);
      if (blob) {
        await conReintentos(async () => {
          await graphql(
            `mutation ($board: ID!, $item: ID!, $column: String!) {
              change_column_value(board_id: $board, item_id: $item, column_id: $column, value: "{\\"clear_all\\": true}") { id }
            }`,
            { board: TABLERO, item: itemId, column: COL.archivo }
          ).catch(() => ({} as Record<string, unknown>));
        }, 2);

        const forma = new FormData();
        forma.append(
          "query",
          `mutation ($file: File!) { add_file_to_column(item_id: ${itemId}, column_id: "${COL.archivo}", file: $file) { id } }`
        );
        // monday usa el formato multipart de GraphQL: query + map + file.
        forma.append("map", JSON.stringify({ file: ["variables.file"] }));
        forma.append("file", blob, junta.nombre_archivo ?? "junta.pdf");

        const subida = await conReintentos(async () => {
          const r = await fetch(URL_ARCHIVOS, {
            method: "POST",
            headers: { Authorization: TOKEN, "API-Version": "2024-10" },
            body: forma,
          });
          const j = (await r.json()) as { data?: { add_file_to_column?: { id: string } }; errors?: { message: string }[] };
          if (j.errors?.length) throw new Error(j.errors[0].message);
          return j.data?.add_file_to_column?.id ?? null;
        });

        if (subida) {
          archivoOk = true;
          await db.from("juntas_tecnicas").update({ monday_asset: subida }).eq("id", juntaId);
        }
      }
    }

    await db
      .from("juntas_tecnicas")
      .update({
        monday_estado: archivoOk ? "enviado" : "error",
        monday_error: archivoOk ? null : "El elemento quedó en monday, pero el archivo no se pudo adjuntar.",
      })
      .eq("id", juntaId);

    return { ok: true, creado: !existentes.get(clave), archivo: archivoOk };
  } catch (e) {
    await db
      .from("juntas_tecnicas")
      .update({ monday_estado: "error", monday_error: String((e as Error).message).slice(0, 300) })
      .eq("id", juntaId);
    return { ok: false, error: String((e as Error).message) };
  }
}
