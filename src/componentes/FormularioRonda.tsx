"use client";

import { useActionState } from "react";
import { crearRondaRelevancia, type EstadoRelevancia } from "@/acciones";
import { PERIODOS } from "@/lib/periodos";

const INICIAL: EstadoRelevancia = {};

export default function FormularioRonda({ usados }: { usados: string[] }) {
  const [estado, accion, pendiente] = useActionState(crearRondaRelevancia, INICIAL);

  return (
    <form action={accion} className="grid gap-4">
      <div className="campo">
        <label htmlFor="r-periodo">Nombre de la ronda</label>
        <select id="r-periodo" name="periodo" defaultValue="">
          <option value="" disabled>
            Elige el periodo
          </option>
          {PERIODOS.map((p) => {
            const usado = usados.includes(p.periodo);
            return (
              <option key={p.periodo} value={p.periodo} disabled={usado}>
                {p.nombre}
                {usado ? " — ya tiene ronda" : ""}
              </option>
            );
          })}
        </select>
        <p className="text-sm text-[var(--texto-suave)]">
          Los periodos ya usados no se pueden volver a elegir. Si marcas abajo el Consejo de
          prueba, el periodo no hace falta.
        </p>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="prueba" value="1" />
        Crear solo el Consejo de prueba (se puede repetir cuantas veces quieras)
      </label>

      {estado.error && <p className="text-sm font-semibold" style={{ color: "#a32217" }}>{estado.error}</p>}
      {estado.ok && <p className="text-sm font-semibold" style={{ color: "#17663a" }}>{estado.ok}</p>}

      <button type="submit" className="btn btn-primario justify-self-start" disabled={pendiente}>
        {pendiente ? "Creando…" : "Crear ronda"}
      </button>
    </form>
  );
}
