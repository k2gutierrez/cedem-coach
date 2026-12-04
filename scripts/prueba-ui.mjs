#!/usr/bin/env node
/**
 * Pruebas de interfaz con Chrome real (Playwright).
 *
 * Uso:
 *   node scripts/prueba-ui.mjs                 # contra http://127.0.0.1:3200
 *   node scripts/prueba-ui.mjs --url https://main.d3a7ay59eifi5o.amplifyapp.com
 *   node scripts/prueba-ui.mjs --solo agenda   # solo un grupo
 *
 * Requiere:
 *   - playwright-core instalado en ~/.cedem-tools/pw
 *   - Chrome instalado
 *   - .env.local con SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY
 *   - La app corriendo en la url indicada (compilada, no en modo dev)
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { createHmac } from "node:crypto";

const require = createRequire(import.meta.url);
const { chromium } = require(
  process.env.PW_PATH || path.join(process.env.HOME, ".cedem-tools", "pw", "node_modules", "playwright-core")
);
const { createClient } = require(path.join(process.cwd(), "node_modules", "@supabase/supabase-js"));

const argumentos = process.argv.slice(2);
const opcion = (nombre, defecto) => {
  const i = argumentos.indexOf(`--${nombre}`);
  return i >= 0 ? argumentos[i + 1] : defecto;
};

const URL_APP = opcion("url", "http://127.0.0.1:3200").replace(/\/$/, "");
const SOLO = opcion("solo", "");
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const CAPTURAS = "/tmp/pruebas-ui";

const env = Object.fromEntries(
  fs.readFileSync(".env.local", "utf8").split("\n")
    .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]])
);
const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const SECRETO = env.CALENDARIO_SECRETO || env.SUPABASE_SERVICE_ROLE_KEY;
const tokenConsejo = (id) => createHmac("sha256", SECRETO).update(`relevancia:${id}`).digest("hex").slice(0, 32);

fs.mkdirSync(CAPTURAS, { recursive: true });

const resultados = [];
const anotar = (nombre, ok, detalle = "") => {
  resultados.push({ nombre, ok, detalle });
  console.log(`${ok ? "✓" : "✗"} ${nombre}${detalle ? ` — ${detalle}` : ""}`);
};

/** Espera a que el botón de guardar vuelva a estar activo. */
async function esperarBotonListo(pagina, texto = /Guardar en el espacio/) {
  await pagina.waitForFunction(
    (patron) => {
      const boton = [...document.querySelectorAll("button")].find((b) => new RegExp(patron).test(b.textContent || ""));
      return Boolean(boton && !boton.disabled);
    },
    texto.source,
    { timeout: 20000 }
  );
}

