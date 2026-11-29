import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { db } from "@/lib/supabase";
import { usuarioActual } from "@/lib/sesion";
import { calcular, consejosDeRonda, respuestasDeConsejo, rondaPorId } from "@/lib/relevancia";

export const maxDuration = 30;

export async function GET(req: Request) {
  const usuario = await usuarioActual();
  if (!usuario || usuario.rol !== "admin") {
    return NextResponse.json({ error: "Solo la coordinación exporta." }, { status: 403 });
  }

  const rondaId = new URL(req.url).searchParams.get("ronda") || "";
  const ronda = await rondaPorId(rondaId);
  if (!ronda) return NextResponse.json({ error: "Esa ronda no existe." }, { status: 404 });

  const libro = new ExcelJS.Workbook();
  libro.creator = "CEDEM";
  libro.created = new Date();
  const hoja = libro.addWorksheet("Relevancia");

  hoja.columns = [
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
  hoja.getRow(1).font = { bold: true };

  for (const consejo of await consejosDeRonda(ronda.id)) {
    const respuestas = await respuestasDeConsejo(consejo.id);
    for (const fila of calcular(consejo, respuestas)) {
      hoja.addRow({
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
