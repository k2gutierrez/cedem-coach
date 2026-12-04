import Link from "next/link";
import { AccionesSesion } from "@/componentes/AccionesAlumno";
import AnalizadorPendiente from "@/componentes/AnalizadorPendiente";
import AgendaMultiple from "@/componentes/AgendaMultiple";
import Anexos from "@/componentes/Anexos";
import BotonReanalizar from "@/componentes/BotonReanalizar";
import FormularioSubida from "@/componentes/FormularioSubida";
import { db } from "@/lib/supabase";
import { exigirUsuario } from "@/lib/sesion";

type Consejo = {
  id: string;
  coaches?: { nombre?: string } | null;
  fecha: string;
  hora: string | null;
  duracion_min: number;
  estado: string;
  resumen_ejecutivo: string | null;
  nota_coach: string | null;
};

export default async function Consejo() {
  const usuario = await exigirUsuario();

  let consulta = db
    .from("sesiones")
    .select("id, fecha, hora, duracion_min, estado, resumen_ejecutivo, nota_coach, coaches(nombre)")
    .eq("tipo", "consejo")
    .order("fecha", { ascending: false })
    .limit(120);

  if (usuario.rol !== "admin") consulta = consulta.eq("coach_id", usuario.id);

  const { data } = await consulta;
  const consejos = (data ?? []) as Consejo[];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Consejo</h1>
          <p className="mt-1 text-[var(--texto-suave)]">
            Sesiones con todos los alumnos del grupo. Sube su transcripción desde{" "}
            <Link href="/subir" className="underline">
              Subir sesión coaching
            </Link>{" "}
            eligiendo “Consejo”.
          </p>
        </div>
      </header>

      <section className="tarjeta" style={{ padding: 20 }}>
        <h2 className="text-lg font-bold">Subir la transcripción del Consejo</h2>
        <p className="mt-1 text-[var(--texto-suave)]">
          El Consejo es de todo el grupo: sube aquí la transcripción y el agente la analiza con lo que
          se habló entre todos.
        </p>
        <div className="mt-4">
          <FormularioSubida
            alumnos={[]}
            soloConsejo
            pendientes={(consejos ?? [])
              .filter((c) => c.estado !== "realizada")
              .map((c) => ({
                id: c.id,
                alumno_id: null,
                fecha: c.fecha,
                hora: c.hora,
                tipo: "consejo",
              }))}
          />
        </div>
      </section>

      <Anexos
        titulo="Documentos y notas del Consejo"
        ayuda="Fichas, acuerdos o documentos del grupo. Puedes subir varios: no se reemplazan entre sí."
      />

      <AgendaMultiple
        tipo="consejo"
        titulo="Agendar Consejos"
        ayuda="Puedes dejar agendados todos los Consejos del año: agrega una fecha por cada uno, por ejemplo el Consejo A y el Consejo B del mismo mes."
      />

      {consejos.length === 0 ? (
        <div className="tarjeta text-[var(--texto-suave)]">Todavía no hay Consejo registrado.</div>
      ) : (
        <ul className="flex flex-col gap-4">
          {consejos.map((c) => (
            <li key={c.id} className="tarjeta">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <strong className="text-lg">
                  {c.fecha} · Consejo
                  {usuario.rol === "admin" && c.coaches?.nombre ? ` · ${c.coaches.nombre}` : ""}
                </strong>
                <span className="etiqueta" style={{ background: "#e8f4fb", color: "#0b4d70" }}>
                  {c.estado === "realizada" ? "Realizado" : "Agendado"}
                </span>
              </div>

              {c.resumen_ejecutivo ? (
                <p className="mt-3">{c.resumen_ejecutivo}</p>
              ) : (
                c.estado === "realizada" && <AnalizadorPendiente sesionId={c.id} />
              )}

              {c.nota_coach && (
                <div className="mt-3 rounded-xl bg-[var(--fondo)] p-4">
                  <div className="text-sm font-bold uppercase tracking-wide text-[var(--texto-suave)]">
                    Seguimiento
                  </div>
                  <p className="mt-1">{c.nota_coach}</p>
                </div>
              )}

              <div className="mt-4 flex flex-wrap gap-2">
                <a href={`/api/calendario/${c.id}`} className="btn btn-suave" style={{ minHeight: 46 }} download>
                  ↓ Agregar a mi calendario (.ics)
                </a>
                <a
                  href={`/api/documentos/${c.id}/minuta`}
                  className="btn btn-suave"
                  style={{ minHeight: 46 }}
                  download
                >
                  Minuta PDF
                </a>
                <a
                  href={`/api/documentos/${c.id}/minuta-word`}
                  className="btn btn-suave"
                  style={{ minHeight: 46 }}
                  download
                >
                  Minuta Word
                </a>
                {c.estado === "realizada" && <BotonReanalizar sesionId={c.id} />}
              </div>

              <AccionesSesion
                id={c.id}
                alumnoId=""
                fecha={c.fecha}
                hora={c.hora}
                duracion={c.duracion_min}
                agendada={c.estado !== "realizada"}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const instant = false;
