"use client";

import { useState } from "react";
import { toast } from "sonner";

type Participante = { nombre: string; email: string; presente: boolean };

type Cargado = {
  abierta: boolean;
  ronda: { nombre: string; periodo: string; cierra: string | null; estado: string };
  consejo: { nombre: string; coach: string };
  rol: "alumno" | "coach";
  email: string;
  participantes: Participante[];
  coachContesto: boolean;
  asistenciaRegistrada?: boolean;
  miVoto: Record<string, number> | null;
  miAsistencia: Record<string, boolean> | null;
};

export default function EvaluacionRelevancia({ token, coach = false }: { token: string; coach?: boolean }) {
  const [email, setEmail] = useState("");
  const [cargando, setCargando] = useState(false);
  const [datos, setDatos] = useState<Cargado | null>(null);
  const [votos, setVotos] = useState<Record<string, number>>({});
  // true = asistió. Se guarda así porque es lo que devuelve el servidor.
  const [presentesMarcados, setPresentesMarcados] = useState<Record<string, boolean>>({});
  const [listo, setListo] = useState(false);
  const [asistenciaGuardada, setAsistenciaGuardada] = useState(false);

  const llamar = async (cuerpo: Record<string, unknown>) => {
    const r = await fetch(`/api/relevancia/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...cuerpo, email }),
    });
    return { ok: r.ok, datos: (await r.json().catch(() => ({}))) as Record<string, unknown> };
  };

  const entrar = async () => {
    if (!email.trim()) return toast.error("Escribe tu correo.");
    setCargando(true);
    try {
      const { ok, datos: d } = await llamar({ accion: "cargar" });
      if (!ok) return toast.error(String(d.error || "No se pudo entrar."), { duration: 9000 });

      const info = d as unknown as Cargado;
      if (coach && info.rol !== "coach") {
        return toast.error("Este correo no es el del coach de este Consejo.");
      }
      setDatos(info);
      setVotos(info.miVoto ?? {});

      setAsistenciaGuardada(Boolean(info.asistenciaRegistrada));
      setPresentesMarcados(info.miAsistencia ?? {});
    } catch {
      toast.error("Se cortó la conexión. Intenta de nuevo.");
    } finally {
      setCargando(false);
    }
  };

  const guardarPaseDeLista = async () => {
    if (!datos) return;
    setCargando(true);
    try {
      const asistencia: Record<string, boolean> = {};
      for (const p of datos.participantes) asistencia[p.email] = presentesMarcados[p.email] !== false;

      const r = await fetch(`/api/relevancia/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accion: "asistencia", email, asistencia }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) return toast.error(j.error || "No se pudo guardar la asistencia.", { duration: 9000 });

      setAsistenciaGuardada(true);
      toast.success("Asistencia registrada. Ya no se puede cambiar.");
    } catch {
      toast.error("Se cortó la conexión. Intenta de nuevo.");
    } finally {
      setCargando(false);
    }
  };

  const enviar = async () => {
    if (!datos) return;
    setCargando(true);
    try {
      const { ok, datos: d } = await llamar({ accion: "votar", votos });
      if (!ok) return toast.error(String(d.error || "No se pudo guardar."), { duration: 9000 });

      setListo(true);
      toast.success("Guardado. Puedes corregirlo mientras la evaluación esté abierta.");
    } catch {
      toast.error("Se cortó la conexión. Intenta de nuevo.");
    } finally {
      setCargando(false);
    }
  };

  // Para el coach manda el pase de lista que está marcando ahora mismo;
  // para el alumno, la asistencia que registró el coach.
  const presentes = (datos?.participantes ?? []).filter((p) =>
    datos?.rol === "coach" ? presentesMarcados[p.email] !== false : p.presente
  );
  const evaluables =
    datos?.rol === "coach"
      ? presentes
      : presentes.filter((p) => p.email !== datos?.email);

  const marcar = (emailObjetivo: string, valor: 100 | 60) => {
    const nuevo: Record<string, number> = {};
    for (const p of evaluables) {
      nuevo[p.email] = p.email === emailObjetivo ? valor : 80;
    }
    // Conservar el otro extremo si ya estaba elegido
    const otro = valor === 100 ? 60 : 100;
    const previoOtro = Object.entries(votos).find(([e, v]) => v === otro && e !== emailObjetivo);
    if (previoOtro) nuevo[previoOtro[0]] = otro;
    setVotos(nuevo);
  };

  if (!datos) {
    return (
      <div className="tarjeta" style={{ padding: 24 }}>
        <label htmlFor="correo" className="text-sm font-semibold">
          {coach ? "Tu correo de coach" : "Tu correo personal"}
        </label>
        <p className="mt-1 text-sm text-[var(--texto-suave)]">
          {coach
            ? "El correo con el que damos seguimiento a tu Consejo."
            : "Ingresa el correo personal con el que accedes a la plataforma de Euncet."}
        </p>
        <input
          id="correo"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={coach ? "nombre@cedem.com.mx" : "tu@correo.com"}
          className="mt-2 w-full rounded-xl border border-[var(--borde)] p-3"
        />
        <button type="button" className="btn btn-primario mt-4" onClick={() => void entrar()} disabled={cargando}>
          {cargando ? "Entrando…" : "Entrar"}
        </button>
      </div>
    );
  }

  const cerrada = !datos.abierta || datos.ronda.estado === "cerrada";

  return (
    <div className="flex flex-col gap-5">
      <div className="tarjeta" style={{ padding: 20 }}>
        <strong className="text-lg">{datos.consejo.nombre}</strong>
        <p className="mt-1 text-sm text-[var(--texto-suave)]">
          {datos.ronda.nombre} ·{" "}
          {datos.ronda.cierra
            ? `cierra el ${new Date(datos.ronda.cierra).toLocaleString("es-MX", {
                dateStyle: "long",
                timeStyle: "short",
                timeZone: "America/Mexico_City",
              })}`
            : "abierta hasta que la coordinación la cierre"}
        </p>
        {cerrada && (
          <p className="mt-2 font-semibold" style={{ color: "#a32217" }}>
            La evaluación está cerrada. Gracias por participar.
          </p>
        )}
      </div>

      {datos.rol === "coach" && !cerrada && (
        <div className="tarjeta" style={{ padding: 20 }}>
          <h2 className="text-lg font-bold">1 · ¿Quién asistió?</h2>
          {asistenciaGuardada ? (
            <p className="mt-2 text-sm" style={{ color: "#17663a" }}>
              Asistencia registrada y cerrada: ya no se puede cambiar. Los alumnos ya pueden
              contestar.
            </p>
          ) : (
            <>
          <p className="mt-1 text-sm text-[var(--texto-suave)]">
            Se guarda una sola vez. El que marques como ausente no podrá contestar y su
            calificación queda fija.
          </p>
          <div className="mt-3 flex flex-col gap-2">
            {datos.participantes.map((p) => (
              <label key={p.email} className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={presentesMarcados[p.email] !== false}
                  onChange={(e) => {
                    const asistio = e.target.checked;
                    setPresentesMarcados((prev) => ({ ...prev, [p.email]: asistio }));
                    if (!asistio) {
                      setVotos((prev) => {
                        const copia = { ...prev };
                        delete copia[p.email];
                        return copia;
                      });
                    }
                  }}
                />
                <span>{p.nombre}</span>
                <span className="text-sm text-[var(--texto-suave)]">
                  {presentesMarcados[p.email] === false ? "ausente" : "presente"}
                </span>
              </label>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-primario mt-4"
            onClick={() => void guardarPaseDeLista()}
            disabled={cargando}
          >
            {cargando ? "Guardando…" : "Guardar asistencia"}
          </button>
            </>
          )}
        </div>
      )}

      {!cerrada && (datos.rol !== "coach" || asistenciaGuardada) && (
        <div className="tarjeta" style={{ padding: 20 }}>
          <h2 className="text-lg font-bold">
            {datos.rol === "coach" ? "2 · ¿Quién fue el más y el menos relevante?" : "¿Quién fue el más y el menos relevante?"}
          </h2>
          <p className="mt-1 text-sm text-[var(--texto-suave)]">
            Elige una sola persona en cada columna. No verás calificaciones: solo tu elección.
          </p>

          <div className="mt-4 flex flex-col gap-3">
            {evaluables.map((p) => {
              const valor = votos[p.email];
              return (
                <div key={p.email} className="flex flex-wrap items-center gap-3">
                  <span className="min-w-52">{p.nombre}</span>
                  <button
                    type="button"
                    className={`btn ${valor === 100 ? "btn-primario" : "btn-suave"}`}
                    onClick={() => marcar(p.email, 100)}
                  >
                    Más relevante
                  </button>
                  <button
                    type="button"
                    className={`btn ${valor === 60 ? "btn-primario" : "btn-suave"}`}
                    onClick={() => marcar(p.email, 60)}
                  >
                    Menos relevante
                  </button>
                </div>
              );
            })}
          </div>

          <button type="button" className="btn btn-primario mt-5" onClick={() => void enviar()} disabled={cargando}>
            {cargando ? "Guardando…" : listo ? "Guardar cambios" : "Enviar"}
          </button>
        </div>
      )}

      {listo && !cerrada && (
        <p className="text-sm text-[var(--texto-suave)]">
          Ya quedó registrado. Si te equivocaste, cambia tu elección y vuelve a guardar antes del cierre.
        </p>
      )}
    </div>
  );
}
