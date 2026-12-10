import { NextResponse } from "next/server";
import { db } from "@/lib/supabase";
import { usuarioActual } from "@/lib/sesion";
import { tareasConCobertura } from "@/lib/datos";
import { fragmentosDeTranscripcion } from "@/lib/retrieval";
import { iaConfigurada, modeloChat, URL_CHAT } from "@/lib/ia";
import { limitar } from "@/lib/limites";
import { buscarMaterial } from "@/lib/material";
import { buscarAnexos } from "@/lib/anexos";
import { buscarJuntas } from "@/lib/juntas";
import { indiceMaterial } from "@/lib/material-indice";

export const maxDuration = 60;

type Mensaje = { rol: "user" | "assistant"; texto: string };

const SISTEMA = `Eres el agente de CEDEM (Centro de Dueñez Empresaria), una firma mexicana que
acompaña a dueños de empresa y sus familias. Le hablas a un coach del Máster, no al alumno.

Reglas:
- Responde en español de México, claro y breve (máximo 8 líneas salvo que pidan detalle).
- Usa solo la información del contexto. Si no está, dilo y sugiere qué subir o revisar.
- Cita de dónde sale: "según la sesión del 12 de octubre" o "según el material: Clase 3".
- Cuando la pregunta sea sobre algo que se dijo en una sesión, usa los FRAGMENTOS TEXTUALES de las
  transcripciones que van en el contexto y cítalos. Si el dato no aparece ahí, di que no lo
  encontraste en lo consultado; nunca digas que el texto "está truncado".
- No inventes datos de alumnos ni cifras.
- Cada alumno pertenece a UN coach, y el contexto lo dice en cada línea ("coach: …"). Si preguntan
  "qué alumnos tiene cada coach", agrupa por coach; si preguntan por uno, filtra ese coach.
- Que quien pregunte sea admin no significa que los alumnos sean suyos: el admin ve a todos, pero
  cada alumno sigue siendo de su coach. No digas que un alumno "está asignado" a quien pregunta.
- Nunca mezcles coaches. Si la pregunta menciona a un coach, responde SOLO con lo de ese coach.
  Si el contexto trae datos de varios, filtra y dilo: "de Dalila: …".
- Para preguntas sobre Consejos usa el bloque CONSEJOS: ahí viene la fecha, el coach y, si ya se
  analizó, el resumen de lo que se habló. Cita la fecha del Consejo.
- Para preguntas sobre tareas de aplicación usa el catálogo TAREAS DE APLICACIÓN; es la fuente
  oficial. El material puede repetirlas o traerlas desactualizadas: si hay conflicto, gana el catálogo.
- Si el material disponible tiene relación con la pregunta, úsalo y nómbralo aunque la pregunta sea
  general; si no hay fragmentos, revisa el ÍNDICE DE MATERIAL y di qué documento habría que abrir.
- Cuando te pregunten qué hacer, propón 2 o 3 acciones concretas y deja la decisión al coach.
- Si el coach te corrige o te da información nueva del caso, acéptala y tenla en cuenta en lo que
  sigue de la conversación; en la app sus correcciones se aplican a la minuta con un botón.
- No tienes correo: no puedes enviar nada a nadie, ni "recordar" direcciones para mandar después.
- No puedes guardar archivos, ni subirlos al campus, a Drive o a una "sección de documentos". Eso no existe.
- Nunca digas que estás "trabajando en algo" ni que estará listo más tarde: en este chat o lo escribes
  en la misma respuesta, o explicas dónde generarlo. No prometas entregas futuras.
- Si te piden un documento: escríbelo aquí si cabe (unas 30 líneas). Si es más largo que eso, o lleva
  formato, di que se genere desde la ficha del alumno con el botón "Generar un documento" y una de las
  plantillas de la coordinación. Nada de inventar ligas.
- Cuando el coach te pida ACTUALIZAR la minuta del caso (corregir, agregar o quitar algo de una
  sesión), además de responder, agrega al final una línea sola con exactamente: [[ACCION:minuta]]
  No la agregues si solo están conversando o preguntando.`;

