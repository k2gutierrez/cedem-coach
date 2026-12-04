"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

/** Vuelve a analizar una sesión con el prompt y el modelo actuales. */
export default function BotonReanalizar({ sesionId }: { sesionId: string }) {
  const router = useRouter();
  const [cargando, setCargando] = useState(false);

  async function reanalizar() {
    if (!confirm("Se volverá a generar la minuta de esta sesión. ¿Continuar?")) return;
    setCargando(true);
    const id = toast.loading("Releyendo la sesión completa… puede tardar medio minuto.");
    try {
      const r = await fetch("/api/sesiones/analizar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sesionId, forzar: true }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        toast.error(j.error || "No se pudo analizar.", { id, duration: 9000 });
        return;
      }
      toast.success("Minuta actualizada.", { id, duration: 6000 });
      router.refresh();
    } catch {
      toast.error("Se cortó la conexión. Intenta de nuevo.", { id, duration: 9000 });
    } finally {
      setCargando(false);
    }
  }

  return (
    <button
      type="button"
      className="btn btn-suave"
      style={{ minHeight: 46, fontSize: "0.95rem" }}
      onClick={() => void reanalizar()}
      disabled={cargando}
    >
      {cargando ? "Analizando…" : "↻ Volver a analizar"}
    </button>
  );
}
