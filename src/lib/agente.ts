import { ErrorIngesta } from "./extraer";
import { cabecerasIA, iaConfigurada, modeloMinuta, URL_CHAT } from "./ia";
import { buscarMaterial } from "./material";

export type Hallazgo = { persona?: string; titulo: string; detalle: string; seguimiento?: string; cita?: string };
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
  temasAbiertos: string[];
  riesgos: string[];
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

CITAS: como máximo dos en toda la minuta, y solo si son textuales y aportan algo que no diga ya el
detalle: una cifra, una decisión o una definición. Si la frase es de relleno, una muletilla o una
anécdota, deja "cita" vacía. Es mejor una minuta sin citas que con citas irrelevantes.

AGRUPACIÓN: los hallazgos van agrupados por persona. En "persona" va el nombre; en "titulo", solo el
tema ("Estructura accionaria y sucesión"), sin repetir el nombre. Ordena por persona y, dentro de cada
una, de lo más importante a lo menos.

SEPARA SIN MEZCLAR:
- Decisiones y acuerdos expresos: solo lo que se cerró en la sesión.
- Ideas, hipótesis y propuestas: lo que se discutió sin acordarse. Nunca lo presentes como acuerdo.
- Preguntas abiertas, datos que faltan y asuntos por decidir: van en "temas_abiertos".
- Riesgos, dependencias y tensiones: van en "riesgos".
- Una sugerencia tuya no es un acuerdo del alumno. No la atribuyas a nadie.

FIDELIDAD:
- Conserva nombres, cifras, fechas y decisiones tal como se dijeron; no redondees ni interpretes.
- Si un compromiso no tiene responsable o fecha, escribe "no se especificó responsable" o "no se
  especificó fecha límite". No inventes ninguna de las dos.
- Distingue a los asistentes de las personas que solo se mencionan.

LENGUAJE: español de México, profesional y directo. Vocabulario CEDEM cuando el material lo nombre:
creación de valor, diques de crecimiento, dueñez, sucesión, consejo de familia, gobierno corporativo,
tareas de aplicación.

