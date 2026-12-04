#!/usr/bin/env node
/**
 * Guía de uso para coach.
 *
 *   node scripts/guia-coach.mjs                                  → versión genérica
 *   node scripts/guia-coach.mjs --nombre "José Carlos Esquer"    → personalizada
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const argumentos = process.argv.slice(2);
const indice = argumentos.indexOf("--nombre");
const NOMBRE = indice >= 0 ? argumentos[indice + 1] : "";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, "..");
const LOGO = fs.readFileSync(path.join(RAIZ, "public", "mief.png"));

const AZUL = rgb(0.043, 0.184, 0.42);
const CIAN = rgb(0.055, 0.604, 0.839);
const GRIS = rgb(0.33, 0.38, 0.48);
const NEGRO = rgb(0.09, 0.13, 0.18);

const ANCHO = 595.28;
const ALTO = 841.89;
const MARGEN = 56;
const UTIL = ANCHO - MARGEN * 2;

const pdf = await PDFDocument.create();
const normal = await pdf.embedFont(StandardFonts.Helvetica);
const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
const cursiva = await pdf.embedFont(StandardFonts.HelveticaOblique);
const logo = await pdf.embedPng(LOGO);

let pagina = pdf.addPage([ANCHO, ALTO]);
let y = ALTO - MARGEN;
let numero = 1;

const limpio = (t) =>
  String(t).replace(/[\u2013\u2014]/g, "-").replace(/[\u201C\u201D]/g, '"').replace(/[^\x00-\xFF•]/g, "");

function pie() {
  pagina.drawText("Guía de uso · Coach · MIEEF Coach · CEDEM", { x: MARGEN, y: 28, size: 7.8, font: normal, color: GRIS });
  pagina.drawText(String(numero), { x: ANCHO - MARGEN - 8, y: 28, size: 9, font: negrita, color: GRIS });
}

function nueva() {
  pie();
  pagina = pdf.addPage([ANCHO, ALTO]);
  numero += 1;
  y = ALTO - MARGEN - 46;
  pagina.drawImage(logo, { x: MARGEN, y: ALTO - MARGEN - 22, width: 86, height: (86 * 177) / 400 });
}

function asegurar(alto) {
  if (y - alto < 60) nueva();
}

function escribir(texto, { size = 10.5, font = normal, color = NEGRO, sangria = 0 } = {}) {
  const palabras = limpio(texto).split(/\s+/).filter(Boolean);
  const interlinea = size * 1.42;
  let linea = "";

  for (const palabra of palabras) {
    const prueba = linea ? `${linea} ${palabra}` : palabra;
    if (font.widthOfTextAtSize(prueba, size) > UTIL - sangria && linea) {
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
}

const salto = (n = 8) => { y -= n; };

function titulo(texto, { size = 20 } = {}) {
  asegurar(size * 2);
  escribir(texto, { size, font: negrita, color: AZUL });
  salto(4);
}

function seccion(texto) {
  asegurar(70);
  salto(6);
  pagina.drawRectangle({ x: MARGEN, y: y - 5, width: 3, height: 13, color: CIAN });
  pagina.drawText(limpio(texto.toUpperCase()), { x: MARGEN + 10, y, size: 9.3, font: negrita, color: AZUL });
  y -= 20;
}

function pasos(items) {
  items.forEach((item, i) => {
    asegurar(30);
    pagina.drawText(`${i + 1}.`, { x: MARGEN + 4, y, size: 10, font: negrita, color: CIAN });
    escribir(item, { sangria: 20 });
  });
  salto(4);
}

function vinetas(items) {
  for (const item of items) escribir(`•  ${item}`, { sangria: 6 });
  salto(4);
}

function nota(texto) {
  escribir(texto, { size: 9, font: cursiva, color: GRIS, sangria: 8 });
  salto(4);
}

/* Portada */
pagina.drawRectangle({ x: 0, y: ALTO - 132, width: ANCHO, height: 132, color: AZUL });
pagina.drawRectangle({ x: MARGEN - 10, y: ALTO - 122, width: 130, height: 56, color: rgb(1, 1, 1) });
pagina.drawImage(logo, { x: MARGEN, y: ALTO - 114, width: 110, height: (110 * 177) / 400 });

y = ALTO - 178;
titulo("Guía de uso para coach", { size: 23 });
escribir(NOMBRE || "Para los coaches del programa", { size: 12, color: GRIS });
salto(12);
escribir(
  NOMBRE
    ? "Esta guía reúne lo nuevo de la plataforma y el orden en que conviene usarla. Está pensada para el día a día: agendar, subir, consultar y cerrar."
    : "Esta guía reúne lo nuevo de la plataforma y el orden en que conviene usarla en el día a día: agendar, subir, consultar y cerrar. Sirve igual para cualquier coach del programa."
);

seccion("1 · Lo que cambió");
vinetas([
  "Puedes agendar varias sesiones y varios Consejos de una vez, con cualquier fecha del año.",
  "La hora que capturas es siempre la de la Ciudad de México, aunque estés en otro huso.",
  "Cada alumno y tu Consejo tienen un espacio para subir archivos y notas, sin límite de cantidad y sin que se reemplacen.",
  "Si subes otro archivo a una misma sesión, se suma al anterior: ya no se pierde el primero.",
  "La Evaluación de Relevancia se contesta desde una liga propia, y la asistencia se registra una sola vez.",
]);

