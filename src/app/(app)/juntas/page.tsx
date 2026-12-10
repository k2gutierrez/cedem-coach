import Juntas from "@/componentes/Juntas";
import { db } from "@/lib/supabase";
import { usuarioDePagina } from "@/lib/sesion";

export const instant = false;

export default async function PaginaJuntas() {
  const usuario = await usuarioDePagina();

  let consulta = db.from("alumnos").select("id, nombre").eq("activo", true).order("nombre");
  if (usuario.rol !== "admin") consulta = consulta.eq("coach_id", usuario.id);
  const { data: alumnos } = await consulta;

  const { data: coaches } = await db.from("coaches").select("id, nombre");

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Juntas técnicas</h1>
        <p className="mt-1 text-[var(--texto-suave)]">
          El documento que presentaste en la junta técnica, con el caso que se expuso. Queda disponible
          para el agente y para coordinación.
        </p>
      </header>

      <Juntas
        alumnos={(alumnos ?? []).map((a) => ({ id: a.id, nombre: a.nombre }))}
        esAdmin={usuario.rol === "admin"}
        nombreCoach={(id) => (coaches ?? []).find((c) => c.id === id)?.nombre ?? "—"}
      />
    </div>
  );
}
