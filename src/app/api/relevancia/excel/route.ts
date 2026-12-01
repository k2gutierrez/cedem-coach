import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { db } from "@/lib/supabase";
import { usuarioActual } from "@/lib/sesion";
import { calcular, consejosDeRonda, respuestasDeConsejo, rondaPorId } from "@/lib/relevancia";

export const maxDuration = 30;

/** Nombre de pestaña válido: sin caracteres que Excel rechaza y máximo 31. */
function hoja(nombre: string, usados: Set<string>) {
  let base = nombre.replace(/[\\/*?:[\]]/g, "").slice(0, 31) || "Consejo";
  let salida = base;
  let i = 2;
  while (usados.has(salida)) {
    salida = `${base.slice(0, 28)} ${i}`;
    i += 1;
  }
  usados.add(salida);
  return salida;
}

export async function GET(req: Request) {
  const usuario = await usuarioActual();
  if (!usuario || usuario.rol !== "admin") {
    return NextResponse.json({ error: "Solo la coordinación exporta." }, { status: 403 });
  }

  const url = new URL(req.url);
  const rondaId = url.searchParams.get("ronda") || "";
  const detalle = url.searchParams.get("modo") === "detalle";

  const ronda = await rondaPorId(rondaId);
  if (!ronda) return NextResponse.json({ error: "Esa ronda no existe." }, { status: 404 });

  const libro = new ExcelJS.Workbook();
  libro.creator = "CEDEM";
  libro.created = new Date();

  const consejos = await consejosDeRonda(ronda.id);

  if (detalle) {
    const usados = new Set<string>();

    for (const consejo of consejos) {
      const respuestas = await respuestasDeConsejo(consejo.id);
      const alumnos = consejo.alumnos ?? [];

      // 1) Lo que calificó cada quien
      const hojaVotos = libro.addWorksheet(hoja(consejo.nombre, usados));

      hojaVotos.addRow([consejo.nombre]);
      hojaVotos.addRow([`Coach: ${consejo.coach_nombre ?? ""}`, "", `Periodo: ${ronda.periodo}`]);
      hojaVotos.addRow([]);

      const encabezado = ["Quien califica", ...alumnos.map((a) => a.nombre), "¿Contestó?"];
      const fila = hojaVotos.addRow(encabezado);
      fila.font = { bold: true };

      const coach = respuestas.find((r) => r.rol === "coach");
      const asistencia = coach?.asistencia ?? {};

      for (const alumno of alumnos) {
        const email = alumno.email.toLowerCase();
        const resp = respuestas.find((r) => r.evaluador_email.toLowerCase() === email);
        const fila_alumno = alumnos.map((otro) => {
          const otroEmail = otro.email.toLowerCase();
          if (otroEmail === email) return "—";
          if (!resp) return 80; // no contestó: 80 a todos
          const valor = resp.votos[otroEmail];
          return typeof valor === "number" ? valor : 80;
        });
        hojaVotos.addRow([alumno.nombre, ...fila_alumno, resp ? "Sí" : "No (cuenta como 80)"]);
      }

      const filaCoach = alumnos.map((otro) => {
        const valor = coach?.votos?.[otro.email.toLowerCase()];
        return typeof valor === "number" ? valor : coach ? 80 : "—";
      });
      hojaVotos.addRow([`Coach: ${consejo.coach_nombre ?? ""}`, ...filaCoach, coach ? "Sí" : "No"]);

      hojaVotos.addRow([]);
      const filaAsist = ["Asistencia", ...alumnos.map((a) => (asistencia[a.email.toLowerCase()] === false ? "AUSENTE" : "presente"))];
      hojaVotos.addRow(filaAsist);

      hojaVotos.columns.forEach((col, i) => {
        col.width = i === 0 ? 28 : 18;
      });
      hojaVotos.getRow(1).font = { bold: true, size: 14 };

      // 2) La calificación final de ese Consejo
      const hojaFinal = libro.addWorksheet(hoja(`${consejo.nombre} final`, usados));
      hojaFinal.addRow(["Alumno", "Compañeros (40%)", "Coach (60%)", "Final", "Ausente"]);
      hojaFinal.getRow(1).font = { bold: true };
      for (const filaResultado of calcular(consejo, respuestas)) {
        hojaFinal.addRow([
          filaResultado.nombre,
          filaResultado.promedio ?? "—",
          filaResultado.notaCoach ?? "—",
          filaResultado.final ?? "—",
          filaResultado.ausente ? "Sí" : "No",
        ]);
      }
      hojaFinal.columns.forEach((col) => {
        col.width = 20;
      });
    }

    const buffer = await libro.xlsx.writeBuffer();
    return new NextResponse(buffer as ArrayBuffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="relevancia-detalle-${ronda.periodo}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  }

  // Concentrado: el que ya existía
  const hojaGeneral = libro.addWorksheet("Concentrado");
  hojaGeneral.columns = [
    { header: "Periodo", key: "periodo", width: 12 },
    { header: "Consejo", key: "consejo", width: 22 },
    { header: "Coach", key: "coach", width: 28 },
    { header: "Alumno", key: "alumno", width: 32 },
    { header: "Compañeros (40%)", key: "companeros", width: 18 },
    { header: "Coach (60%)", key: "nota", width: 14 },
    { header: "Final", key: "final", width: 10 },
    { header: "Ausente", key: "ausente", width: 10 },
    { header: "Contestó", key: "contesto", width: 10 },
  ];
  hojaGeneral.getRow(1).font = { bold: true };

  for (const consejo of consejos) {
    const respuestas = await respuestasDeConsejo(consejo.id);
    for (const fila of calcular(consejo, respuestas)) {
      hojaGeneral.addRow({
        periodo: ronda.periodo,
        consejo: consejo.nombre,
        coach: consejo.coach_nombre ?? "",
        alumno: fila.nombre,
        companeros: fila.promedio,
        nota: fila.notaCoach,
        final: fila.final,
        ausente: fila.ausente ? "Sí" : "No",
        contesto: fila.contesto ? "Sí" : "No",
      });
    }
  }

  const buffer = await libro.xlsx.writeBuffer();
  return new NextResponse(buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="relevancia-${ronda.periodo}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
