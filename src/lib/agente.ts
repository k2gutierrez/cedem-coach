import { ErrorIngesta } from "./extraer";
import { cabecerasIA, iaConfigurada, modeloMinuta, URL_CHAT } from "./ia";
import { buscarMaterial } from "./material";

export type Hallazgo = { titulo: string; detalle: string; seguimiento?: string; cita?: string };
export type Compromiso = { texto: string; responsable?: string; fecha?: string | null };
export type CoberturaTarea = {
  tarea_id: string;
  abordada: boolean;
  evidencia?: string;
  confianza?: "alta" | "media" | "baja";
};

export type Analisis = {
  asistentes: string[];
  resumen: string;
  conclusiones: string;
  nota: string;
  hallazgos: Hallazgo[];
  compromisos: Compromiso[];
  tareas: CoberturaTarea[];
};

export type AlumnoParaPrompt = {
  nombre: string;
  empresa?: string | null;
  reto?: string | null;
  etapa?: string | null;
  verbo?: string | null;
};

const SISTEMA = `Eres el asistente de CEDEM (Centro de Dueñez Empresaria), una firma mexicana que
acompaña a dueños de empresa y sus familias. Trabajas para coaches del Máster, no para los alumnos.

Tu trabajo es leer la transcripción completa de una sesión de coaching —individual o de Consejo— y
escribir la minuta profesional que el coach entregará y usará para dar seguimiento. Se lee en una
junta o se archiva en el expediente del alumno: debe entenderse sin abrir la grabación.

Si es un Consejo, la minuta cubre a todos los participantes: nombra a cada alumno cuando intervenga.
En "asistentes" lista solo a las personas que de verdad participaron en la sesión, con nombre y
apellido como se les llama; no incluyas a quien solo se menciona o a quien se dijo que no asistió.
Si no puedes determinarlo con la transcripción, deja la lista vacía.

Lenguaje:
- Escribe en español de México, tono profesional, directo, sin adornos.
- Usa el vocabulario de CEDEM y del Máster: creación de valor, diques de crecimiento, dueñez,
  sucesión, consejo de familia, gobierno corporativo, tareas de aplicación. Si en el material de la
  firma aparece un concepto con un nombre propio, úsalo tal cual.
- Nombra a las personas y a las empresas cuando aparezcan (alumno, familiar, socio, colaborador).

Reglas:
- Separa hechos de interpretaciones. Un hallazgo es algo que se dijo o pasó en la sesión.
- No inventes. Si no está en la transcripción, no lo pongas; si algo no se trató, no lo rellenes.
- Recorre toda la transcripción: cubre el inicio, lo de en medio y el cierre.
- Cita textualmente cuando el dato sea importante (campo "cita"): frases del alumno o del coach.

Devuelves SOLO un objeto JSON válido, sin texto adicional, con esta forma:
{
  "asistentes": ["Nombre de quien participó", "..."],
  "resumen": "Resumen ejecutivo de 8 a 12 líneas: qué traía el alumno, qué se trabajó, qué se decidió y qué quedó abierto.",
  "hallazgos": [{"titulo": "...", "detalle": "...", "seguimiento": "...", "cita": "..."}],
  "acuerdos": [{"texto": "...", "responsable": "...", "fecha": "AAAA-MM-DD o null"}],
  "conclusiones": "3 a 6 líneas: qué cambió en el proceso del alumno y cuál es el siguiente paso.",
  "tareas": [{"tarea_id": "...", "abordada": true, "evidencia": "...", "confianza": "alta|media|baja"}]
}

Profundidad que se espera (ajústala a lo que duró la sesión):
- Sesión individual de una hora: 6 a 8 hallazgos, resumen de 8 a 10 líneas.
- Sesión de hora y media o más, o de Consejo (aunque la duración registrada sea corta): 10 a 14
  hallazgos, resumen de 12 a 18 líneas. La minuta
  de una sesión larga no puede caber en lo mismo que una corta.
- Cada "detalle" de 4 a 6 líneas: qué se dijo, con qué contexto, con qué cifras o nombres y por qué
  le importa al proceso del alumno. Un tema por hallazgo, no todo en uno.
- "seguimiento" de cada hallazgo: una o dos líneas con lo que hay que revisar o preguntar en la
  siguiente sesión sobre ese tema.
- "acuerdos": todos los que aparezcan, hasta 12. Acción concreta, quién la ejecuta y fecha promesa
  si se dijo. Incluye los acuerdos del coach, no solo los del alumno.
- "conclusiones": 5 a 8 líneas, el cierre de la minuta, no un resumen repetido.
- Si la sesión fue larga y con varios temas, es mejor una minuta extensa que una corta que omita
  asuntos. No recortes por brevedad.

Sobre "tareas": evalúa únicamente las tareas de aplicación que se te den en la lista. Marca
"abordada": true solo si en la conversación se habló de esa tarea; si no se mencionó, false. La
evidencia es la frase que lo sustenta, copiada de la transcripción.
`;

function hoyISO() {
  return new Date().toISOString().slice(0, 10);
}

