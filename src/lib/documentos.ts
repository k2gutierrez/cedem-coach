import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { Document, Packer, Paragraph, TextRun, HeadingLevel, ImageRun, Table, TableRow, TableCell, WidthType, ShadingType } from "docx";
import PptxGenJS from "pptxgenjs";
import { LOGO_MIEEF } from "./logo";

export type Persona = { nombre: string; empresa?: string | null; cargo?: string | null; reto?: string | null };
/** Une asistentes con la empresa que trajo el análisis, sin repetir nombres. */
export function asistentesConEmpresa(sesion: {
  asistentes?: string[] | null;
  participantes?: { nombre: string; empresa?: string }[] | null;
}): string[] {
  const sinAcentos = (t: string) =>
    t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z ]/g, " ").trim();

  const empresas = new Map<string, string>();
  for (const p of sesion.participantes ?? []) {
    if (p.empresa) empresas.set(sinAcentos(p.nombre), p.empresa);
  }

  return (sesion.asistentes ?? []).map((nombre) => {
    const dicho = sinAcentos(nombre);
    const primero = dicho.split(" ")[0];
    const encontrado =
      empresas.get(dicho) ??
      [...empresas.entries()].find(([oficial]) => oficial.split(" ")[0] === primero)?.[1];
    return encontrado ? `${nombre} (${encontrado})` : nombre;
  });
}

export type SesionDoc = {
  fecha: string;
  titulo?: string | null;
  tipo?: string | null;
  asistentes?: string[] | null;
  participantes?: { nombre: string; empresa?: string }[] | null;
  temas_abiertos?: string[] | null;
  riesgos?: string[] | null;
  resumen_ejecutivo?: string | null;
  conclusiones?: string | null;
  nota_coach?: string | null;
  transcripcion?: string | null;
};
export type Hallazgo = {
  persona?: string | null;
  titulo: string;
  detalle?: string | null;
  seguimiento?: string | null;
  cita?: string | null;
};
export type Compromiso = { texto: string; responsable?: string | null; fecha?: string | null };
export type Coach = { nombre: string; email: string };


/** WinAnsi no soporta varios signos que el modelo usa; se normalizan. */
function aWinAnsi(t: string): string {
  return String(t)
    .replace(/[\u2212\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2192\u21D2]/g, "->")
    .replace(/\u2026/g, "...")
    .replace(/[\u00A0\u202F]/g, " ")
    .replace(/[^\x00-\xFF]/g, "");
}

const AZUL = rgb(0.043, 0.184, 0.42);
const CIAN = rgb(0.055, 0.604, 0.839);
const GRIS = rgb(0.33, 0.38, 0.48);
const NEGRO = rgb(0.09, 0.13, 0.18);


/** No repite la fecha si el texto ya la menciona. */
function conFecha(texto: string, fecha?: string | null): string {
  if (!fecha) return texto;
  if (/(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|antes del|antes de|para el)/i.test(texto)) {
    return texto;
  }
  return `${texto} — ${fechaBonita(fecha)}`;
}

