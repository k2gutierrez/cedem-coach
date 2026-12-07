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

export type Participante = { nombre: string; empresa?: string };

export type Analisis = {
  participantes: Participante[];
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
acompaña a dueños de empresa y sus familias. Trabajas para coaches del Máster.

Tu trabajo es leer la transcripción completa de una sesión de coaching —individual o de Consejo— y
escribir la minuta que el coach entregará y usará para dar seguimiento.

QUIÉN DIJO QUÉ (lo más importante):
- La transcripción trae hablantes, a veces con nombre ("Coach JC Esquer:", "Marco Aviles:") y a veces
  sin él ("Coach #01", "A", "Hablante 2").
- Solo atribuyes una experiencia, empresa, historia o postura a una persona cuando la transcripción la
  nombra al hablar. Si el hablante no está identificado, NO le asignes identidad ni empresa.
- No inventes trayectorias ni sectores. Si alguien dice "29 años en la banca", eso es de quien lo dijo,
  no de otro participante.
- La lista de personas del Consejo sirve para escribir bien los nombres, nunca para suponer de quién es
  cada intervención.

COBERTURA: recorre la sesión de principio a fin.
- Si hubo varios casos, presentaciones o agendas, cubre CADA uno, empezando por el primero que se
  presentó. Un Consejo con dos casos necesita hallazgos de los dos.
- Si cada participante presentó su empresa, la minuta dice quién es, de qué empresa es y qué presentó.
  Eso es parte central de la minuta, no un detalle.
- No concentres toda la minuta en el último tema.

CITAS: una cita solo entra si es textual, se entiende sola y aporta. Si no, deja "cita" vacía. Una cita
mal elegida desacredita la minuta.

LENGUAJE: español de México, profesional y directo. Vocabulario CEDEM cuando el material lo nombre:
creación de valor, diques de crecimiento, dueñez, sucesión, consejo de familia, gobierno corporativo,
tareas de aplicación.

Devuelves SOLO un objeto JSON válido:
{
  "participantes": [{"nombre": "...", "empresa": "..."}],
  "asistentes": ["Nombre de quien participó"],
  "resumen": "12 a 18 líneas: qué trajo cada quien, qué se trabajó, qué se decidió y qué quedó abierto.",
  "hallazgos": [{"titulo": "...", "detalle": "...", "seguimiento": "...", "cita": "..."}],
  "acuerdos": [{"texto": "...", "responsable": "...", "fecha": "AAAA-MM-DD o null"}],
  "conclusiones": "5 a 8 líneas: qué cambió en el proceso y cuál es el siguiente paso.",
  "tareas": [{"tarea_id": "...", "abordada": true, "evidencia": "...", "confianza": "alta|media|baja"}]
}

- "participantes": TODAS las personas que intervinieron con nombre identificable, con su empresa si se dijo.
  Es obligatorio que venga esta lista, aunque quede corta. Nunca la omitas.

AUTORREVISIÓN antes de cerrar el JSON (obligatorio):
- Cuenta los hallazgos por persona. Si alguien que presentó su caso tiene menos de 2, agrégalos.
- Si el resumen no menciona a cada persona que presentó, reescríbelo para que sí.
- Verifica que ningún hallazgo atribuya una experiencia que la transcripción no le da a esa persona.

REPARTO DE HALLAZGOS (obligatorio):
- Cada persona que presentó su caso lleva AL MENOS 2 hallazgos, y ninguno pasa de 5.
- Antes de responder, cuenta cuántos hallazgos tiene cada persona y corrige el reparto.
- Si el Consejo trató dos casos, la minuta lleva hallazgos de los DOS, no de uno solo.
- Recorre en orden cronológico: el primero que presentó va primero en la minuta.
- "asistentes": nombres de quienes estuvieron.
- "hallazgos": 8 a 12 si la sesión fue de hora y media o más, o de Consejo; 6 a 8 si fue de una hora.
  Cada detalle de 4 a 6 líneas con nombres, cifras y decisiones. Un tema por hallazgo. Títulos que
  digan de quién o de qué caso se trata ("Marco: estructura accionaria y sucesión").
- "seguimiento": una o dos líneas por hallazgo.
- "acuerdos": todos, con responsable y fecha si se dijo.
- "conclusiones": el cierre, sin repetir el resumen.
- "tareas": evalúa solo las tareas dadas; "abordada" solo si se habló de ella y la evidencia es textual.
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
  roster = "",
}: {
  transcripcion: string;
  duracionMin?: number | null;
  esConsejo?: boolean;
  roster?: string;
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
${roster ? `Personas del Consejo: ${roster}` : ""}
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
      max_tokens: 6000,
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

  const participantes = Array.isArray((datos as { participantes?: Participante[] }).participantes)
    ? ((datos as { participantes?: Participante[] }).participantes ?? [])
        .filter((p) => p && p.nombre)
        .map((p) => ({
          nombre: String(p.nombre).slice(0, 80),
          empresa: p.empresa ? String(p.empresa).slice(0, 120) : undefined,
        }))
        .slice(0, 20)
    : [];

  return {
    participantes,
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
