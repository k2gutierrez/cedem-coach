import { redirect } from "next/navigation";
import FormularioRonda from "@/componentes/FormularioRonda";
import { avanceDeRondas, consejoAbierto, listarRondas, rondaAbierta } from "@/lib/relevancia";
import { cerrarConsejoRelevancia, sincronizarRelevancia } from "@/acciones";
import { usuarioDePagina } from "@/lib/sesion";

export const instant = false;

export default async function Relevancia() {
  const usuario = await usuarioDePagina();
  if (usuario.rol !== "admin") redirect("/");

  const rondas = await listarRondas();
  const panel = await avanceDeRondas(rondas.map((r) => r.id));
  const detalle = rondas.map((r) => ({
    ronda: r,
    avance: panel.get(r.id)?.avance ?? [],
    faltan: panel.get(r.id)?.faltan ?? [],
  }));

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Encuesta de relevancia</h1>
        <p className="mt-1 text-[var(--texto-suave)]">
          Cada ronda evalúa un mes. Se abren las ligas por Consejo, contestan alumnos y coach, y al
          cerrar se congelan las calificaciones.
        </p>
      </header>

      <section className="tarjeta" style={{ padding: 26 }}>
        <h2 className="text-xl font-bold">Nueva ronda</h2>
        <p className="mb-4 mt-1 text-[var(--texto-suave)]">
          Las fechas se interpretan en hora de la Ciudad de México.
        </p>
        <FormularioRonda usados={rondas.filter((r) => !r.prueba).map((r) => r.periodo)} />
      </section>

      {detalle.length === 0 && (
        <div className="tarjeta text-[var(--texto-suave)]" style={{ padding: 20 }}>
          Todavía no hay rondas.
        </div>
      )}

      {detalle.map(({ ronda, avance, faltan }) => {
        const abierta = rondaAbierta(ronda);
        return (
          <section key={ronda.id} className="tarjeta" style={{ padding: 24 }}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-xl font-bold">
                {ronda.nombre} <span className="text-[var(--texto-suave)]">· {ronda.periodo}</span>
              </h2>
              <span
                className="etiqueta"
                style={{
                  background: ronda.estado === "cerrada" ? "#eef1f6" : abierta ? "#e6f6ec" : "#fff4e0",
                  color: ronda.estado === "cerrada" ? "#44506a" : abierta ? "#17663a" : "#8a5300",
                }}
              >
                {ronda.estado === "cerrada" ? "Cerrada" : abierta ? "Abierta" : "Fuera de fechas"}
              </span>
            </div>

            <p className="mt-1 text-sm text-[var(--texto-suave)]">
              Sin fecha límite: se cierra a mano, Consejo por Consejo.
            </p>

            <div className="mt-4 flex flex-col gap-2">
              {avance.map(({ consejo, alumnos, contestaron, coach }) => (
                <div key={consejo.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--borde)] pb-2 last:border-0">
                  <div>
                    <strong>{consejo.nombre}</strong>
                    <span className="ml-2 text-sm text-[var(--texto-suave)]">{consejo.coach_nombre}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <span className="text-[var(--texto-suave)]">
                      alumnos {contestaron}/{alumnos} · coach {coach ? "✅" : "—"}
                    </span>
                    {consejo.cerrada_en ? (
                      <span className="etiqueta" style={{ background: "#eef1f6", color: "#44506a" }}>
                        Cerrado
                      </span>
                    ) : (
                      <form action={cerrarConsejoRelevancia}>
                        <input type="hidden" name="rondaId" value={ronda.id} />
                        <input type="hidden" name="consejoId" value={consejo.id} />
                        <button
                          type="submit"
                          className="btn btn-suave"
                          disabled={!coach}
                          title={coach ? "Cerrar este Consejo" : "Falta que conteste el coach"}
                        >
                          {coach ? "Cerrar Consejo" : "Falta el coach"}
                        </button>
                      </form>
                    )}
                    <a className="underline" href={`/relevancia/${consejo.token}`} target="_blank" rel="noreferrer">
                      liga alumno
                    </a>
                    <a className="underline" href={`/relevancia/coach/${consejo.token}`} target="_blank" rel="noreferrer">
                      liga coach
                    </a>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              <a href={`/api/relevancia/excel?ronda=${ronda.id}`} className="btn btn-suave">
                ↓ Concentrado (todos los Consejos)
              </a>
              <a href={`/api/relevancia/excel?ronda=${ronda.id}&modo=detalle`} className="btn btn-suave">
                ↓ Detalle por Consejo
              </a>
              <form action={sincronizarRelevancia}>
                <input type="hidden" name="rondaId" value={ronda.id} />
                <button type="submit" className="btn btn-suave">
                  Enviar a monday
                </button>
              </form>

            </div>
          </section>
        );
      })}
    </div>
  );
}
