"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

export default function BotonCerrarConsejo({
  rondaId,
  consejoId,
  nombre,
}: {
  rondaId: string;
  consejoId: string;
  nombre: string;
}) {
  const router = useRouter();
  const [cerrando, setCerrando] = useState(false);

  async function cerrar() {
    setCerrando(true);
    const id = toast.loading(`Cerrando ${nombre}…`);
    try {
      const r = await fetch("/api/relevancia/cerrar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rondaId, consejoId }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        toast.error(j.error || "No se pudo cerrar el Consejo.", { id, duration: 9000 });
        return;
      }
      toast.success(`${nombre} cerrado: calificaciones congeladas.`, { id, duration: 6000 });
      router.refresh();
    } catch {
      toast.error("Se cortó la conexión. Intenta de nuevo.", { id, duration: 9000 });
    } finally {
      setCerrando(false);
    }
  }

  return (
    <button type="button" className="btn btn-suave" onClick={() => void cerrar()} disabled={cerrando}>
      {cerrando ? "Cerrando…" : "Cerrar Consejo"}
    </button>
  );
}
