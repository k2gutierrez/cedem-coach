import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";
const env = Object.fromEntries(fs.readFileSync(".env.local","utf8").split("\n").map(l=>l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map(m=>[m[1],m[2]]));
const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const API = "http://127.0.0.1:3200";
const email = `temp.tem${Date.now()}@cedem.test`;
const { data: u } = await db.auth.admin.createUser({ email, password: "PruebaSegura123", email_confirm: true });
await db.from("coaches").insert({ id: u.user.id, nombre: "Admin Tema", email, rol: "admin" });
const tk = await fetch(`${env.SUPABASE_URL}/auth/v1/token?grant_type=password`, { method:"POST", headers:{apikey: env.SUPABASE_SERVICE_ROLE_KEY, "Content-Type":"application/json"}, body: JSON.stringify({ email, password:"PruebaSegura123" }) }).then((r) => r.json());

for (const [fecha, archivo] of [["2026-11-11", "/tmp/jc-2026-11-11.json"], ["2026-12-01", "/tmp/jc-2026-12-01.json"]]) {
  const { id } = JSON.parse(fs.readFileSync(archivo,"utf8"));
  const r = await fetch(`${API}/api/sesiones/analizar`, { method:"POST", headers:{ "Content-Type":"application/json", Cookie:`cedem_sesion=${tk.access_token}` }, body: JSON.stringify({ sesionId: id, forzar: true }) });
  const { data: t } = await db.from("tarea_sesion").select("abordada, evidencia, tareas(titulo)").eq("sesion_id", id).eq("abordada", true);
  console.log(`\n${fecha}: ${r.status} · tareas marcadas ${t?.length}`);
  for (const m of t ?? []) console.log("   -", m.tareas?.titulo, "\n     ", (m.evidencia ?? "").slice(0, 110));
  const pdf = await fetch(`${API}/api/documentos/${id}/minuta`, { headers: { Cookie: `cedem_sesion=${tk.access_token}` } });
  if (pdf.ok) fs.writeFileSync(`docs/minutas/${fecha}-jose-carlos-esquer-aguirre-${id.slice(0,6)}.pdf`, Buffer.from(await pdf.arrayBuffer()));
}
await db.from("coaches").delete().eq("id", u.user.id);
await db.auth.admin.updateUserById(u.user.id, { ban_duration: "876000h" });