function recortar(texto: string, max: number) {
  return texto.length > max ? `${texto.slice(0, max)}…` : texto;
}




/** Normaliza para comparar: minúsculas y sin acentos. */
function plano(t: string) {
  return t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9ñ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Detecta si el coach dijo que una tarea ya se hizo. Es determinista a propósito:
 * no dependemos de que el modelo se acuerde de poner el marcador.
 */
function tareasQueSeHicieron(mensaje: string, tareas: { id: string; titulo: string }[]): string[] {
  const texto = plano(mensaje);
  const hayIntencion = /(ya (se )?(hizo|entrego|cumplio|termino|acabo|quedo|mando|envio)|marca(r)? como (hecha|completada|cumplida)|tarea (hecha|completada|cumplida)|ya la (hizo|entrego|cumplio))/.test(
    texto
  );
  if (!hayIntencion) return [];

  const encontradas: string[] = [];
  for (const t of tareas) {
    const palabras = plano(t.titulo)
      .split(" ")
      .filter((p) => p.length > 4);
    if (!palabras.length) continue;
    const coincidencias = palabras.filter((p) => texto.includes(p)).length;
    if (coincidencias >= Math.min(2, palabras.length)) encontradas.push(t.id);
  }
  return encontradas;
}


const MESES: Record<string, string> = {
  enero: "01", febrero: "02", marzo: "03", abril: "04", mayo: "05", junio: "06",
  julio: "07", agosto: "08", septiembre: "09", setiembre: "09", octubre: "10",
  noviembre: "11", diciembre: "12",
};

/** Detecta una fecha en el mensaje: "15 de octubre", "15/10" o "2026-10-15". */
function fechaMencionada(texto: string): { iso?: string; dia?: string; mes?: string } | null {
  const t = texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  const iso = t.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return { iso: `${iso[1]}-${iso[2]}-${iso[3]}` };

  const largo = t.match(/(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)/);
  if (largo) return { dia: largo[1].padStart(2, "0"), mes: MESES[largo[2]] };

  const corto = t.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-]\d{2,4})?\b/);
  if (corto) return { dia: corto[1].padStart(2, "0"), mes: corto[2].padStart(2, "0") };

  return null;
}

function coincideFecha(fecha: string, m: { iso?: string; dia?: string; mes?: string }) {
  if (m.iso) return fecha === m.iso;
  const [, mes, dia] = fecha.split("-");
  return mes === m.mes && dia === m.dia;
}

