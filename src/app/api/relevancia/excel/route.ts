import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { db } from "@/lib/supabase";
import { usuarioActual } from "@/lib/sesion";
import { calcular, consejosDeRonda, respuestasDeConsejo, rondaPorId, votoEfectivo } from "@/lib/relevancia";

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
  const modo = url.searchParams.get("modo") || "concentrado";
  const detalle = modo === "detalle";
  const ligas = modo === "ligas";

  // Dominio público real de la app, para armar las ligas completas.
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || url.host;
  const protocolo = req.headers.get("x-forwarded-proto") || url.protocol.replace(":", "") || "https";
  const base = `${protocolo}://${host}`;

  const ronda = await rondaPorId(rondaId);
  if (!ronda) return NextResponse.json({ error: "Esa ronda no existe." }, { status: 404 });

  const libro = new ExcelJS.Workbook();
  libro.creator = "CEDEM";
  libro.created = new Date();

  const consejos = await consejosDeRonda(ronda.id);

  if (ligas) {
    const hojaGuia = libro.addWorksheet("Cómo usar");
    hojaGuia.columns = [{ key: "texto", width: 105 }];
    hojaGuia.addRow([`Ligas de la Evaluación de Relevancia · ${ronda.nombre}`]);
    hojaGuia.getRow(1).font = { bold: true, size: 14 };
    hojaGuia.addRow([]);
    for (const linea of [
      "Cada Consejo tiene dos ligas: una para el coach y otra para sus alumnos.",
      "Estas ligas son de esta ronda. Cuando se cree la del mes siguiente, serán nuevas.",
      "Orden: 1) el coach abre su liga y guarda la asistencia; 2) los alumnos contestan; 3) el coach califica; 4) coordinación cierra el Consejo.",
    ]) {
      hojaGuia.addRow([linea]);
    }

    const hoja = libro.addWorksheet("Ligas");
    hoja.columns = [
      { header: "Periodo", key: "periodo", width: 22 },
      { header: "Consejo", key: "consejo", width: 20 },
      { header: "Coach", key: "coach", width: 32 },
      { header: "Correo del coach", key: "correo", width: 34 },
      { header: "Liga del coach", key: "ligaCoach", width: 74 },
      { header: "Liga de los alumnos", key: "ligaAlumnos", width: 74 },
    ];
    hoja.getRow(1).font = { bold: true };

    for (const consejo of consejos) {
      const ligaCoach = `${base}/relevancia/coach/${consejo.token}`;
      const ligaAlumno = `${base}/relevancia/${consejo.token}`;
      const fila = hoja.addRow({
        periodo: ronda.nombre,
        consejo: consejo.nombre,
        coach: consejo.coach_nombre ?? "",
        correo: consejo.coach_email,
        ligaCoach: { text: ligaCoach, hyperlink: ligaCoach },
        ligaAlumnos: { text: ligaAlumno, hyperlink: ligaAlumno },
      });
      fila.getCell("ligaCoach").font = { color: { argb: "FF0E63A6" }, underline: true };
      fila.getCell("ligaAlumnos").font = { color: { argb: "FF0E63A6" }, underline: true };
    }

    const bufferLigas = await libro.xlsx.writeBuffer();
    return new NextResponse(bufferLigas as ArrayBuffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="ligas-${ronda.periodo}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  }

  if (detalle) {
    const usados = new Set<string>();

    // Primera pestaña: índice, para que se vea que hay una hoja por Consejo.
    const indice = libro.addWorksheet("Índice");
    indice.columns = [{ key: "a", width: 26 }, { key: "b", width: 30 }, { key: "c", width: 70 }];
    indice.addRow([`Detalle por Consejo · ${ronda.nombre}`]).font = { bold: true, size: 14 };
    indice.addRow([]);
    indice.addRow([
      "Este archivo tiene una pestaña por cada Consejo, más una con su calificación final.",
    ]).font = { italic: true };
    indice.addRow(["Las pestañas están abajo, en la barra del libro. Cada Consejo tiene dos: los votos y la final."]);
    indice.addRow([]);
    const cabecera = indice.addRow(["Consejo", "Coach", "Pestañas de este Consejo"]);
    cabecera.font = { bold: true };

    for (const consejo of consejos) {
      const respuestas = await respuestasDeConsejo(consejo.id);
      const alumnos = consejo.alumnos ?? [];

      // 1) Lo que calificó cada quien
      const hojaVotos = libro.addWorksheet(hoja(consejo.nombre, usados));

      hojaVotos.addRow([consejo.nombre]);
      hojaVotos.addRow([`Coach: ${consejo.coach_nombre ?? ""}`, "", `Periodo: ${ronda.nombre}`]);
      hojaVotos.addRow([]);

      const encabezado = [
        "Quien califica",
        ...alumnos.map((a) => a.nombre),
        "Eligió como más relevante",
        "Eligió como menos relevante",
        "¿Contestó?",
      ];
      const fila = hojaVotos.addRow(encabezado);
      fila.font = { bold: true };

      const coach = respuestas.find((r) => r.rol === "coach");
      const asistencia = coach?.asistencia ?? {};
      const hayAusente = alumnos.some((a) => asistencia[a.email.toLowerCase()] === false);

      // Marca el 60 que cuenta como 80 cuando hubo ausente.
      const celda = (valor: number | undefined, esPropia: boolean) => {
        if (esPropia) return "—";
        if (typeof valor !== "number") return 80;
        if (hayAusente && valor === 60) return "60 *";
        return valor;
      };

      const elegidos = (votos: Record<string, number> | undefined) => {
        const lista = Object.entries(votos ?? {});
        const mas = lista.find(([, v]) => v === 100);
        const menos = lista.find(([, v]) => v === 60);
        const nombreDe = (email: string) =>
          alumnos.find((a) => a.email.toLowerCase() === email.toLowerCase())?.nombre ?? email;
        return {
          mas: mas ? nombreDe(mas[0]) : "—",
          menos: menos ? nombreDe(menos[0]) : "—",
        };
      };

      for (const alumno of alumnos) {
        const email = alumno.email.toLowerCase();
        const resp = respuestas.find((r) => r.evaluador_email.toLowerCase() === email);
        const filaAlumno = alumnos.map((otro) =>
          celda(resp?.votos?.[otro.email.toLowerCase()], otro.email.toLowerCase() === email)
        );
        const quien = elegidos(resp?.votos);
        hojaVotos.addRow([
          alumno.nombre,
          ...filaAlumno,
          resp ? quien.mas : "—",
          resp ? quien.menos : "—",
          resp ? "Sí" : "No (cuenta como 80)",
        ]);
      }

      const filaCoach = alumnos.map((otro) => celda(coach?.votos?.[otro.email.toLowerCase()], false));
      const quienCoach = elegidos(coach?.votos);
      hojaVotos.addRow([
        `Coach: ${consejo.coach_nombre ?? ""}`,
        ...filaCoach,
        coach ? quienCoach.mas : "—",
        coach ? quienCoach.menos : "—",
        coach ? "Sí" : "No",
      ]);

      hojaVotos.addRow([]);
      if (hayAusente) {
        hojaVotos.addRow([
          "Hubo ausente en este Consejo: el 60 de un presente cuenta como 80 (marcado con *). El ausente tiene 60.",
        ]).font = { italic: true, color: { argb: "FF8A5300" } };
      }
      const filaAsist = ["Asistencia", ...alumnos.map((a) => (asistencia[a.email.toLowerCase()] === false ? "AUSENTE" : "presente"))];
      hojaVotos.addRow(filaAsist);

      hojaVotos.columns.forEach((col, i) => {
        col.width = i === 0 ? 28 : 16;
      });
      hojaVotos.getColumn(alumnos.length + 2).width = 30;
      hojaVotos.getColumn(alumnos.length + 3).width = 30;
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

      indice.addRow([consejo.nombre, consejo.coach_nombre ?? "", `${hojaVotos.name}  ·  ${hojaFinal.name}`]);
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