/** Espera a que se cumpla una condición consultando la base. */
async function esperarBase(consulta, timeout = 20000) {
  const fin = Date.now() + timeout;
  while (Date.now() < fin) {
    const valor = await consulta();
    if (valor) return valor;
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

/** Espera a que salga un aviso con cierto texto (no el de "guardando"). */
async function esperarAviso(pagina, texto, timeout = 30000) {
  const aviso = pagina.locator("[data-sonner-toast]", { hasText: texto }).first();
  await aviso.waitFor({ timeout });
  return (await aviso.innerText()).replace(/\n/g, " ");
}

/** Crea un coach de prueba con un alumno; devuelve todo lo necesario. */
async function crearCoach() {
  const email = `prueba.ui${Date.now()}@cedem.test`;
  const { data: u, error } = await db.auth.admin.createUser({ email, password: "PruebaSegura123", email_confirm: true });
  if (error) throw new Error(error.message);

  await db.from("coaches").insert({ id: u.user.id, nombre: "Coach Prueba UI", email, rol: "coach" });
  const { data: alumno } = await db.from("alumnos")
    .insert({ coach_id: u.user.id, nombre: "Alumno Prueba UI", cargo: "Prueba", empresa: "Prueba", activo: true })
    .select("id").single();

  const tk = await fetch(`${env.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "PruebaSegura123" }),
  }).then((r) => r.json());

  return { coachId: u.user.id, alumnoId: alumno.id, token: tk.access_token, email };
}

async function borrarCoach(datos) {
  await db.from("sesiones").delete().eq("coach_id", datos.coachId);
  await db.from("alumnos").delete().eq("id", datos.alumnoId);
  await db.from("coaches").delete().eq("id", datos.coachId);
  await db.auth.admin.updateUserById(datos.coachId, { ban_duration: "876000h" });
}

/* ------------------------------------------------------------------ */
/* Grupos de prueba                                                    */
/* ------------------------------------------------------------------ */

async function pruebaAgenda(navegador) {
  const datos = await crearCoach();
  const contexto = await navegador.newContext({ viewport: { width: 1280, height: 1000 } });
  await contexto.addCookies([{ name: "cedem_sesion", value: datos.token, domain: new URL(URL_APP).hostname, path: "/" }]);
  const p = await contexto.newPage();

  try {
    await p.goto(`${URL_APP}/consejos`, { waitUntil: "networkidle" });
    await p.locator("summary", { hasText: "Agendar Consejos" }).first().click();
    await p.getByRole("button", { name: /Agregar otra fecha/ }).first().click();
    await p.getByRole("button", { name: /Agregar otra fecha/ }).first().click();
    const fechas = ["2027-06-10", "2027-06-17", "2027-09-08"];
    for (let i = 0; i < fechas.length; i += 1) await p.locator(`#fecha-${i}`).fill(fechas[i]);
    await p.getByRole("button", { name: /Agendar 3 sesiones/ }).click();

    const aviso = p.locator("[data-sonner-toast]").first();
    await aviso.waitFor({ timeout: 20000 });
    const texto = (await aviso.innerText()).replace(/\n/g, " ");
    anotar("Consejo: agendar 3 fechas", /3 sesiones agendadas/.test(texto), texto);

    const { count } = await db.from("sesiones").select("*", { count: "exact", head: true }).eq("coach_id", datos.coachId).eq("tipo", "consejo");
    anotar("Consejo: quedaron 3 en la base", count === 3, `${count} guardadas`);

    await p.goto(`${URL_APP}/alumnos/${datos.alumnoId}`, { waitUntil: "networkidle" });
    await p.locator("summary", { hasText: "Agendar sesiones de coaching" }).first().click();
    await p.getByRole("button", { name: /Agregar otra fecha/ }).first().click();
    await p.locator("#fecha-0").fill("2027-05-04");
    await p.locator("#fecha-1").fill("2027-07-06");
    await p.getByRole("button", { name: /Agendar 2 sesiones/ }).click();
    await p.waitForTimeout(2500);
    const texto2 = (await p.locator("[data-sonner-toast]").first().innerText().catch(() => "")).replace(/\n/g, " ");
    anotar("Alumno: agendar 2 fechas", /2 sesiones agendadas/.test(texto2), texto2);

    await p.screenshot({ path: `${CAPTURAS}/agenda.png` });
  } finally {
    await contexto.close();
    await borrarCoach(datos);
  }
}

async function pruebaAnexos(navegador) {
  const datos = await crearCoach();
  const contexto = await navegador.newContext({ viewport: { width: 1280, height: 1000 } });
  await contexto.addCookies([{ name: "cedem_sesion", value: datos.token, domain: new URL(URL_APP).hostname, path: "/" }]);
  const p = await contexto.newPage();

  try {
    await p.goto(`${URL_APP}/alumnos/${datos.alumnoId}`, { waitUntil: "networkidle" });
    await p.locator("summary", { hasText: "Documentos y notas del alumno" }).first().click();

    // 1) Una nota
    await p.locator("#anexo-nota").fill("Acuerdo: revisar el plan de expansión antes de diciembre.");
    await p.getByRole("button", { name: /Guardar en el espacio/ }).click();

    const uno = await esperarBase(async () => {
      const { count } = await db.from("anexos").select("*", { count: "exact", head: true }).eq("coach_id", datos.coachId);
      return count === 1 ? count : null;
    });
    anotar("Anexos: guardar nota", uno === 1, "1 documento");
    await esperarBotonListo(p);

    // 2) Un archivo, sin que se borre la nota
    await p.locator("#anexo-archivo").setInputFiles({
      name: "ficha.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "Ficha de observaciones del alumno. Avanzó en la tarea de aplicación 3 y pidió apoyo con el equipo comercial. " +
          "Se acordó revisar el flujo de caja en la siguiente sesión y presentar el plan de contratación antes de diciembre. " +
          "El alumno se comprometió a enviar el organigrama actualizado y las cifras del trimestre."
      ),
    });
    await p.getByRole("button", { name: /Guardar en el espacio/ }).click();

    const dos = await esperarBase(async () => {
      const { count } = await db.from("anexos").select("*", { count: "exact", head: true }).eq("coach_id", datos.coachId);
      return count === 2 ? count : null;
    });
    anotar("Anexos: guardar archivo sin borrar la nota", dos === 2, `${dos ?? "?"} documentos`);

    const { data: filas } = await db.from("anexos").select("nombre, origen").eq("coach_id", datos.coachId);
    anotar(
      "Anexos: queda uno de cada tipo",
      Boolean(filas?.some((f) => f.origen === "nota") && filas?.some((f) => f.origen === "archivo")),
      JSON.stringify(filas?.map((f) => f.origen))
    );

    // Los vectores se generan después de guardar: se espera a que estén todos.
    const listos = await esperarBase(async () => {
      const { data: propios } = await db.from("anexos").select("id").eq("coach_id", datos.coachId);
      const ids = (propios ?? []).map((x) => x.id);
      if (!ids.length) return null;
      const { data: frags } = await db.from("anexo_fragmentos").select("embedding").in("anexo_id", ids);
      if (!frags?.length) return null;
      const conVector = frags.filter((f) => f.embedding).length;
      return conVector === frags.length ? { total: frags.length, conVector } : null;
    });

    anotar("Anexos: se partieron en fragmentos", Boolean(listos && listos.total >= 2), `${listos?.total ?? 0} fragmentos`);
    anotar(
      "Anexos: con vector para el agente",
      Boolean(listos && listos.conVector > 0),
      `${listos?.conVector ?? 0}/${listos?.total ?? 0}`
    );

    await p.waitForTimeout(1500);
    await p.screenshot({ path: `${CAPTURAS}/anexos.png` });
  } finally {
    await contexto.close();
    await db.from("anexos").delete().eq("coach_id", datos.coachId);
    await borrarCoach(datos);
  }
}

async function pruebaRelevancia(navegador) {
  // Ronda de prueba con un Consejo de tres alumnos
  const { data: admin } = await db.from("coaches").select("id").eq("email", "lespinoza@cedem.com.mx").maybeSingle();
  const alumnos = [
    { nombre: "Alumno UI 1", email: "ui1@cedem.test" },
    { nombre: "Alumno UI 2", email: "ui2@cedem.test" },
    { nombre: "Alumno UI 3", email: "ui3@cedem.test" },
  ];
  const { data: ronda } = await db.from("rondas")
    .insert({ nombre: "Prueba UI", periodo: `prueba-ui-${Date.now()}`, creado_por: admin.id, prueba: true })
    .select("id").single();
  const { data: consejo } = await db.from("ronda_consejos").insert({
    ronda_id: ronda.id, clave: "C1", nombre: "Consejo UI", coach_email: "lespinoza@cedem.com.mx",
    coach_nombre: "Lorena Espinoza", alumnos, token: `tmp-${Date.now()}`,
  }).select("id").single();
  const token = tokenConsejo(consejo.id);
  await db.from("ronda_consejos").update({ token }).eq("id", consejo.id);

  const post = async (cuerpo) => {
    const r = await fetch(`${URL_APP}/api/relevancia/${token}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo),
    });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };

  const contexto = await navegador.newContext({ viewport: { width: 1100, height: 1000 } });
  const p = await contexto.newPage();

  try {
    // Un alumno no puede contestar antes del pase de lista
    await p.goto(`${URL_APP}/relevancia/${token}`, { waitUntil: "networkidle" });
    await p.locator("#correo").fill("ui1@cedem.test");
    await p.getByRole("button", { name: /^Entrar$/ }).click();
    await p.waitForTimeout(2500);
    const aviso = (await p.locator("[data-sonner-toast]").first().innerText().catch(() => "")).replace(/\n/g, " ");
    anotar("Relevancia: espera el pase de lista", /pasado lista|lista/i.test(aviso), aviso);
    await p.screenshot({ path: `${CAPTURAS}/relevancia-sin-lista.png` });

    // El coach pasa lista con un ausente
    const asist = { "ui1@cedem.test": true, "ui2@cedem.test": true, "ui3@cedem.test": false };
    const rAsist = await post({ accion: "asistencia", email: "lespinoza@cedem.com.mx", asistencia: asist });
    anotar("Relevancia: guardar asistencia", rAsist.status === 200, JSON.stringify(rAsist.json).slice(0, 80));

    const rCambio = await post({ accion: "asistencia", email: "lespinoza@cedem.com.mx", asistencia: { ...asist, "ui3@cedem.test": true } });
    anotar("Relevancia: la asistencia ya no se cambia", rCambio.status === 409, rCambio.json.error ?? "");

    // El alumno ausente no entra
    const rAusente = await post({ accion: "cargar", email: "ui3@cedem.test" });
    anotar("Relevancia: el ausente no contesta", rAusente.status === 403, rAusente.json.error ?? "");

    // Un presente contesta desde la interfaz
    await p.goto(`${URL_APP}/relevancia/${token}`, { waitUntil: "networkidle" });
    await p.locator("#correo").fill("ui1@cedem.test");
    await p.getByRole("button", { name: /^Entrar$/ }).click();
    await p.waitForTimeout(2500);
    await p.getByRole("button", { name: /Más relevante/ }).first().click();
    await p.getByRole("button", { name: /^Enviar$/ }).click();
    await p.waitForTimeout(2500);
    const aviso2 = (await p.locator("[data-sonner-toast]").first().innerText().catch(() => "")).replace(/\n/g, " ");
    anotar("Relevancia: el alumno contesta", /Guardado/i.test(aviso2), aviso2);
    await p.screenshot({ path: `${CAPTURAS}/relevancia-contestada.png` });
  } finally {
    await contexto.close();
    await db.from("rondas").delete().eq("id", ronda.id);
  }
}

/* ------------------------------------------------------------------ */
/* Ejecución                                                           */
/* ------------------------------------------------------------------ */

const navegador = await chromium.launch({ executablePath: CHROME, headless: true });

try {
  if (!SOLO || SOLO === "agenda") await pruebaAgenda(navegador);
  if (!SOLO || SOLO === "anexos") await pruebaAnexos(navegador);
  if (!SOLO || SOLO === "relevancia") await pruebaRelevancia(navegador);
} catch (e) {
  anotar("Error inesperado", false, String(e).slice(0, 300));
} finally {
  await navegador.close();
}

const fallas = resultados.filter((r) => !r.ok);
console.log(`\n${resultados.length - fallas.length}/${resultados.length} pruebas bien · capturas en ${CAPTURAS}`);
process.exit(fallas.length ? 1 : 0);