Devuelves SOLO un objeto JSON válido:
{
  "participantes": [{"nombre": "...", "empresa": "..."}],
  "asistentes": ["Nombre de quien participó"],
  "resumen": "12 a 18 líneas: qué trajo cada quien, qué se trabajó, qué se decidió y qué quedó abierto.",
  "hallazgos": [{"persona": "A quién corresponde", "titulo": "El tema, sin repetir el nombre", "detalle": "...", "seguimiento": "...", "cita": "..."}],
  "temas_abiertos": ["Pregunta o asunto por decidir"],
  "riesgos": ["Riesgo, dependencia o tensión"],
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
  Agrupados por persona, con el nombre una sola vez en el campo "persona".
  Cada detalle de 4 a 6 líneas con nombres, cifras y decisiones. Un tema por hallazgo. Títulos que
  digan de quién o de qué caso se trata ("Marco: estructura accionaria y sucesión").
- "seguimiento": una o dos líneas por hallazgo.
- "acuerdos": todos los cerrados; responsable y fecha solo si se dijeron.
- "temas_abiertos": 3 a 8 preguntas o asuntos que quedaron por resolver, con nombre de quién los
  planteó si se sabe.
- "riesgos": 2 a 6 riesgos o dependencias mencionadas, sin inventar.
- "conclusiones": el cierre, sin repetir el resumen.
- "tareas": evalúa únicamente las tareas de la lista, que ya existían en la fecha de la sesión.
  Marca "abordada": true si en la sesión se trabajó EL TEMA de esa tarea, aunque no se diga su nombre
  ni el código (por ejemplo, si se discutió mejora continua y discontinua, la tarea correspondiente va
  en true). La evidencia es la frase donde se habla del tema, copiada de la transcripción. Si la tarea
  es de otro mes o su tema no aparece, false.
`;

function hoyISO() {
  return new Date().toISOString().slice(0, 10);
}

/** Una llamada al modelo que devuelve el JSON ya parseado. */
async function pedirJSON(sistema: string, usuario: string): Promise<Record<string, unknown>> {
  const r = await fetch(URL_CHAT, {
    method: "POST",
    headers: cabecerasIA(),
    body: JSON.stringify({
      model: modeloMinuta(),
      temperature: 0.2,
      max_tokens: 6000,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: sistema },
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

  try {
    return JSON.parse(crudo) as Record<string, unknown>;
  } catch {
    throw new ErrorIngesta("analisis_json", "El agente devolvió algo ilegible. Intenta de nuevo.");
  }
}

const limpiarTexto = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * ¿Se habló del tema de la tarea? Se busca por palabras del título de la tarea,
 * no por lo que diga el modelo. Hacen falta al menos dos palabras propias.
 */
function temaEnTranscripcion(titulo: string, transcripcion: string): { cubierta: boolean; evidencia?: string } {
  const inutiles = new Set([
    "para", "como", "sobre", "desde", "entre", "hacia", "donde", "cuando", "porque", "tarea",
    "aplicacion", "aplicación", "diagnostico", "diagnóstico", "proyecto", "proyectos", "valor",
    "ecv", "cmd", "s3", "s4", "s1", "s2", "ta01", "ta02", "ta03", "ta04", "ta05", "ta06", "ta07",
    "ta08", "ta09", "ta10",
  ]);

  const palabras = limpiarTexto(titulo)
    .split(" ")
    .filter((p) => p.length > 4 && !inutiles.has(p));

  if (!palabras.length) return { cubierta: false };

  const fuente = limpiarTexto(transcripcion);
  const presentes = [...new Set(palabras)].filter((p) => fuente.includes(p));
  if (presentes.length < 2) return { cubierta: false };

  // Se toma un fragmento del texto original alrededor de la primera coincidencia.
  const posicion = transcripcion.toLowerCase().indexOf(presentes[0]);
  const inicio = Math.max(0, posicion - 120);
  const evidencia = transcripcion.slice(inicio, inicio + 260).replace(/\s+/g, " ").trim();

  return { cubierta: true, evidencia };
}

/** Una cita solo vale si de verdad está en la transcripción. */
function citaExiste(cita: string | undefined, transcripcion: string): boolean {
  if (!cita) return false;
  const buscada = limpiarTexto(cita);
  if (buscada.length < 12) return false;
  if (limpiarTexto(transcripcion).includes(buscada)) return true;
  const mitad = buscada.slice(0, Math.max(40, Math.floor(buscada.length * 0.6)));
  return limpiarTexto(transcripcion).includes(mitad);
}

export async function analizarSesion({
  transcripcion,
  alumno,
  tareas,
  duracionMin,
  esConsejo = false,
  roster = "",
  notasCoach = "",
}: {
  transcripcion: string;
  duracionMin?: number | null;
  esConsejo?: boolean;
  roster?: string;
  notasCoach?: string;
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
${notasCoach ? `NOTAS Y DOCUMENTOS DEL COACH (fuente primaria: si aportan un dato, decisión o acuerdo que
la transcripción no tiene, inclúyelo en la minuta; si contradicen la transcripción, sigue la nota y
deja constancia de la diferencia):\n${notasCoach}\n` : ""}
Tareas de aplicación a evaluar:
${listaTareas}

Transcripción completa de la sesión:
"""
${transcripcion.slice(0, 160000)}
"""`;

  const datos = (await pedirJSON(SISTEMA, usuario)) as Partial<Analisis> & {
    acuerdos?: Compromiso[];
    participantes?: Participante[];
    conclusiones?: string;
  };

  if (!String(datos.resumen || "").trim() && !(datos.hallazgos || []).length) {
    throw new ErrorIngesta("analisis_vacio", "El agente no devolvió un análisis. Intenta de nuevo.");
  }

  const ids = new Set(tareas.map((t) => t.id));

  const participantes: Participante[] = Array.isArray(datos.participantes)
    ? (datos.participantes as Participante[])
        .filter((p) => p && p.nombre)
        .map((p) => ({
          nombre: String(p.nombre).slice(0, 80),
          empresa: p.empresa ? String(p.empresa).slice(0, 120) : undefined,
        }))
        .slice(0, 20)
    : [];

  const mapearHallazgo = (h: Hallazgo): Hallazgo => ({
    persona: h.persona ? String(h.persona).slice(0, 80) : undefined,
    titulo: String(h.titulo).slice(0, 160),
    detalle: String(h.detalle || "").slice(0, 1200),
    seguimiento: h.seguimiento ? String(h.seguimiento).slice(0, 600) : undefined,
    cita: h.cita && citaExiste(String(h.cita), transcripcion) ? String(h.cita).slice(0, 400) : undefined,
  });

  let hallazgos: Hallazgo[] = (datos.hallazgos ?? [])
    .filter((h) => h && h.titulo)
    .map(mapearHallazgo);

  // Cobertura: si alguien que presentó quedó sin hallazgos, se pide una segunda pasada.
  const personas = participantes.map((p) => p.nombre).filter((n) => !/coach/i.test(n));
  const sinCubrir = personas.filter((nombre) => {
    const corto = limpiarTexto(nombre).split(" ")[0];
    return corto.length > 3 && !hallazgos.some((h) => limpiarTexto(`${h.titulo} ${h.detalle}`).includes(corto));
  });

  if (sinCubrir.length && hallazgos.length < 16) {
    try {
      const extra = (await pedirJSON(
        `${SISTEMA}

SEGUNDA PASADA: la minuta se quedó corta con algunas personas. Devuelve SOLO el JSON con
"hallazgos" (dos por cada persona de la lista, con detalle, seguimiento y cita textual) y, si hace
falta, "acuerdos" adicionales. No repitas los hallazgos que ya existen.`,
        `${usuario}

Ya hay ${hallazgos.length} hallazgos, entre ellos:
${hallazgos.map((h) => `- ${h.titulo}`).join("\n")}

Faltó cubrir a: ${sinCubrir.join(", ")}.
Escribe dos hallazgos por cada una de esas personas, con citas textuales de la transcripción.`
      )) as { hallazgos?: Hallazgo[]; acuerdos?: Compromiso[] };

      const nuevos = (extra.hallazgos ?? [])
        .filter((h) => h && h.titulo)
        .map(mapearHallazgo)
        .filter((h) => !hallazgos.some((x) => limpiarTexto(x.titulo) === limpiarTexto(h.titulo)));

      hallazgos = [...hallazgos, ...nuevos].slice(0, 16);
      if (extra.acuerdos?.length) datos.acuerdos = [...(datos.acuerdos ?? []), ...extra.acuerdos];
    } catch {
      /* si la segunda pasada falla, se entrega lo que ya hay */
    }
  }

  // Como máximo dos citas: se prefieren las que traen cifras o decisiones.
  const conCita = hallazgos.filter((h) => h.cita);
  if (conCita.length > 2) {
    const orden = [...conCita].sort(
      (a, b) => (b.cita && /\d/.test(b.cita) ? 1 : 0) - (a.cita && /\d/.test(a.cita) ? 1 : 0)
    );
    const conservar = new Set(orden.slice(0, 2));
    hallazgos = hallazgos.map((h) => (h.cita && !conservar.has(h) ? { ...h, cita: undefined } : h));
  }

  const acuerdos = datos.acuerdos ?? [];
  const resumenBase = String(datos.resumen || "").trim();

  return {
    participantes,
    asistentes: Array.isArray((datos as { asistentes?: string[] }).asistentes)
      ? ((datos as { asistentes?: string[] }).asistentes ?? [])
          .map((n) => String(n).trim().slice(0, 80))
          .filter(Boolean)
          .slice(0, 20)
      : [],
    temasAbiertos: Array.isArray((datos as { temas_abiertos?: string[] }).temas_abiertos)
      ? ((datos as { temas_abiertos?: string[] }).temas_abiertos ?? [])
          .map((t) => String(t).trim().slice(0, 240))
          .filter(Boolean)
          .slice(0, 10)
      : [],
    riesgos: Array.isArray((datos as { riesgos?: string[] }).riesgos)
      ? ((datos as { riesgos?: string[] }).riesgos ?? [])
          .map((t) => String(t).trim().slice(0, 240))
          .filter(Boolean)
          .slice(0, 8)
      : [],
    resumen: resumenBase,
    conclusiones: String(datos.conclusiones || "").trim(),
    nota: String((datos as { nota?: string }).nota || "").trim(),
    hallazgos,
    compromisos: (acuerdos || [])
      .filter((c) => c && c.texto)
      .slice(0, 12)
      .map((c) => ({
        texto: String(c.texto).slice(0, 300),
        responsable: c.responsable ? String(c.responsable).slice(0, 80) : undefined,
        fecha: c.fecha && /^\d{4}-\d{2}-\d{2}$/.test(c.fecha) ? c.fecha : null,
      })),
    tareas: (datos.tareas || [])
      .filter((t) => t && ids.has(String(t.tarea_id)))
      .map((t) => {
        const tarea = tareas.find((x) => x.id === String(t.tarea_id));
        const tema = tarea ? temaEnTranscripcion(tarea.titulo, transcripcion) : { cubierta: false };

        // Se marca solo si el tema aparece en la transcripción; si el modelo trajo
        // una cita verificable, se usa esa como evidencia.
        const citaModelo =
          t.evidencia && citaExiste(String(t.evidencia), transcripcion)
            ? String(t.evidencia).slice(0, 400)
            : undefined;

        return {
          tarea_id: String(t.tarea_id),
          abordada: tema.cubierta,
          evidencia: citaModelo ?? (tema.cubierta ? tema.evidencia?.slice(0, 400) : undefined),
          confianza: tema.cubierta ? (t.confianza ?? "media") : "baja",
        };
      }),
  };
}