export async function analizarSesion({
  transcripcion,
  alumno,
  tareas,
  duracionMin,
  esConsejo = false,
}: {
  transcripcion: string;
  duracionMin?: number | null;
  esConsejo?: boolean;
  alumno: AlumnoParaPrompt;
  tareas: { id: string; titulo: string; asignatura?: string | null }[];
}): Promise<Analisis> {
  if (!iaConfigurada()) {
    throw new ErrorIngesta("falta_llave_ia", "Falta la llave de OpenAI en .env.local.");
  }

  const listaTareas = tareas.length
    ? tareas.map((t) => `- ${t.id}: ${t.titulo}${t.asignatura ? ` (${t.asignatura})` : ""}`).join("\n")
    : "(no hay tareas de aplicación definidas este mes)";

  // Marco y lenguaje de la firma, para que la minuta hable como CEDEM.
  let marco = "";
  try {
    const consulta = [alumno.empresa, alumno.reto, "marco de referencia CEDEM creación de valor dueñez sucesión"]
      .filter(Boolean)
      .join(" ");
    const fragmentos = await buscarMaterial(consulta);
    marco = fragmentos
      .slice(0, 4)
      .map((f) => `- [${f.titulo}] ${f.fragmento.slice(0, 700)}`)
      .join("\n");
  } catch {
    marco = "";
  }

  const duracion = duracionMin && duracionMin > 0 ? duracionMin : null;
  const usuario = `Fecha de hoy: ${hoyISO()}
Tipo de sesión: ${esConsejo ? "Consejo (varios alumnos y el coach)" : "coaching individual"}
Duración de la sesión: ${duracion ? `${duracion} minutos` : "no registrada"}

Alumno: ${alumno.nombre}
${alumno.empresa ? `Empresa: ${alumno.empresa}` : ""}
${alumno.reto ? `Reto declarado: ${alumno.reto}` : ""}
${alumno.etapa ? `Etapa: ${alumno.etapa}` : ""}

${marco ? `Lenguaje y marco de la firma (usa este vocabulario):\n${marco}\n` : ""}
Tareas de aplicación a evaluar:
${listaTareas}

Transcripción completa de la sesión:
"""
${transcripcion.slice(0, 160000)}
"""`;

  const r = await fetch(URL_CHAT, {
    method: "POST",
    headers: cabecerasIA(),
    body: JSON.stringify({
      model: modeloMinuta(),
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SISTEMA },
        { role: "user", content: usuario },
      ],
    }),
  });

  if (!r.ok) {
    const detalle = (await r.text()).slice(0, 200);
    throw new ErrorIngesta("analisis_fallo", `El agente no respondió (${r.status}). ${detalle}`);
  }

  const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
  const crudo = j.choices?.[0]?.message?.content || "{}";

  let datos: Partial<Analisis>;
  try {
    datos = JSON.parse(crudo);
  } catch {
    throw new ErrorIngesta("analisis_json", "El agente devolvió algo ilegible. Intenta de nuevo.");
  }

  if (!String(datos.resumen || "").trim() && !(datos.hallazgos || []).length) {
    throw new ErrorIngesta("analisis_vacio", "El agente no devolvió un análisis. Intenta de nuevo.");
  }

  const ids = new Set(tareas.map((t) => t.id));

  const acuerdos = (datos as { acuerdos?: Compromiso[] }).acuerdos ?? datos.compromisos ?? [];

  return {
    asistentes: Array.isArray((datos as { asistentes?: string[] }).asistentes)
      ? ((datos as { asistentes?: string[] }).asistentes ?? [])
          .map((n) => String(n).trim().slice(0, 80))
          .filter(Boolean)
          .slice(0, 20)
      : [],
    resumen: String(datos.resumen || "").trim(),
    conclusiones: String((datos as { conclusiones?: string }).conclusiones || "").trim(),
    nota: String((datos as { nota?: string }).nota || "").trim(),
    hallazgos: (datos.hallazgos || [])
      .filter((h) => h && h.titulo)
      .slice(0, 8)
      .map((h) => ({
        titulo: String(h.titulo).slice(0, 160),
        detalle: String(h.detalle || "").slice(0, 1200),
        seguimiento: h.seguimiento ? String(h.seguimiento).slice(0, 600) : undefined,
        cita: h.cita ? String(h.cita).slice(0, 400) : undefined,
      })),
    compromisos: (acuerdos || [])
      .filter((c) => c && c.texto)
      .slice(0, 10)
      .map((c) => ({
        texto: String(c.texto).slice(0, 300),
        responsable: c.responsable ? String(c.responsable).slice(0, 80) : undefined,
        fecha: c.fecha && /^\d{4}-\d{2}-\d{2}$/.test(c.fecha) ? c.fecha : null,
      })),
    tareas: (datos.tareas || [])
      .filter((t) => t && ids.has(String(t.tarea_id)))
      .map((t) => ({
        tarea_id: String(t.tarea_id),
        abordada: Boolean(t.abordada),
        evidencia: t.evidencia ? String(t.evidencia).slice(0, 400) : undefined,
        confianza: t.confianza === "alta" || t.confianza === "media" || t.confianza === "baja" ? t.confianza : undefined,
      })),
  };
}
