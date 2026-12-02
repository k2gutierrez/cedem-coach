#!/usr/bin/env node
/** Guía operativa de la Evaluación de Relevancia.  node scripts/guia-relevancia.mjs */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, "..");
const LOGO = fs.readFileSync(path.join(RAIZ, "public", "mief.png"));

const AZUL = rgb(0.043, 0.184, 0.42);
const CIAN = rgb(0.055, 0.604, 0.839);
const GRIS = rgb(0.33, 0.38, 0.48);
const NEGRO = rgb(0.09, 0.13, 0.18);
const VERDE = rgb(0.1, 0.5, 0.29);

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

const sinRaros = (t) =>
  String(t).replace(/[≈]/g, "~").replace(/[\u2013\u2014]/g, "-").replace(/[\u201C\u201D]/g, '"').replace(/[^\x00-\xFF•]/g, "");

function pie() {
  pagina.drawText("Evaluación de Relevancia · reglas y prueba · MIEEF Coach · CEDEM", { x: MARGEN, y: 28, size: 7.8, font: normal, color: GRIS });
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
  const palabras = sinRaros(texto).split(/\s+/).filter(Boolean);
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

function seccion(texto) {
  asegurar(70);
  salto(6);
  pagina.drawRectangle({ x: MARGEN, y: y - 5, width: 3, height: 13, color: CIAN });
  pagina.drawText(sinRaros(texto.toUpperCase()), { x: MARGEN + 10, y, size: 9.3, font: negrita, color: AZUL });
  y -= 20;
}

function vinetas(items) {
  for (const item of items) escribir(`•  ${item}`, { sangria: 6 });
  salto(4);
}

function pasos(items) {
  items.forEach((item, i) => {
    asegurar(30);
    pagina.drawText(`${i + 1}.`, { x: MARGEN + 4, y, size: 10, font: negrita, color: CIAN });
    escribir(item, { sangria: 20 });
  });
  salto(4);
}

function nota(texto) {
  escribir(texto, { size: 9, font: cursiva, color: GRIS, sangria: 8 });
  salto(4);
}

/* Portada */
pagina.drawRectangle({ x: 0, y: ALTO - 140, width: ANCHO, height: 140, color: AZUL });
pagina.drawRectangle({ x: MARGEN - 10, y: ALTO - 92, width: 150, height: (130 * 177) / 400 + 12, color: rgb(1, 1, 1) });
pagina.drawImage(logo, { x: MARGEN, y: ALTO - 86, width: 130, height: (130 * 177) / 400 });

y = ALTO - 186;
escribir("Evaluación de Relevancia", { size: 22, font: negrita, color: AZUL });
escribir("Reglas y prueba con el Consejo de prueba", { size: 11, color: GRIS });
salto(10);

escribir(
  "Este documento tiene dos partes: cómo funciona la evaluación (las reglas) y cómo hacer la prueba completa antes de lanzarla con los Consejos reales la próxima semana."
);

seccion("1 · Las reglas");
escribir("Quién califica a quién", { size: 10.5, font: negrita });
vinetas([
  "Cada alumno califica a los demás alumnos presentes de su Consejo. Nunca a sí mismo.",
  "El coach califica a los alumnos presentes. Primero pasa lista: quien no asistió no puede contestar.",
  "El coach no es calificado: no tiene renglón ni calificación propia.",
]);

escribir("Qué valores se reparten", { size: 10.5, font: negrita });
vinetas([
  "100 al más relevante.",
  "60 al menos relevante.",
  "80 a todos los demás.",
  "Cada quien elige un solo más y un solo menos.",
]);

escribir("Cómo se calcula la final", { size: 10.5, font: negrita });
escribir("final = 40% promedio de los compañeros + 60% nota del coach");

escribir("Los dos casos especiales", { size: 10.5, font: negrita });
vinetas([
  "No contestó: cuenta como si diera 80 a todos. Baja el promedio de sus compañeros, pero no afecta su propia calificación.",
  "No asistió: 60 automático, sin fórmula, y para sus compañeros cuenta como si diera 80 a todos.",
  "Quien no asistió no puede contestar la evaluación, aunque abra la liga con su correo.",
  "Si hubo un ausente, nadie presente queda con 60: el 60 del menos relevante cuenta como 80, porque ese lugar ya lo ocupa el ausente.",
]);
nota("No contestar la evaluación no es lo mismo que faltar al Consejo. Solo faltar resta de forma automática.");

seccion("2 · Cómo arma la evaluación el administrador");
pasos([
  "Entra a Administración → Evaluación de Relevancia.",
  "Pulsa Nueva ronda y elige el periodo en la lista (Noviembre 26, Dic. 26 y Ene. 27, y así hasta Agosto 27).",
  "Cada periodo se puede usar una sola vez; los ya usados aparecen deshabilitados.",
  "Para lanzarla con todos los Consejos, deja desmarcada la casilla del Consejo de prueba.",
  "Al crearla, cada Consejo aparece con dos ligas: liga alumno y liga coach. Esas son las que se comparten.",
  "Mientras esté abierta, el panel muestra quién contestó: alumnos y coach por Consejo.",
  "Cada Consejo se cierra con su propio botón, cuando su coach ya contestó. Al cerrar, sus calificaciones se congelan: no se reabre.",
  "Cuando todos los Consejos están cerrados, la ronda queda cerrada sola.",
  "Después hay dos Excel: el concentrado de todos los Consejos y el detalle por Consejo, para auditar. Y el envío a monday.",
  "La asistencia se guarda una sola vez; después ya no se puede cambiar.",
]);

seccion("3 · Cómo contestan los alumnos");
pasos([
  "Abren la liga de su Consejo. No necesitan cuenta ni contraseña.",
  "Escriben su correo personal: el mismo con el que acceden a la plataforma de Euncet. Si no es de ese Consejo, el sistema los rechaza.",
  "Ven la lista de sus compañeros presentes (sin ellos mismos).",
  "Eligen quién fue el más relevante (100) y quién el menos relevante (60). Los demás quedan en 80.",
  "Envían. Mientras la evaluación esté abierta pueden corregir su respuesta.",
]);
nota("La liga es única por Consejo: quien tenga la liga de otro Consejo no puede votar en él, porque su correo no aparece en esa lista.");

seccion("4 · Cómo contesta el coach");
pasos([
  "Abre la liga coach de su Consejo.",
  "Escribe su correo de coach; el sistema verifica que sea el de ese Consejo.",
  "Primero marca el pase de lista: quién asistió y quién no. El ausente queda con 60 automático y no puede contestar.",
  "Después califica a los presentes: 100 al más relevante, 60 al menos, y el resto 80.",
  "Envía. Puede corregir mientras la evaluación esté abierta.",
]);

seccion("5 · La prueba de esta semana");
escribir("Se hace con el Consejo de prueba, que ya está creado en el sistema. Cuatro personas:", { size: 10.5 });
vinetas([
  "Coach: Lorena Espinoza — lespinoza@cedem.com.mx",
  "Galia Gil — ggil@cedem.com.mx",
  "Carlos Gtz — cgutierrez@cedem.com.mx",
  "Mario De La Mora — mdelamora@cedem.com.mx",
]);

escribir("Resultado esperado", { size: 10.5, font: negrita });
vinetas([
  "Galia 100 · Carlos 80 · Mario 60.",
  "Si algún número sale distinto, algo está mal y no se lanza.",
]);

escribir("Qué revisar al terminar", { size: 10.5, font: negrita });
pasos([
  "Panel del admin: los tres alumnos y el coach aparecen como contestados.",
  "Exportar Excel: tres renglones, con las mismas calificaciones.",
  "Enviar a monday: tres elementos con la Clave generada, sin duplicados. Si alguien corrige su voto y se vuelve a enviar, se actualiza el elemento, no se crea otro.",
  "Cerrar la ronda: debe permitirlo solo con el coach contestado, y después ya no debe dejar votar.",
]);

nota(
  "Esta prueba no afecta el lanzamiento real: la ronda de los cinco Consejos se crea aparte, con su propio periodo y fechas. El Consejo de prueba puede quedarse como está o eliminarse después."
);

pie();
const bytes = await pdf.save();
fs.writeFileSync(path.join(RAIZ, "docs", "guia-relevancia.pdf"), bytes);
console.log(`guia-relevancia.pdf · ${pdf.getPageCount()} páginas`);