function fechaBonita(iso: string) {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(a, m - 1, d).toLocaleDateString("es-MX", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/* ------------------------------------------------------------------ */
/* Minuta en PDF                                                       */
/* ------------------------------------------------------------------ */

export async function minutaPDF({
  alumno,
  sesion,
  coach,
  hallazgos,
  compromisos,
  tareas = [],
}: {
  alumno: Persona;
  sesion: SesionDoc;
  coach: Coach;
  hallazgos: Hallazgo[];
  compromisos: Compromiso[];
  tareas?: { titulo: string; abordada: boolean }[];
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);

  const ANCHO = 595.28;
  const ALTO = 841.89;
  const MARGEN = 56;
  const UTIL = ANCHO - MARGEN * 2;

  let pagina = pdf.addPage([ANCHO, ALTO]);
  let y = ALTO - MARGEN;

  const nuevaPagina = () => {
    pagina = pdf.addPage([ANCHO, ALTO]);
    y = ALTO - MARGEN;
  };

  const asegurar = (alto: number) => {
    if (y - alto < MARGEN) nuevaPagina();
  };

  const texto = (
    cadena: string,
    opciones: { size?: number; font?: typeof normal; color?: typeof NEGRO; salto?: number } = {}
  ) => {
    const size = opciones.size ?? 10.5;
    const font = opciones.font ?? normal;
    const salto = opciones.salto ?? size * 1.45;
    const palabras = aWinAnsi(String(cadena || "")).split(/\s+/);
    let linea = "";

    for (const palabra of palabras) {
      const prueba = linea ? `${linea} ${palabra}` : palabra;
      if (font.widthOfTextAtSize(prueba, size) > UTIL && linea) {
        asegurar(salto);
        pagina.drawText(linea, { x: MARGEN, y, size, font, color: opciones.color ?? NEGRO });
        y -= salto;
        linea = palabra;
      } else {
        linea = prueba;
      }
    }
    if (linea) {
      asegurar(salto);
      pagina.drawText(linea, { x: MARGEN, y, size, font, color: opciones.color ?? NEGRO });
      y -= salto;
    }
  };

  // Encabezado con el logotipo de CEDEM
  pagina.drawRectangle({ x: 0, y: ALTO - 84, width: ANCHO, height: 84, color: AZUL });

  const logo = await pdf.embedPng(Buffer.from(LOGO_MIEEF, "base64"));
  const altoLogo = 30;
  const anchoLogo = (logo.width / logo.height) * altoLogo;
  pagina.drawRectangle({
    x: MARGEN - 8,
    y: ALTO - 58,
    width: anchoLogo + 16,
    height: altoLogo + 8,
    color: rgb(1, 1, 1),
    opacity: 1,
  });
  pagina.drawImage(logo, { x: MARGEN, y: ALTO - 54, width: anchoLogo, height: altoLogo });

  const etiqueta = sesion.tipo === "consejo" ? "Minuta de Consejo" : "Minuta de coaching";
  pagina.drawText(etiqueta, {
    x: ANCHO - MARGEN - negrita.widthOfTextAtSize(etiqueta, 12),
    y: ALTO - 46,
    size: 12,
    font: negrita,
    color: rgb(1, 1, 1),
  });

  y = ALTO - 118;

  texto(alumno.nombre, { size: 18, font: negrita, color: AZUL });
  const detalle = [alumno.cargo, alumno.empresa].filter(Boolean).join(" · ");
  if (detalle) texto(detalle, { size: 10.5, color: GRIS });
  if (sesion.titulo) texto(sesion.titulo, { size: 12, font: negrita, color: NEGRO });
  texto(`Fecha: ${fechaBonita(sesion.fecha)} · Coach: ${coach.nombre}`, { size: 10, color: GRIS });
  if (sesion.asistentes?.length) {
    texto(`Asistentes: ${asistentesConEmpresa(sesion).join(" · ")}`, { size: 10, color: GRIS });
  }
  y -= 16;

  const seccion = (titulo: string) => {
    asegurar(70);
    y -= 14; // aire antes de cada sección
    pagina.drawRectangle({ x: MARGEN, y: y - 6, width: 3, height: 16, color: CIAN });
    pagina.drawText(titulo.toUpperCase(), {
      x: MARGEN + 10,
      y,
      size: 9.5,
      font: negrita,
      color: AZUL,
    });
    y -= 26;
  };

  if (sesion.resumen_ejecutivo) {
    seccion("Resumen ejecutivo");
    texto(sesion.resumen_ejecutivo);
    y -= 10;
  }

  if (hallazgos.length) {
    seccion("Hallazgos y seguimiento");

    // Agrupados por persona, con una banda por cada una.
    const empresas = new Map<string, string>();
    for (const p of sesion.participantes ?? []) {
      if (p.empresa) empresas.set(p.nombre.trim().toLowerCase(), p.empresa);
    }

    const grupos = new Map<string, Hallazgo[]>();
    for (const h of hallazgos) {
      const clave = (h.persona ?? "").trim() || "General";
      grupos.set(clave, [...(grupos.get(clave) ?? []), h]);
    }

    let numeroPersona = 0;
    for (const [persona, lista] of grupos) {
      numeroPersona += 1;
      const empresa = empresas.get(persona.toLowerCase()) ?? "";

      const altoBanda = 26;
      asegurar(altoBanda + 50);
      y -= 6;
      pagina.drawRectangle({
        x: MARGEN,
        y: y - 14,
        width: UTIL,
        height: altoBanda,
        color: rgb(0.93, 0.96, 1),
        borderColor: rgb(0.85, 0.9, 0.97),
        borderWidth: 0.6,
      });

      pagina.drawText(`${numeroPersona}. ${persona}`, {
        x: MARGEN + 10,
        y: y - 7,
        size: 11.5,
        font: negrita,
        color: AZUL,
      });

      if (empresa) {
        const anchoNombre = negrita.widthOfTextAtSize(`${numeroPersona}. ${persona}`, 11.5);
        pagina.drawText(empresa, {
          x: MARGEN + 10 + anchoNombre + 10,
          y: y - 7,
          size: 9,
          font: normal,
          color: GRIS,
        });
      }

      y -= altoBanda + 12;

      lista.forEach((h, i) => {
        texto(`${numeroPersona}.${i + 1}  ${h.titulo}`, { font: negrita, size: 10.5 });
        if (h.detalle) texto(h.detalle, { color: NEGRO });
        if (h.seguimiento) texto(`Seguimiento: ${h.seguimiento}`, { size: 9.8, color: AZUL });
        if (h.cita) texto(`“${h.cita}”`, { size: 9.5, color: GRIS });
        y -= 10;
      });

      // Línea separadora entre personas.
      asegurar(14);
      pagina.drawLine({
        start: { x: MARGEN, y: y + 2 },
        end: { x: ANCHO - MARGEN, y: y + 2 },
        thickness: 0.5,
        color: rgb(0.86, 0.89, 0.93),
      });
      y -= 8;
    }
  }

  if (compromisos.length) {
    seccion("Acuerdos");

    // Tabla: acuerdo, responsable y fecha promesa.
    const anchos = [UTIL * 0.56, UTIL * 0.24, UTIL * 0.2];
    const size = 9.5;
    const alto = size * 1.35;
    const relleno = 6;
    const encabezado = ["Acuerdo", "Responsable", "Fecha promesa"];

    const partir = (cadena: string, ancho: number) => {
      const palabras = aWinAnsi(String(cadena || "")).split(/\s+/).filter(Boolean);
      const lineas: string[] = [];
      let actual = "";
      for (const palabra of palabras) {
        const prueba = actual ? `${actual} ${palabra}` : palabra;
        if (negrita.widthOfTextAtSize(prueba, size) > ancho - relleno * 2 && actual) {
          lineas.push(actual);
          actual = palabra;
        } else {
          actual = prueba;
        }
      }
      if (actual) lineas.push(actual);
      return lineas.length ? lineas : ["—"];
    };

    const fila = (celdas: string[], esEncabezado: boolean) => {
      const lineas = celdas.map((c, i) => partir(c, anchos[i]));
      const altoFila = Math.max(...lineas.map((l) => l.length)) * alto + relleno * 2;

      // Si la fila no cabe, se abre página y se repite el encabezado.
      if (y - altoFila < MARGEN) {
        nuevaPagina();
        if (!esEncabezado) fila(encabezado, true);
      }

      let x = MARGEN;
      for (let i = 0; i < celdas.length; i += 1) {
        pagina.drawRectangle({
          x,
          y: y - altoFila,
          width: anchos[i],
          height: altoFila,
          color: esEncabezado ? rgb(0.92, 0.95, 0.99) : rgb(1, 1, 1),
          borderColor: rgb(0.82, 0.85, 0.9),
          borderWidth: 0.6,
        });
        let ly = y - relleno - size;
        for (const linea of lineas[i]) {
          pagina.drawText(linea, {
            x: x + relleno,
            y: ly,
            size,
            font: esEncabezado ? negrita : normal,
            color: esEncabezado ? AZUL : NEGRO,
          });
          ly -= alto;
        }
        x += anchos[i];
      }
      y -= altoFila;
    };

    fila(encabezado, true);
    compromisos.forEach((c, i) => {
      fila([c.texto, c.responsable || "—", c.fecha ? fechaBonita(c.fecha) : "—"], false);
      if (i === compromisos.length - 1) y -= 12;
    });
  }

  if (sesion.temas_abiertos?.length) {
    seccion("Temas abiertos");
    for (const t of sesion.temas_abiertos) {
      texto(`• ${t}`, { size: 10.5 });
      y -= 2;
    }
    y -= 6;
  }

  if (sesion.riesgos?.length) {
    seccion("Riesgos y dependencias");
    for (const t of sesion.riesgos) {
      texto(`• ${t}`, { size: 10.5 });
      y -= 2;
    }
    y -= 6;
  }

  if (tareas.length) {
    seccion("Tareas de aplicación");
    for (const t of tareas) {
      texto(`${t.abordada ? "[x]" : "[ ]"} ${t.titulo}`, { size: 10.5 });
      y -= 3;
    }
    y -= 6;
  }

  if (sesion.conclusiones) {
    seccion("Conclusiones");
    texto(sesion.conclusiones);
    y -= 10;
  }

  if (sesion.nota_coach) {
    seccion("Seguimiento");
    texto(sesion.nota_coach);
  }

  // Pie
  const pie = "Documento confidencial · uso interno de CEDEM";
  pagina.drawText(pie, {
    x: MARGEN,
    y: 30,
    size: 8,
    font: normal,
    color: GRIS,
  });

  return pdf.save();
}

/* ------------------------------------------------------------------ */
/* Ficha de preparación en Word                                        */
/* ------------------------------------------------------------------ */

export async function fichaDOCX({
  alumno,
  coach,
  sesiones,
  compromisos,
}: {
  alumno: Persona;
  coach: Coach;
  sesiones: SesionDoc[];
  compromisos: Compromiso[];
}): Promise<Buffer> {
  const titulo = (t: string) =>
    new Paragraph({ text: t, heading: HeadingLevel.HEADING_2, spacing: { before: 260, after: 100 } });

  const cuerpo: (Paragraph | Table)[] = [
    new Paragraph({
      children: [
        new ImageRun({
          type: "png",
          data: Buffer.from(LOGO_MIEEF, "base64"),
          transformation: { width: 150, height: (150 * 300) / 1061 },
          altText: { title: "CEDEM", description: "Logotipo CEDEM", name: "cedem" },
        }),
      ],
      spacing: { after: 220 },
    }),
    new Paragraph({ text: alumno.nombre, heading: HeadingLevel.TITLE }),
    new Paragraph({
      children: [
        new TextRun({
          text: [alumno.cargo, alumno.empresa].filter(Boolean).join(" · ") || "Sin empresa registrada",
          color: "55617A",
        }),
      ],
    }),
    new Paragraph({ children: [new TextRun({ text: `Coach: ${coach.nombre}`, color: "55617A" })] }),
  ];

  if (alumno.reto) {
    cuerpo.push(titulo("Reto declarado"), new Paragraph({ text: alumno.reto }));
  }

  if (sesiones.length) {
    cuerpo.push(titulo("Sesiones recientes"));
    for (const s of sesiones.slice(0, 6)) {
      cuerpo.push(
        new Paragraph({
          children: [
            new TextRun({ text: fechaBonita(s.fecha), bold: true }),
            new TextRun({ text: s.resumen_ejecutivo ? ` — ${s.resumen_ejecutivo}` : "" }),
          ],
          spacing: { after: 120 },
        })
      );
    }
  }

  if (compromisos.length) {
    cuerpo.push(titulo("Compromisos abiertos"));
    for (const c of compromisos) {
      cuerpo.push(
        new Paragraph({
          text: `${c.texto}${c.fecha ? ` (${fechaBonita(c.fecha)})` : ""}`,
          bullet: { level: 0 },
        })
      );
    }
  }

  cuerpo.push(
    titulo("Para la siguiente sesión"),
    new Paragraph({
      text:
        sesiones[0]?.nota_coach ||
        "Revisar compromisos abiertos y preparar la agenda con las tareas de aplicación del mes.",
    })
  );

  const doc = new Document({
    creator: "CEDEM Coach",
    title: `Ficha · ${alumno.nombre}`,
    sections: [{ properties: {}, children: cuerpo }],
  });

  return Packer.toBuffer(doc);
}

/* ------------------------------------------------------------------ */
/* Presentación de junta técnica                                       */
/* ------------------------------------------------------------------ */

export async function presentacionPPTX({
  coach,
  casos,
  titulo = "Junta técnica",
  subtitulo,
}: {
  coach: Coach;
  casos: { alumno: Persona; sesion: SesionDoc; hallazgos: Hallazgo[] }[];
  titulo?: string;
  subtitulo?: string;
}): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_16x9";
  pptx.author = coach.nombre;
  pptx.company = "CEDEM";

  const portada = pptx.addSlide();
  portada.background = { color: "0B2F6B" };
  portada.addShape("roundRect", {
    x: 0.6,
    y: 0.42,
    w: 2.35,
    h: 0.9,
    fill: { color: "FFFFFF" },
    line: { color: "FFFFFF", width: 0 },
    rectRadius: 0.06,
  });
  portada.addImage({
    data: `image/png;base64,${LOGO_MIEEF}`,
    x: 0.7,
    y: 0.5,
    w: 2.1,
    h: (2.1 * 177) / 400,
  });
  portada.addText(titulo, {
    x: 0.7,
    y: 1.6,
    w: 8.6,
    h: 0.9,
    fontSize: 40,
    bold: true,
    color: "FFFFFF",
  });
  portada.addText(subtitulo ?? `Casos del grupo · ${coach.nombre}`, {
    x: 0.7,
    y: 2.6,
    w: 8.6,
    h: 0.6,
    fontSize: 20,
    color: "BBD3EA",
  });
  portada.addText(new Date().toLocaleDateString("es-MX", { dateStyle: "long" }), {
    x: 0.7,
    y: 4.6,
    w: 8.6,
    h: 0.4,
    fontSize: 13,
    color: "8FB4D6",
  });

  for (const caso of casos.slice(0, 8)) {
    const slide = pptx.addSlide();
    slide.addImage({
      data: `image/png;base64,${LOGO_MIEEF}`,
      x: 8.35,
      y: 4.85,
      w: 1.3,
      h: (1.3 * 177) / 400,
    });
    slide.addText(caso.alumno.nombre, {
      x: 0.6,
      y: 0.4,
      w: 8.8,
      h: 0.6,
      fontSize: 26,
      bold: true,
      color: "0B2F6B",
    });
    slide.addText(
      [caso.alumno.cargo, caso.alumno.empresa].filter(Boolean).join(" · ") || "Sin empresa registrada",
      { x: 0.6, y: 1.0, w: 8.8, h: 0.4, fontSize: 13, color: "55617A" }
    );

    const bullets = caso.hallazgos.slice(0, 4).map((h) => ({
      text: `${h.titulo}${h.detalle ? ` — ${h.detalle}` : ""}`,
      options: { bullet: true, breakLine: true },
    }));

    slide.addText(bullets.length ? bullets : [{ text: "Sin hallazgos registrados." }], {
      x: 0.6,
      y: 1.6,
      w: 8.8,
      h: 2.6,
      fontSize: 14,
      color: "16202F",
    });

    if (caso.sesion.resumen_ejecutivo) {
      slide.addText(caso.sesion.resumen_ejecutivo, {
        x: 0.6,
        y: 4.4,
        w: 8.8,
        h: 1.0,
        fontSize: 11,
        color: "55617A",
        italic: true,
      });
    }
  }

  const buffer = (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
  return buffer;
}

/* ------------------------------------------------------------------ */
/* Minuta en Word (mismo contenido que el PDF, editable)               */
/* ------------------------------------------------------------------ */

export async function minutaDOCX({
  alumno,
  sesion,
  coach,
  hallazgos,
  compromisos,
  tareas,
}: {
  alumno: Persona;
  sesion: SesionDoc;
  coach: Coach;
  hallazgos: Hallazgo[];
  compromisos: Compromiso[];
  tareas: { titulo: string; abordada: boolean }[];
}): Promise<Buffer> {
  const titulo = (t: string) =>
    new Paragraph({ text: t, heading: HeadingLevel.HEADING_2, spacing: { before: 420, after: 160 } });

  const cuerpo: (Paragraph | Table)[] = [
    new Paragraph({
      children: [
        new ImageRun({
          type: "png",
          data: Buffer.from(LOGO_MIEEF, "base64"),
          transformation: { width: 140, height: (140 * 300) / 1061 },
          altText: { title: "CEDEM", description: "Logotipo CEDEM", name: "cedem" },
        }),
      ],
      spacing: { after: 200 },
    }),
    new Paragraph({
      text: sesion.tipo === "consejo" ? "Minuta de Consejo" : "Minuta de coaching",
      heading: HeadingLevel.TITLE,
    }),
    new Paragraph({ children: [new TextRun({ text: alumno.nombre, bold: true, size: 28 })] }),
    new Paragraph({
      children: [
        new TextRun({
          text: [alumno.cargo, alumno.empresa].filter(Boolean).join(" · ") || "Sin empresa registrada",
          color: "55617A",
        }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: [
            sesion.titulo ? `${sesion.titulo} · ` : sesion.tipo === "consejo" ? "" : "Sesión del ",
            `${fechaBonita(sesion.fecha)} · Coach: ${coach.nombre}`,
            sesion.asistentes?.length ? ` · Asistentes: ${asistentesConEmpresa(sesion).join(", ")}` : "",
          ].join(""),
          color: "55617A",
        }),
      ],
      spacing: { after: 200 },
    }),
  ];

  if (sesion.resumen_ejecutivo) {
    cuerpo.push(
      titulo("Resumen ejecutivo"),
      new Paragraph({ text: sesion.resumen_ejecutivo, spacing: { after: 200 } })
    );
  }

  if (hallazgos.length) {
    cuerpo.push(titulo("Hallazgos y seguimiento"));

    const grupos = new Map<string, Hallazgo[]>();
    for (const h of hallazgos) {
      const clave = (h.persona ?? "").trim() || "General";
      grupos.set(clave, [...(grupos.get(clave) ?? []), h]);
    }

    let numeroPersona = 0;
    for (const [persona, lista] of grupos) {
      numeroPersona += 1;
      cuerpo.push(
        new Paragraph({
          children: [new TextRun({ text: `${numeroPersona}. ${persona}`, bold: true, size: 24, color: "0B2F6B" })],
          shading: { type: ShadingType.CLEAR, fill: "EDF4FE" },
          spacing: { before: 260, after: 120 },
        })
      );
      lista.forEach((h, i) => {
        cuerpo.push(
          new Paragraph({ children: [new TextRun({ text: `${numeroPersona}.${i + 1}  ${h.titulo}`, bold: true })] }),
          ...(h.detalle ? [new Paragraph({ text: h.detalle, spacing: { after: 80 } })] : []),
          ...(h.seguimiento
            ? [new Paragraph({ children: [new TextRun({ text: `Seguimiento: ${h.seguimiento}`, color: "1F4E8C" })], spacing: { after: 80 } })]
            : []),
          ...(h.cita ? [new Paragraph({ children: [new TextRun({ text: `“${h.cita}”`, italics: true, color: "55617A" })], spacing: { after: 200 } })] : [])
        );
      });
    }
  }

  if (tareas.length) {
    cuerpo.push(titulo("Tareas de aplicación"));
    for (const t of tareas) {
      cuerpo.push(new Paragraph({ text: `${t.abordada ? "☑" : "☐"} ${t.titulo}` }));
    }
  }

  if (compromisos.length) {
    cuerpo.push(titulo("Acuerdos"));

    const celda = (texto: string, encabezado = false) =>
      new TableCell({
        shading: encabezado ? { type: ShadingType.CLEAR, fill: "EAF1FA" } : undefined,
        children: [
          new Paragraph({
            children: [
              new TextRun({ text: texto || "—", bold: encabezado, size: encabezado ? 20 : 19, color: encabezado ? "0B2F6B" : "1A2233" }),
            ],
          }),
        ],
      });

    cuerpo.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({ children: [celda("Acuerdo", true), celda("Responsable", true), celda("Fecha promesa", true)] }),
          ...compromisos.map(
            (c) =>
              new TableRow({
                children: [
                  celda(c.texto),
                  celda(c.responsable || "—"),
                  celda(c.fecha ? fechaBonita(c.fecha) : "—"),
                ],
              })
          ),
        ],
      })
    );
  }

  if (sesion.temas_abiertos?.length) {
    cuerpo.push(titulo("Temas abiertos"));
    for (const t of sesion.temas_abiertos) {
      cuerpo.push(new Paragraph({ text: `• ${t}`, spacing: { after: 60 } }));
    }
  }

  if (sesion.riesgos?.length) {
    cuerpo.push(titulo("Riesgos y dependencias"));
    for (const t of sesion.riesgos) {
      cuerpo.push(new Paragraph({ text: `• ${t}`, spacing: { after: 60 } }));
    }
  }

  if (sesion.conclusiones) {
    cuerpo.push(
      titulo("Conclusiones"),
      new Paragraph({ text: sesion.conclusiones, spacing: { after: 160 } })
    );
  }

  if (sesion.nota_coach) {
    cuerpo.push(titulo("Seguimiento"), new Paragraph({ text: sesion.nota_coach }));
  }

  const doc = new Document({
    creator: "CEDEM Coach",
    title: `Minuta · ${alumno.nombre} · ${sesion.fecha}`,
    sections: [{ properties: {}, children: cuerpo }],
  });

  return Packer.toBuffer(doc);
}

