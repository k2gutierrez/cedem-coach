#!/usr/bin/env node
/** Cómo volver a generar una minuta. node scripts/guia-regenerar-minutas.mjs */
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
let y = ALTO - MARGEN - 52;

const limpio = (t) =>
  String(t).replace(/[\u2013\u2014]/g, "-").replace(/[\u201C\u201D]/g, '"').replace(/[^\x00-\xFF•]/g, "");

function asegurar(alto) {
  if (y - alto < 60) {
    pagina.drawText("Cómo volver a generar una minuta · MIEEF Coach · CEDEM", {
      x: MARGEN, y: 28, size: 7.8, font: normal, color: GRIS,
    });
    pagina = pdf.addPage([ANCHO, ALTO]);
    y = ALTO - MARGEN - 52;
    pagina.drawImage(logo, { x: MARGEN, y: ALTO - MARGEN - 18, width: 86, height: (86 * 177) / 400 });
  }
}

function escribir(texto, { size = 10.5, font = normal, color = NEGRO, sangria = 0 } = {}) {
  const palabras = limpio(texto).split(/\s+/).filter(Boolean);
  const interlinea = size * 1.45;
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
  salto(8);
  pagina.drawRectangle({ x: MARGEN, y: y - 5, width: 3, height: 13, color: CIAN });
  pagina.drawText(limpio(texto.toUpperCase()), { x: MARGEN + 10, y, size: 9.3, font: negrita, color: AZUL });
  y -= 22;
}

function pasos(items) {
  items.forEach((item, i) => {
    asegurar(30);
    pagina.drawText(`${i + 1}.`, { x: MARGEN + 4, y, size: 10, font: negrita, color: CIAN });
    escribir(item, { sangria: 20 });
  });
}

function vinetas(items) {
  for (const item of items) escribir(`•  ${item}`, { sangria: 6 });
}

/* Portada */
pagina.drawRectangle({ x: 0, y: ALTO - 132, width: ANCHO, height: 132, color: AZUL });
pagina.drawRectangle({ x: MARGEN - 10, y: ALTO - 122, width: 130, height: 56, color: rgb(1, 1, 1) });
pagina.drawImage(logo, { x: MARGEN, y: ALTO - 114, width: 110, height: (110 * 177) / 400 });

y = ALTO - 178;
escribir("Cómo volver a generar una minuta", { size: 21, font: negrita, color: AZUL });
salto(2);
escribir("Para coaches · 2 minutos", { size: 11, color: GRIS });
salto(10);

escribir(
  "Las minutas que se generaron antes de diciembre salieron cortas. Ahora la plataforma lee la sesión completa y escribe una minuta más profunda, con seguimiento y acuerdos. Ustedes pueden regenerar las suyas sin pedir ayuda."
);

seccion("Qué cambió");
vinetas([
  "La minuta lee toda la sesión, no solo el inicio.",
  "De 4 hallazgos de una línea pasamos a 8 o 14, cada uno con qué revisar en la siguiente sesión.",
  "El resumen ejecutivo va de 12 a 18 líneas y se agregan conclusiones.",
  "Los acuerdos van en tabla: qué se acordó, quién lo ejecuta y fecha promesa.",
]);

seccion("Cómo regenerarla");
pasos([
  "Entra a Alumnos y abre la ficha del alumno. Si es un Consejo, entra a Consejo.",
  "En la lista de sesiones busca la que quieres rehacer.",
  "Pulsa el botón “↻ Volver a analizar”, junto a Minuta PDF y Minuta Word.",
  "Confirma. Aparecerá “Releyendo la sesión completa… puede tardar medio minuto”.",
  "Espera a que diga “Minuta actualizada”. Luego descarga otra vez la minuta en PDF o Word.",
]);

seccion("Lo que debes saber");
vinetas([
  "La minuta anterior se reemplaza. Si la habías compartido, conviene avisar que hay versión nueva.",
  "Tarda entre 20 y 40 segundos porque lee la sesión completa.",
  "Puedes hacerlo todas las veces que quieras, con un límite de 20 análisis por hora.",
  "Las sesiones de Consejo también se pueden regenerar, desde la página de Consejo.",
]);
salto(4);
escribir(
  "Si el botón no aparece, es porque la sesión todavía no está marcada como realizada: primero hay que subir su transcripción.",
  { size: 9.5, font: cursiva, color: GRIS, sangria: 4 }
);

seccion("Si algo sale mal");
vinetas([
  "“Demasiados análisis en una hora”: espera unos minutos y vuelve a intentar.",
  "“La sesión no tiene texto que analizar”: falta la transcripción. Súbela primero.",
  "Un error de la inteligencia artificial: avisa a coordinación; suele ser la llave o el saldo.",
  "Si la minuta nueva te parece peor que la anterior, dilo: se ajusta el prompt, no se pierde nada.",
]);

asegurar(40);
salto(10);
escribir(
  "Regenerar no borra la transcripción ni los documentos: solo vuelve a escribir la minuta.",
  { size: 10.5, font: negrita, color: AZUL }
);

pagina.drawText("Cómo volver a generar una minuta · MIEEF Coach · CEDEM", {
  x: MARGEN, y: 28, size: 7.8, font: normal, color: GRIS,
});

fs.writeFileSync(path.join(RAIZ, "docs", "como-regenerar-minutas.pdf"), await pdf.save());
console.log(`como-regenerar-minutas.pdf · ${pdf.getPageCount()} páginas`);
