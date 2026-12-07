import { NextResponse } from "next/server";
import { db } from "@/lib/supabase";
import { usuarioActual } from "@/lib/sesion";
import { fichaCortaDOCX, minutaDOCX, minutaPDF, presentacionPPTX } from "@/lib/documentos";

const FORMATOS = ["minuta", "minuta-word", "ficha", "presentacion"] as const;
type Formato = (typeof FORMATOS)[number];

function hoyISO() {
  return new Date().toISOString().slice(0, 10);
}

async function tareasDeSesion(sesionId: string) {
  const { data } = await db
    .from("tarea_sesion")
    .select("abordada, tareas(titulo)")
    .eq("sesion_id", sesionId);

  return ((data ?? []) as unknown as { abordada: boolean; tareas: { titulo: string } | null }[]).map((t) => ({
    titulo: t.tareas?.titulo ?? "Tarea",
    abordada: t.abordada,
  }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; formato: string }> }) {
  const usuario = await usuarioActual();
  if (!usuario) return NextResponse.json({ error: "sin_sesion" }, { status: 401 });

  const { id, formato } = await params;
  if (!FORMATOS.includes(formato as Formato)) {
    return NextResponse.json({ error: "formato_no_valido" }, { status: 400 });
  }

  const CAMPOS =
    "id, fecha, titulo, tipo, coach_id, alumno_id, resumen_ejecutivo, conclusiones, asistentes, participantes, temas_abiertos, riesgos, nota_coach, minuta_ajustada, alumnos(id, nombre, empresa, cargo, reto)";

  // Si la columna de asistentes todavía no está en la base, se pide sin ella.
  let { data: sesion } = await db.from("sesiones").select(CAMPOS).eq("id", id).maybeSingle();
  if (!sesion) {
    const sinAsistentes = await db
      .from("sesiones")
      .select(CAMPOS.replace("asistentes, ", "").replace("participantes, ", "").replace("temas_abiertos, ", "").replace("riesgos, ", ""))
      .eq("id", id)
      .maybeSingle();
    sesion = sinAsistentes.data as typeof sesion;
  }

  if (!sesion) return NextResponse.json({ error: "no_existe" }, { status: 404 });
  if (usuario.rol !== "admin" && sesion.coach_id !== usuario.id) {
    return NextResponse.json({ error: "sin_permiso" }, { status: 403 });
  }

  const alumno = sesion.alumnos as unknown as {
    id: string;
    nombre: string;
    empresa: string | null;
    cargo: string | null;
    reto: string | null;
  } | null;

  type Ajustada = {
    resumen?: string;
    nota?: string;
    hallazgos?: { titulo: string; detalle: string; cita?: string }[];
    compromisos?: { texto: string; responsable?: string; fecha?: string | null }[];
  };
  const ajustada = (sesion.minuta_ajustada ?? null) as Ajustada | null;

  const esConsejo = sesion.tipo === "consejo";
  const base = {
    fecha: sesion.fecha,
    titulo: sesion.titulo && sesion.titulo !== "Consejo" ? sesion.titulo : null,
    tipo: sesion.tipo ?? null,
    resumen_ejecutivo: ajustada?.resumen ?? sesion.resumen_ejecutivo,
    conclusiones: (sesion as { conclusiones?: string | null }).conclusiones ?? null,
    asistentes: ((sesion as { asistentes?: string[] | null }).asistentes ?? null),
    participantes: ((sesion as { participantes?: { nombre: string; empresa?: string }[] | null }).participantes ?? null),
    temas_abiertos: ((sesion as { temas_abiertos?: string[] | null }).temas_abiertos ?? null),
    riesgos: ((sesion as { riesgos?: string[] | null }).riesgos ?? null),
    nota_coach: ajustada?.nota ?? sesion.nota_coach,
  };

  // La minuta lleva al coach dueño de la sesión, aunque la genere un admin.
  const { data: dueno } = await db
    .from("coaches")
    .select("nombre, email")
    .eq("id", sesion.coach_id)
    .maybeSingle();
  const coach = dueno ?? { nombre: usuario.nombre, email: usuario.email };

  const persona = alumno ?? { nombre: esConsejo ? "Consejo CEDEM" : "Sesión sin alumno" };
  const slug = (alumno?.nombre || (esConsejo ? "consejo" : "sesion")).toLowerCase().replace(/[^a-z0-9]+/g, "-");

  if (formato === "minuta" || formato === "minuta-word") {
    const [{ data: hallazgos }, { data: compromisos }, tareas] = await Promise.all([
      db.from("hallazgos").select("persona, titulo, detalle, seguimiento, cita").eq("sesion_id", id).then(async (r) =>
        r.error
          ? db.from("hallazgos").select("titulo, detalle, seguimiento, cita").eq("sesion_id", id)
          : r
      ),
      db.from("compromisos").select("texto, responsable, fecha").eq("sesion_id", id),
      tareasDeSesion(id),
    ]);

    if (formato === "minuta-word") {
      const docx = await minutaDOCX({
        alumno: persona,
        sesion: base,
        coach,
        hallazgos: ajustada?.hallazgos ?? hallazgos ?? [],
        compromisos: ajustada?.compromisos ?? compromisos ?? [],
        tareas,
      });
      return new NextResponse(new Uint8Array(docx), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition": `attachment; filename="${slug}-minuta-${sesion.fecha}.docx"`,
        },
      });
    }

    const pdf = await minutaPDF({
      alumno: persona,
      sesion: base,
      coach,
      hallazgos: ajustada?.hallazgos ?? hallazgos ?? [],
      compromisos: ajustada?.compromisos ?? compromisos ?? [],
      tareas,
    });

    return new NextResponse(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${slug}-minuta-${sesion.fecha}.pdf"`,
      },
    });
  }

  if (formato === "ficha") {
    if (!alumno) return NextResponse.json({ error: "sesion_sin_alumno" }, { status: 400 });

    const [{ data: sesiones }, { data: compromisos }, tareas] = await Promise.all([
      db
        .from("sesiones")
        .select("fecha, resumen_ejecutivo, nota_coach, estado")
        .eq("alumno_id", alumno.id)
        .order("fecha", { ascending: false })
        .limit(10),
      db
        .from("compromisos")
        .select("texto, fecha, estado")
        .eq("alumno_id", alumno.id)
        .order("creado_en", { ascending: false })
        .limit(20),
      (async () => {
        const { data: t } = await db
          .from("tareas")
          .select("id, titulo")
          .order("creado_en", { ascending: false })
          .limit(30);
        const { data: c } = await db
          .from("tarea_sesion")
          .select("tarea_id, abordada, sesiones!inner(alumno_id)")
          .eq("sesiones.alumno_id", alumno.id);
        const hechas = new Set(
          ((c ?? []) as unknown as { tarea_id: string; abordada: boolean }[]).filter((x) => x.abordada).map((x) => x.tarea_id)
        );
        return (t ?? []).map((x) => ({ titulo: x.titulo, abordada: hechas.has(x.id) }));
      })(),
    ]);

    const docx = await fichaCortaDOCX({
      alumno,
      coach,
      sesiones: sesiones ?? [],
      compromisos: compromisos ?? [],
      tareas,
    });

    return new NextResponse(new Uint8Array(docx), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${slug}-ficha-${hoyISO()}.docx"`,
      },
    });
  }

  // Presentación de junta técnica: de un alumno o de todo el grupo.
  const alcance = new URL(_req.url).searchParams.get("alcance") === "alumno" ? "alumno" : "grupo";

  let consulta = db
    .from("sesiones")
    .select("id, fecha, resumen_ejecutivo, nota_coach, minuta_ajustada, estado, alumno_id, alumnos(nombre, empresa, cargo, reto)")
    .order("fecha", { ascending: false })
    .limit(5);

  if (alcance === "alumno") {
    if (!alumno) return NextResponse.json({ error: "sesion_sin_alumno" }, { status: 400 });
    consulta = consulta.eq("alumno_id", alumno.id).eq("estado", "realizada");
  } else {
    consulta = consulta.eq("coach_id", sesion.coach_id);
  }

  const { data: recientes } = await consulta;

  type Ajuste = { resumen?: string; hallazgos?: { titulo: string; detalle: string; cita?: string }[] };

  const casos = [];
  for (const s of recientes ?? []) {
    const ajuste = (s.minuta_ajustada ?? null) as Ajuste | null;

    const { data: hs } =
      ajuste?.hallazgos?.length
        ? { data: ajuste.hallazgos }
        : await db.from("hallazgos").select("titulo, detalle, cita").eq("sesion_id", s.id).limit(4);

    const persona =
      (s.alumnos as unknown as { nombre: string; empresa: string | null; cargo: string | null; reto: string | null }) ??
      { nombre: "Alumno" };

    casos.push({
      alumno: persona,
      sesion: {
        fecha: s.fecha,
        resumen_ejecutivo: ajuste?.resumen ?? s.resumen_ejecutivo,
        nota_coach: s.nota_coach,
      },
      hallazgos: hs ?? [],
    });
  }

  const pptx = await presentacionPPTX({
    coach,
    casos,
    titulo: alcance === "alumno" ? "Junta técnica · caso" : "Junta técnica",
    subtitulo:
      alcance === "alumno"
        ? `${alumno?.nombre ?? "Alumno"} · ${coach.nombre}`
        : `Casos del grupo · ${coach.nombre}`,
  });

  return new NextResponse(new Uint8Array(pptx), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "Content-Disposition": `attachment; filename="cedem-junta-${alcance === "alumno" ? slug : "grupo"}-${hoyISO()}.pptx"`,
    },
  });
}
