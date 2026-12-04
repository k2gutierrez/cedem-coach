"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { agendarVarias, type EstadoAgenda } from "@/acciones";

type Fila = { fecha: string; hora: string; duracion: number };

const INICIAL: EstadoAgenda = {};

const hoy = () => new Date().toISOString().slice(0, 10);

export default function AgendaMultiple({
  tipo,
  alumnoId,
  titulo,
  ayuda,
  abierto = false,
}: {
  tipo: "consejo" | "individual";
  alumnoId?: string;
  titulo: string;
  ayuda: string;
  abierto?: boolean;
}) {
  const [estado, enviar, pendiente] = useActionState(agendarVarias, INICIAL);
  const form = useRef<HTMLFormElement>(null);
  const [filas, setFilas] = useState<Fila[]>([
    { fecha: hoy(), hora: "09:00", duracion: tipo === "consejo" ? 120 : 60 },
  ]);

  useEffect(() => {
    if (estado.ok) {
      toast.success(estado.ok);
      setFilas([{ fecha: hoy(), hora: "09:00", duracion: tipo === "consejo" ? 120 : 60 }]);
    }
    if (estado.error) toast.error(estado.error);
  }, [estado, tipo]);

  const cambiar = (i: number, campo: keyof Fila, valor: string | number) => {
    setFilas((prev) => prev.map((f, j) => (j === i ? { ...f, [campo]: valor } : f)));
  };

  const agregar = () => {
    const ultima = filas[filas.length - 1];
    setFilas((prev) => [...prev, { ...ultima, fecha: "" }]);
  };

  const quitar = (i: number) => setFilas((prev) => prev.filter((_, j) => j !== i));

  return (
    <details className="tarjeta" open={abierto}>
      <summary className="cursor-pointer text-lg font-bold">{titulo}</summary>
      <p className="mt-2 text-sm text-[var(--texto-suave)]">{ayuda}</p>

      <form ref={form} action={enviar} className="mt-4 flex flex-col gap-3">
        <input type="hidden" name="tipo" value={tipo} />
        {alumnoId && <input type="hidden" name="alumnoId" value={alumnoId} />}
        <input type="hidden" name="filas" value={JSON.stringify(filas)} />

        <div className="flex flex-col gap-2">
          {filas.map((fila, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2">
              <div className="campo">
                <label htmlFor={`fecha-${i}`}>Fecha {i + 1}</label>
                <input
                  id={`fecha-${i}`}
                  type="date"
                  value={fila.fecha}
                  onChange={(e) => cambiar(i, "fecha", e.target.value)}
                  required
                />
              </div>
              <div className="campo">
                <label htmlFor={`hora-${i}`}>Hora (CDMX)</label>
                <input
                  id={`hora-${i}`}
                  type="time"
                  value={fila.hora}
                  onChange={(e) => cambiar(i, "hora", e.target.value)}
                  required
                />
              </div>
              <div className="campo">
                <label htmlFor={`dur-${i}`}>Duración</label>
                <select
                  id={`dur-${i}`}
                  value={fila.duracion}
                  onChange={(e) => cambiar(i, "duracion", Number(e.target.value))}
                >
                  {[60, 90, 120, 150, 180, 210, 240].map((m) => (
                    <option key={m} value={m}>
                      {m % 60 === 0 ? `${m / 60} hora${m > 60 ? "s" : ""}` : `${Math.floor(m / 60)} h ${m % 60} min`}
                    </option>
                  ))}
                </select>
              </div>
              {filas.length > 1 && (
                <button
                  type="button"
                  className="btn btn-suave"
                  onClick={() => quitar(i)}
                  title="Quitar esta fecha"
                >
                  ✕
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-suave" onClick={agregar}>
            + Agregar otra fecha
          </button>
          <button type="submit" className="btn btn-primario" disabled={pendiente}>
            {pendiente
              ? "Agendando…"
              : `Agendar ${filas.length === 1 ? "1 sesión" : `${filas.length} sesiones`}`}
          </button>
        </div>
      </form>
    </details>
  );
}