/* ------------------------------------------------------------------ */
/* Ficha corta del alumno: estado del caso en una hoja                 */
/* ------------------------------------------------------------------ */

export async function fichaCortaDOCX({
  alumno,
  coach,
  sesiones,
  compromisos,
  tareas,
}: {
  alumno: Persona;
  coach: Coach;
  sesiones: (SesionDoc & { estado?: string })[];
  compromisos: { texto: string; fecha?: string | null; estado?: string }[];
  tareas: { titulo: string; abordada: boolean }[];
}): Promise<Buffer> {
  const titulo = (t: string) =>
    new Paragraph({ text: t, heading: HeadingLevel.HEADING_2, spacing: { before: 220, after: 90 } });

  const abiertos = compromisos.filter((c) => c.estado !== "cumplido");
  const cumplidos = compromisos.filter((c) => c.estado === "cumplido");

  const cuerpo: (Paragraph | Table)[] = [
    new Paragraph({
      children: [
        new ImageRun({
          type: "png",
          data: Buffer.from(LOGO_MIEEF, "base64"),
          transformation: { width: 120, height: (120 * 300) / 1061 },
          altText: { title: "CEDEM", description: "Logotipo CEDEM", name: "cedem" },
        }),
      ],
      spacing: { after: 160 },
    }),
    new Paragraph({ text: `Ficha · ${alumno.nombre}`, heading: HeadingLevel.TITLE }),
    new Paragraph({
      children: [
        new TextRun({
          text: `${new Date().toLocaleDateString("es-MX", { dateStyle: "long" })} · Coach: ${coach.nombre}`,
          color: "55617A",
        }),
      ],
    }),
  ];

  cuerpo.push(
    titulo("Proyecto detonador"),
    new Paragraph({ text: alumno.reto || "Aún no se define." })
  );

  cuerpo.push(titulo("Compromisos abiertos"));
  if (abiertos.length === 0) {
    cuerpo.push(new Paragraph({ text: "Sin compromisos pendientes." }));
  } else {
    for (const c of abiertos) {
      cuerpo.push(
        new Paragraph({
          text: c.fecha ? `${c.texto} — ${fechaBonita(c.fecha)}` : c.texto,
          bullet: { level: 0 },
        })
      );
    }
  }

  if (cumplidos.length) {
    cuerpo.push(titulo("Compromisos cumplidos"));
    for (const c of cumplidos) {
      cuerpo.push(new Paragraph({ text: c.texto, bullet: { level: 0 } }));
    }
  }

  if (tareas.length) {
    cuerpo.push(titulo("Tareas de aplicación"));
    for (const t of tareas) {
      cuerpo.push(new Paragraph({ text: `${t.abordada ? "☑" : "☐"} ${t.titulo}` }));
    }
  }

  if (sesiones.length) {
    cuerpo.push(titulo("Temas vistos por sesión"));
    for (const s of sesiones.slice(0, 10)) {
      cuerpo.push(
        new Paragraph({
          children: [
            new TextRun({ text: `${fechaBonita(s.fecha)}: `, bold: true }),
            new TextRun({ text: (s.resumen_ejecutivo || "sin resumen").slice(0, 200) }),
          ],
          spacing: { after: 80 },
        })
      );
    }
  }

  const doc = new Document({
    creator: "CEDEM Coach",
    title: `Ficha · ${alumno.nombre}`,
    sections: [{ properties: {}, children: cuerpo }],
  });

  return Packer.toBuffer(doc);
}