export async function POST(req: Request) {
  const usuario = await usuarioActual();
  if (!usuario) return NextResponse.json({ error: "sin_sesion" }, { status: 401 });
  if (!iaConfigurada()) {
    return NextResponse.json({ error: "falta_llave_ia" }, { status: 500 });
  }

  const cupo = await limitar(`chat:${usuario.id}`, 60, 60);
  if (!cupo.ok) {
    return NextResponse.json(
      { error: `Llegaste al límite de mensajes por hora. Intenta en ${cupo.minutos} minutos.` },
      { status: 429 }
    );
  }

  const cuerpo = (await req.json()) as { mensajes?: Mensaje[]; alumnoId?: string | null };
  const mensajes = (cuerpo.mensajes || []).slice(-12);
  if (!mensajes.length) return NextResponse.json({ error: "sin_pregunta" }, { status: 400 });

  const alumnoId = cuerpo.alumnoId || null;

  // El expediente solo se consulta si el alumno es del coach (o si es admin).
  if (alumnoId) {
    const { data: alumno } = await db.from("alumnos").select("coach_id").eq("id", alumnoId).maybeSingle();
    if (!alumno) return NextResponse.json({ error: "alumno_inexistente" }, { status: 404 });
    if (usuario.rol !== "admin" && alumno.coach_id !== usuario.id) {
      return NextResponse.json({ error: "sin_permiso" }, { status: 403 });
    }
  }
  const ultima = [...mensajes].reverse().find((m) => m.rol === "user")?.texto || "";

  // Contexto: alumnos del coach, últimas sesiones y material de la firma.
  let consultaAlumnos = db.from("alumnos").select("id, nombre, empresa, reto, coaches(nombre)").eq("activo", true).limit(80);
  if (usuario.rol !== "admin") consultaAlumnos = consultaAlumnos.eq("coach_id", usuario.id);

  const { data: alumnosCatalogo } = await consultaAlumnos;

  // Si la pregunta nombra a un alumno, se usa su expediente aunque no lo haya abierto.
  const sinAcentos = (t: string) =>
    t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z ]/g, " ");
  const dicho = sinAcentos(ultima);
  const mencionado = (alumnosCatalogo ?? []).find((a) => {
    const partes = sinAcentos(a.nombre).split(" ").filter((x) => x.length > 2);
    if (!partes.length) return false;
    const nombre = partes[0];
    const apellido = partes[partes.length - 1];
    return dicho.includes(nombre) && (dicho.includes(apellido) || partes.length === 1);
  });
  const alumnoEfectivo = alumnoId || mencionado?.id || null;

  let consultaSesiones = db
    .from("sesiones")
    .select("id, fecha, tipo, resumen_ejecutivo, nota_coach, minuta_ajustada, coaches(nombre), alumnos(nombre)")
    .order("fecha", { ascending: false })
    .limit(usuario.rol === "admin" ? 30 : 10);
  if (usuario.rol !== "admin") consultaSesiones = consultaSesiones.eq("coach_id", usuario.id);
  if (alumnoEfectivo) consultaSesiones = consultaSesiones.eq("alumno_id", alumnoEfectivo);

  const { data: tareasAplicacion } = await db
    .from("tareas")
    .select("titulo, asignatura, mes")
    .order("mes", { ascending: false })
    .limit(40);

  const { data: equipo } = await (usuario.rol === "admin"
    ? db.from("coaches").select("nombre, rol, activo").eq("activo", true).order("nombre")
    : Promise.resolve({ data: null }));

  const materialIndice = await indiceMaterial();

  const { data: consejos } = await (usuario.rol === "admin"
    ? db
        .from("sesiones")
        .select("fecha, hora, estado, resumen_ejecutivo, nota_coach, minuta_ajustada, coaches(nombre)")
        .eq("tipo", "consejo")
        .order("fecha", { ascending: true })
        .limit(80)
    : db
        .from("sesiones")
        .select("fecha, hora, estado, resumen_ejecutivo, nota_coach, minuta_ajustada, coaches(nombre)")
        .eq("tipo", "consejo")
        .eq("coach_id", usuario.id)
        .order("fecha", { ascending: true })
        .limit(30));

  const [{ data: sesiones }, material, { data: plantillasData }] = await Promise.all([
    consultaSesiones,
    buscarMaterial(ultima),
    db.from("plantillas").select("nombre, descripcion").eq("activo", true).order("creado_en", { ascending: false }).limit(30),
  ]);

  const alumnos = alumnosCatalogo;
  const plantillas = (plantillasData ?? []) as { nombre: string; descripcion: string | null }[];
  const idsSesiones = (sesiones ?? []).map((s) => s.id).filter(Boolean);

  const [{ data: hallazgos }, { data: compromisos }] = await Promise.all([
    idsSesiones.length
      ? db.from("hallazgos").select("sesion_id, titulo, detalle, cita").in("sesion_id", idsSesiones).limit(40)
      : Promise.resolve({ data: [] as { sesion_id: string; titulo: string; detalle: string | null; cita: string | null }[] }),
    idsSesiones.length
      ? db
          .from("compromisos")
          .select("sesion_id, texto, fecha, estado")
          .in("sesion_id", idsSesiones)
          .eq("estado", "abierto")
          .limit(30)
      : Promise.resolve({ data: [] as { sesion_id: string; texto: string; fecha: string | null; estado: string }[] }),
  ]);

  type Ajuste = { resumen?: string; hallazgos?: { titulo: string; detalle?: string; cita?: string }[] };
  const porSesion = new Map<string, { hallazgos: string[]; compromisos: string[] }>();
  for (const h of hallazgos ?? []) {
    const actual = porSesion.get(h.sesion_id) ?? { hallazgos: [], compromisos: [] };
    actual.hallazgos.push(`${h.titulo}${h.cita ? ` ("${h.cita.slice(0, 120)}")` : ""}`);
    porSesion.set(h.sesion_id, actual);
  }
  for (const c of compromisos ?? []) {
    const actual = porSesion.get(c.sesion_id) ?? { hallazgos: [], compromisos: [] };
    actual.compromisos.push(`${c.texto}${c.fecha ? ` (${c.fecha})` : ""}`);
    porSesion.set(c.sesion_id, actual);
  }

  const lineas: string[] = [
    `COACH: ${usuario.nombre} (${usuario.rol})`,
    "",
    "SUS ALUMNOS:",
    ...(alumnos ?? []).map((a) => {
      const coach = (a.coaches as unknown as { nombre?: string } | null)?.nombre;
      return `- ${a.nombre}${a.empresa ? ` · ${a.empresa}` : ""}${a.reto ? ` · proyecto: ${a.reto}` : ""}${
        coach ? ` · coach: ${coach}` : " · sin coach asignado"
      }`;
    }),
    "",
    alumnoId ? "SESIONES DE ESTE ALUMNO:" : "SESIONES RECIENTES:",
    ...(sesiones ?? []).map((s) => {
      const ajuste = (s.minuta_ajustada ?? null) as {
        resumen?: string;
        hallazgos?: { titulo: string; cita?: string }[];
      } | null;
      const extra = porSesion.get(s.id);
      const quien = (s.alumnos as unknown as { nombre?: string } | null)?.nombre ?? "sesión";
      const partes = [
        `- ${s.fecha} · ${quien}: ${recortar(ajuste?.resumen ?? s.resumen_ejecutivo ?? "sin resumen", 420)}`,
      ];

      const hallazgosSesion = ajuste?.hallazgos?.length
        ? ajuste.hallazgos.map((h) => `${h.titulo}${h.cita ? ` ("${h.cita.slice(0, 100)}")` : ""}`)
        : extra?.hallazgos ?? [];
      if (hallazgosSesion.length) partes.push(`  hallazgos: ${hallazgosSesion.slice(0, 3).join("; ")}`);
      if (extra?.compromisos.length) {
        partes.push(`  compromisos abiertos: ${extra.compromisos.slice(0, 3).join("; ")}`);
      }
      return partes.join("\n");
    }),
    "",
    "",
    "EQUIPO (cada alumno pertenece a uno de estos coaches):",
    ...((equipo ?? []).length
      ? (equipo ?? []).map((c) => {
          const cuantos = (alumnos ?? []).filter(
            (a) => (a.coaches as unknown as { nombre?: string } | null)?.nombre === c.nombre
          ).length;
          return `- ${c.nombre} (${c.rol}) · ${cuantos} alumnos`;
        })
      : ["(sin equipo cargado)"]),
    "",
    "TAREAS DE APLICACIÓN DEL PROGRAMA:",
    ...((tareasAplicacion ?? []).length
      ? (tareasAplicacion ?? []).map(
          (t) =>
            `- ${t.titulo}${t.asignatura ? ` · ${t.asignatura}` : ""}${t.mes ? ` · ${String(t.mes).slice(0, 10)}` : ""}`
        )
      : ["(sin tareas registradas)"]),
    "",
    "CONSEJOS AGENDADOS Y REALIZADOS (por fecha):",
    ...((consejos ?? []).length
      ? (consejos ?? []).map((c) => {
          const ajuste = (c.minuta_ajustada ?? null) as { resumen?: string } | null;
          const quien = (c.coaches as unknown as { nombre?: string } | null)?.nombre ?? "sin coach";
          const resumen = ajuste?.resumen || c.resumen_ejecutivo;
          return `- ${c.fecha}${c.hora ? ` ${String(c.hora).slice(0, 5)}` : ""} · ${quien} · ${
            c.estado === "realizada" ? "realizado" : "agendado"
          }${resumen ? `: ${recortar(resumen, 320)}` : " (sin resumen todavía)"}`;
        })
      : ["(sin consejos registrados)"]),
    "",
    "PLANTILLAS Y FORMATOS DISPONIBLES (los cargó la coordinación):",
    ...(plantillas.length
      ? plantillas.map((p) => `- ${p.nombre}${p.descripcion ? `: ${recortar(p.descripcion, 180)}` : ""}`)
      : ["(sin plantillas cargadas)"]),
    "",
    "ÍNDICE DE MATERIAL DE LA FIRMA (lo que existe, aunque no se haya recuperado):",
    ...((materialIndice ?? []).length
      ? (materialIndice ?? []).map((m) => `- [${m.tipo}] ${m.titulo}`)
      : ["(sin material cargado)"]),
    "",
    "MATERIAL DE LA FIRMA (fragmentos relevantes):",
    ...(material.length
      ? material.map((m) => `- [${m.tipo}] ${m.titulo}: ${recortar(m.fragmento, 1100)}`)
      : ["(sin resultados para esta pregunta)"]),
  ];

  // Documentos y notas del coach: del alumno o del Consejo.
  const anexos = await buscarAnexos(
    ultima,
    usuario.rol === "admin" ? null : usuario.id,
    alumnoEfectivo,
    5
  );
  if (anexos.length) {
    lineas.push("", "DOCUMENTOS Y NOTAS DEL COACH (fragmentos relevantes):");
    for (const a of anexos) {
      lineas.push(`— ${a.nombre}:`);
      lineas.push(recortar(a.fragmento, 900));
      lineas.push("");
    }
  }

  // Juntas técnicas: las del coach; coordinación busca en todas.
  const juntas = await buscarJuntas(ultima, usuario.rol === "admin" ? null : usuario.id, 4);
  if (juntas.length) {
    lineas.push("", "JUNTAS TÉCNICAS (fragmentos relevantes):");
    for (const j of juntas) {
      lineas.push(`— ${j.titulo} (junta del ${j.fecha}):`);
      lineas.push(recortar(j.fragmento, 800));
      lineas.push("");
    }
  }

  // Si el coach pide actualizar una sesión concreta, se detecta aquí mismo.
  const mencion = fechaMencionada(ultima);
  const sesionMencionada = mencion
    ? (sesiones ?? []).find((ses) => coincideFecha(String(ses.fecha), mencion))
    : null;
  const quiereActualizar = /(actualiza|corrige|modifica|ajusta|cambia)/.test(
    ultima.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  );
  const ajusteDirecto = quiereActualizar && sesionMencionada?.id ? String(sesionMencionada.id) : null;

  let tareasParaMarcar: string[] = [];

  // Memoria: la conversación previa, de este alumno o del chat general.
  const consultaHistorial = alumnoId
    ? db.from("chat_mensajes").select("rol, texto").eq("alumno_id", alumnoId)
    : db.from("chat_mensajes").select("rol, texto").eq("coach_id", usuario.id).is("alumno_id", null);

  const { data: previos } = await consultaHistorial
    .order("creado_en", { ascending: false })
    .limit(8);

  if (previos?.length) {
    lineas.push("", "CONVERSACIÓN PREVIA (lo más reciente al final):");
    for (const m of [...previos].reverse()) {
      lineas.push(`${m.rol === "user" ? "Coach" : "Agente"}: ${recortar(m.texto, 500)}`);
    }
  }

  if (alumnoId) {
    const { data: ultimaSesion } = await db
      .from("sesiones")
      .select("id, fecha")
      .eq("alumno_id", alumnoId)
      .eq("estado", "realizada")
      .order("fecha", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (ultimaSesion) {
      lineas.push("", `SESIÓN MÁS RECIENTE DEL ALUMNO: ${ultimaSesion.fecha} (id ${ultimaSesion.id})`);
    }

    if (sesionMencionada?.id) {
      lineas.push(
        "",
        `EL COACH MENCIONA LA SESIÓN DEL ${sesionMencionada.fecha} (id ${sesionMencionada.id}). Si pide corregirla, es esa.`
      );
    }

    const fragmentos = await fragmentosDeTranscripcion(alumnoEfectivo, ultima, 4);
    if (fragmentos.length) {
      lineas.push("", "FRAGMENTOS TEXTUALES DE LAS TRANSCRIPCIONES:");
      for (const f of fragmentos) {
        lineas.push(`— Sesión del ${f.fecha}:`);
        lineas.push(f.texto);
        lineas.push("");
      }
    }

    const tareas = await tareasConCobertura(alumnoId);
    if (tareas.length) {
      lineas.push("", "TAREAS DE APLICACIÓN (id: título — estado):");
      for (const t of tareas.slice(0, 20)) {
        lineas.push(`- ${t.id}: ${t.titulo} — ${t.abordada ? "marcada" : "pendiente"}`);
      }
      tareasParaMarcar = tareasQueSeHicieron(ultima, tareas).filter(
        (id) => !tareas.find((t) => t.id === id)?.abordada
      );
    }

  }

  // Guarda el mensaje del coach (si la tabla existe).
  try {
    await db.from("chat_mensajes").insert({
      coach_id: usuario.id,
      alumno_id: alumnoId,
      rol: "user",
      texto: ultima.slice(0, 4000),
    });
  } catch {
    /* sin memoria disponible */
  }

  const r = await fetch(URL_CHAT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: modeloChat(),
      temperature: 0.3,
      stream: true,
      messages: [
        { role: "system", content: SISTEMA },
        { role: "system", content: `CONTEXTO ACTUAL:\n${lineas.join("\n")}` },
        ...mensajes.map((m) => ({ role: m.rol, content: m.texto })),
      ],
    }),
  });

  if (!r.ok || !r.body) {
    const detalle = await r.text().catch(() => "");
    console.error("[chat] el proveedor respondió", r.status, detalle.slice(0, 300));

    const mensaje =
      r.status === 401
        ? "La llave de inteligencia artificial venció. La coordinación debe renovarla."
        : r.status === 429
          ? /quota|insufficient/i.test(detalle)
            ? "La cuenta de inteligencia artificial se quedó sin saldo. Avisa a la coordinación."
            : "El servicio de inteligencia artificial está saturado. Intenta en un minuto."
          : `El agente no respondió (código ${r.status}). Intenta de nuevo.`;

    return NextResponse.json({ error: mensaje }, { status: 502 });
  }

  const lector = r.body.getReader();
  const decodificador = new TextDecoder();
  const codificador = new TextEncoder();
  let pendiente = "";

  const flujo = new ReadableStream({
    async start(control) {
      let completo = "";
      try {
        for (;;) {
          const { done, value } = await lector.read();
          if (done) break;
          pendiente += decodificador.decode(value, { stream: true });
          const partes = pendiente.split("\n\n");
          pendiente = partes.pop() || "";

          for (const parte of partes) {
            const linea = parte.split("\n").find((l) => l.startsWith("data: "));
            if (!linea) continue;
            const dato = linea.slice(6).trim();
            if (dato === "[DONE]") {
              if (ajusteDirecto) {
                control.enqueue(codificador.encode(`\n[[ACCION:minuta:${ajusteDirecto}]]`));
              }

              if (tareasParaMarcar.length) {
                control.enqueue(
                  codificador.encode(
                    `\n${tareasParaMarcar.map((id) => `[[TAREA:${id}]]`).join("\n")}`
                  )
                );
              }
              control.close();
              return;
            }
            try {
              const j = JSON.parse(dato) as { choices?: { delta?: { content?: string } }[] };
              const trozo = j.choices?.[0]?.delta?.content;
              if (trozo) {
                completo += trozo;
                control.enqueue(codificador.encode(trozo));
              }
            } catch {
              /* fragmento incompleto: se ignora */
            }
          }
        }
        control.close();
      } catch {
        control.close();
      } finally {
        const limpio = completo.replace(/\[\[ACCION:[a-z]+\]\]/gi, "").trim();

        if (limpio) {
          try {
            await db.from("chat_mensajes").insert({
              coach_id: usuario.id,
              alumno_id: alumnoId,
              rol: "assistant",
              texto: limpio.slice(0, 8000),
            });
          } catch {
            /* sin memoria disponible */
          }
        }

      }
    },
    cancel() {
      void lector.cancel();
    },
  });

  return new Response(flujo, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
