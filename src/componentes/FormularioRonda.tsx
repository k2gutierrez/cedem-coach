"use client";

import { useActionState } from "react";
import { crearRondaRelevancia, type EstadoRelevancia } from "@/acciones";

const INICIAL: EstadoRelevancia = {};

export default function FormularioRonda() {
  const [estado, accion, pendiente] = useActionState(crearRondaRelevancia, INICIAL);

  return (
    <form action={accion} className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="campo">
          <label htmlFor="r-nombre">Nombre de la ronda</label>
          <input id="r-nombre" name="nombre" placeholder="Noviembre 2026" required />
        </div>
        <div className="campo">
          <label htmlFor="r-periodo">Periodo</label>
          <input id="r-periodo" name="periodo" placeholder="2026-11" required />
        </div>
        <div className="campo">
          <label htmlFor="r-abre">Abre (hora de la Ciudad de México)</label>
          <input id="r-abre" name="abre" type="datetime-local" required />
        </div>
        <div className="campo">
          <label htmlFor="r-cierra">Cierra</label>
          <input id="r-cierra" name="cierra" type="datetime-local" required />
        </div>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="prueba" value="1" />
        Crear solo el Consejo de prueba (Lorena con Galia, Carlos y Mario)
      </label>

      {estado.error && <p className="text-sm font-semibold" style={{ color: "#a32217" }}>{estado.error}</p>}
      {estado.ok && <p className="text-sm font-semibold" style={{ color: "#17663a" }}>{estado.ok}</p>}

      <button type="submit" className="btn btn-primario justify-self-start" disabled={pendiente}>
        {pendiente ? "Creando…" : "Crear ronda"}
      </button>
    </form>
  );
}