/* ------------------------------------------------------------------ */
/* Brief de contexto del alumno (deep research)                        */
/* ------------------------------------------------------------------ */

export async function briefPDF({
  alumno,
  coach,
  texto,
  fuentes,
}: {
  alumno: Persona;
  coach: Coach;
  texto: string;
  fuentes: { titulo: string; url: string }[];
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  const cursiva = await pdf.embedFont(StandardFonts.HelveticaOblique);

  const ANCHO = 595.28;
  const ALTO = 841.89;
  const MARGEN = 56;
  const UTIL = ANCHO - MARGEN * 2;

  let pagina = pdf.addPage([ANCHO, ALTO]);
  let y = ALTO - MARGEN;

  const nueva = () => {
    pagina = pdf.addPage([ANCHO, ALTO]);
    y = ALTO - MARGEN - 20;
  };

  const asegurar = (alto: number) => {
    if (y - alto < MARGEN) nueva();
  };

  const escribir = (
    cadena: string,
    opciones: { size?: number; font?: typeof normal; color?: typeof NEGRO; sangria?: number } = {}
  ) => {
    const { size = 10.5, font = normal, color = NEGRO, sangria = 0 } = opciones;
    const espacio = UTIL - sangria;
    const interlinea = size * 1.42;
    const limpio = aWinAnsi(cadena.replace(/\*\*/g, "").replace(/`/g, ""));
    const palabras = limpio.split(/\s+/).filter(Boolean);
    let linea = "";

    for (const palabra of palabras) {
      const prueba = linea ? `${linea} ${palabra}` : palabra;
      if (font.widthOfTextAtSize(prueba, size) > espacio && linea) {
        asegurar(interlinea);
        pagina.drawText(linea, { x: MARGEN + sangria, y, size, font, color });
        y -= interlinea;
        linea = palabra;
      } else {
        linea = prueba;
      }
    }
    if (linea) {
      asegurar(interlinea);
      pagina.drawText(linea, { x: MARGEN + sangria, y, size, font, color });
      y -= interlinea;
    }
  };

  const logo = await pdf.embedPng(Buffer.from(LOGO_MIEEF, "base64"));
  const anchoBrief = 105;
  pagina.drawImage(logo, {
    x: MARGEN,
    y: ALTO - MARGEN - 8,
    width: anchoBrief,
    height: (anchoBrief * 177) / 400,
  });
  y = ALTO - MARGEN - 46;

  escribir(`Brief de contexto · ${alumno.nombre}`, { size: 18, font: negrita, color: AZUL });
  escribir(
    [alumno.empresa, alumno.cargo].filter(Boolean).join(" · ") || "Sin empresa registrada",
    { size: 10, color: GRIS }
  );
  escribir(
    `Preparado para ${coach.nombre} · ${new Date().toLocaleDateString("es-MX", { dateStyle: "long" })}`,
    { size: 9.5, color: GRIS }
  );
  escribir("Documento interno. Contexto, no diagnóstico: no se comparte con el alumno.", {
    size: 9,
    font: cursiva,
    color: GRIS,
  });
  y -= 10;

  for (const cruda of texto.split(/\r?\n/)) {
    const linea = cruda.trim();
    if (!linea) {
      y -= 6;
      continue;
    }

    if (/^#{1,2}\s/.test(linea)) {
      asegurar(30);
      y -= 6;
      escribir(linea.replace(/^#{1,2}\s*/, ""), { size: 13, font: negrita, color: AZUL });
      y -= 2;
    } else if (/^\d+\.\s+[A-ZÁÉÍÓÚ]/.test(linea) && linea.length < 60) {
      // Encabezados numerados del brief ("1. Ficha rápida")
      asegurar(28);
      y -= 4;
      escribir(linea, { size: 12, font: negrita, color: AZUL });
      y -= 2;
    } else if (/^#{3}\s/.test(linea)) {
      asegurar(24);
      escribir(linea.replace(/^#{3}\s*/, ""), { size: 11, font: negrita, color: AZUL });
    } else if (/^[-*•]\s/.test(linea)) {
      escribir(`•  ${linea.replace(/^[-*•]\s*/, "")}`, { sangria: 8 });
    } else if (/^>\s/.test(linea)) {
      escribir(linea.replace(/^>\s*/, ""), { size: 9.5, font: cursiva, color: GRIS, sangria: 8 });
    } else if (/^\d+\.\s/.test(linea)) {
      escribir(linea, { sangria: 8 });
    } else {
      escribir(linea);
    }
  }

  if (fuentes.length) {
    asegurar(40);
    y -= 8;
    escribir("Fuentes", { size: 13, font: negrita, color: AZUL });
    for (const f of fuentes.slice(0, 20)) {
      escribir(`•  ${f.titulo} — ${f.url}`, { size: 9, color: GRIS, sangria: 8 });
    }
  }

  pagina.drawText("CEDEM Coach · uso interno", { x: MARGEN, y: 30, size: 8, font: normal, color: GRIS });

  return pdf.save();
}

/** Convierte texto plano (con saltos y guiones) en un PDF presentable. */
export async function textoPDF(titulo: string, texto: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await pdf.embedPng(Buffer.from(LOGO_MIEEF, "base64"));

  const ancho = 595.28;
  const alto = 841.89;
  const margen = 56;
  const util = ancho - margen * 2;

  let pagina = pdf.addPage([ancho, alto]);
  let y = alto - margen;
  let numero = 1;

  const pie = () => {
    pagina.drawText("Documento generado · CEDEM", { x: margen, y: 28, size: 8, font: normal, color: rgb(0.33, 0.38, 0.48) });
    pagina.drawText(String(numero), { x: ancho - margen - 8, y: 28, size: 9, font: negrita, color: rgb(0.33, 0.38, 0.48) });
  };

  const nueva = () => {
    pie();
    pagina = pdf.addPage([ancho, alto]);
    numero += 1;
    y = alto - margen;
  };

  const escribir = (linea: string, opciones: { size?: number; font?: typeof normal; color?: ReturnType<typeof rgb>; sangria?: number } = {}) => {
    const { size = 10.5, font = normal, color = rgb(0.09, 0.13, 0.18), sangria = 0 } = opciones;
    const palabras = aWinAnsi(linea).split(/\s+/).filter(Boolean);
    let actual = "";
    const interlinea = size * 1.45;

    for (const palabra of palabras) {
      const prueba = actual ? `${actual} ${palabra}` : palabra;
      if (font.widthOfTextAtSize(prueba, size) > util - sangria && actual) {
        if (y - interlinea < 60) nueva();
        pagina.drawText(actual, { x: margen + sangria, y, size, font, color });
        y -= interlinea;
        actual = palabra;
      } else {
        actual = prueba;
      }
    }
    if (actual) {
      if (y - interlinea < 60) nueva();
      pagina.drawText(actual, { x: margen + sangria, y, size, font, color });
      y -= interlinea;
    }
  };

  // Encabezado con el logotipo
  pagina.drawImage(logo, { x: margen, y: alto - margen - 6, width: 90, height: (90 * 177) / 400 });
  y = alto - margen - 40;

  escribir(titulo, { size: 17, font: negrita, color: rgb(0.043, 0.184, 0.42) });
  y -= 8;

  for (const bloque of texto.split("\n")) {
    const linea = bloque.trimEnd();
    if (!linea.trim()) {
      y -= 8;
      continue;
    }

    const esTitulo = /^(#+|\d+[.)]\s|[A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ\s]{6,}:?$)/.test(linea.trim());
    escribir(linea.replace(/^#+\s*/, ""), {
      font: esTitulo ? negrita : normal,
      size: esTitulo ? 11.5 : 10.5,
      color: esTitulo ? rgb(0.043, 0.184, 0.42) : rgb(0.09, 0.13, 0.18),
    });
  }

  pie();
  return pdf.save();
}