seccion("2 · Entrar y tu cuenta");
pasos([
  "Entra con tu correo y contraseña en la plataforma.",
  "En Mi cuenta revisa que tu liga de Zoom esté cargada: se usa en las invitaciones de cada sesión.",
  "Ahí mismo está la liga de tu calendario, para suscribirlo en Google Calendar o Outlook.",
]);

seccion("3 · Agendar sesiones");
pasos([
  "Entra a Alumnos y abre la ficha del alumno.",
  "En Agendar sesiones de coaching pulsa “+ Agregar otra fecha” por cada sesión que quieras dejar apartada.",
  "Cada fila lleva fecha, hora y duración. El botón dice cuántas vas a agendar.",
  "Guarda: si ya existía una sesión a esa fecha y hora, no se duplica; la app te avisa cuántas omitió.",
]);

seccion("4 · Agendar los Consejos");
pasos([
  "Entra a Consejo.",
  "En Agendar Consejos agrega una fecha por cada Consejo, por ejemplo el A y el B del mismo mes.",
  "Puedes cargar el año completo de una sola vez.",
]);
nota("La hora se captura en horario de la Ciudad de México. El formulario ya lo indica y las invitaciones respetan esa zona.");

seccion("5 · Documentos y notas");
escribir("Cada alumno y tu Consejo tienen un espacio propio para lo que no es una sesión:", { size: 10.5 });
vinetas([
  "Fichas con tus observaciones de las Tareas de Aplicación.",
  "Acuerdos, diagnósticos o cualquier documento de apoyo.",
  "Notas escritas directamente en la plataforma.",
]);
pasos([
  "Abre la ficha del alumno (o la página de Consejo) y despliega Documentos y notas.",
  "Escribe la nota, elige el archivo, o ambos, y guarda.",
  "Puedes subir varios: no se reemplazan entre sí.",
  "El agente lee todo lo que subes y lo cita cuando le preguntas.",
]);
nota("Formatos: PDF, Word, texto, audio, imagen. Límite de 50 MB por archivo. El archivo debe tener texto legible.");

seccion("6 · Subir la sesión");
pasos([
  "Entra a Subir sesión coaching y elige alumno (o Consejo) y fecha.",
  "Sube la transcripción de Zoom, un PDF, un Word, un audio o una foto de tus notas.",
  "Si esa sesión ya tenía un archivo, el nuevo se suma: la transcripción crece, no se reemplaza.",
  "Pulsa Analizar la sesión para que el agente la lea y saque acuerdos, hallazgos y tareas.",
]);

seccion("7 · El agente");
escribir("El agente responde con lo que existe en la plataforma: material de la firma, transcripciones, tus notas y los documentos que subes.", { size: 10.5 });
vinetas([
  "Pregunta por un alumno: “¿qué acordamos con Marco en la última sesión?”.",
  "Pregunta por el Consejo: “¿qué se decidió sobre las reuniones mensuales?”.",
  "Pide un documento: “arma el resumen ejecutivo de la sesión de marzo”.",
  "Si algo no lo sabe, lo dice; no inventa cifras ni fechas.",
]);
nota("Solo ves la información de tus alumnos y de tu Consejo. El agente no mezcla coaches.");

seccion("8 · Evaluación de Relevancia");
pasos([
  "Coordinación te comparte tu liga de coach.",
  "Entra, escribe tu correo y registra la asistencia. Esto se hace una sola vez: quien marques como ausente queda con 60 y no podrá contestar.",
  "Después califica a los presentes: el más relevante y el menos relevante.",
  "Puedes volver a calificar mientras la evaluación siga abierta.",
]);
nota("Si te equivocaste en la asistencia, avisa a coordinación: solo ellos pueden corregirla.");

seccion("9 · Dudas frecuentes");
escribir("¿Puedo agendar en otro huso horario?", { size: 10.5, font: negrita });
escribir("Captura la hora de la Ciudad de México. La plataforma y el calendario la manejan así.");
salto(6);
escribir("¿Cuántos archivos puedo subir por sesión?", { size: 10.5, font: negrita });
escribir("Los que necesites: se acumulan. Cada uno queda registrado con su nombre.");
salto(6);
escribir("¿Puedo borrar un documento?", { size: 10.5, font: negrita });
escribir("Sí, desde la lista de Documentos y notas. Las sesiones no se borran desde tu cuenta: pídelo a coordinación.");
salto(6);
escribir("¿Quién ve mis notas?", { size: 10.5, font: negrita });
escribir("Tú y coordinación. El agente las usa para responderte a ti.");

pie();
const archivo = NOMBRE
  ? `guia-coach-${NOMBRE.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}.pdf`
  : "guia-coach.pdf";
fs.writeFileSync(path.join(RAIZ, "docs", archivo), await pdf.save());
console.log(`${archivo} · ${pdf.getPageCount()} páginas`);
