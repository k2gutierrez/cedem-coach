"use client";

import { useState } from "react";
import { toast } from "sonner";

export default function AccionesRelevancia({
  rondaId,
  periodo,
}: {
  rondaId: string;
  periodo: string;
}) {
  const [enviando, setEnviando] = useState(false);
  const [bajando, setBajando] = useState<string | null>(null);

  async function enviarAMonday() {
    setEnviando(true);
    const id = toast.loading("Enviando a monday…");
    try {
      const r = await fetch("/api/relevancia/sincronizar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rondaId }),
      });
      const j = (await r.json().catch(() => ({}))) as {
        creados?: number;
        actualizados?: number;
        error?: string;
      };

      if (!r.ok) {
        toast.error(j.error || "monday no aceptó el envío.", { id, duration: 9000 });
        return;
      }

      toast.success(
        `monday quedó al día: ${j.creados ?? 0} nuevos y ${j.actualizados ?? 0} actualizados.`,
        { id, duration: 6000 }
      );
    } catch {
      toast.error("Se cortó la conexión con monday. Intenta de nuevo.", { id, duration: 9000 });
    } finally {
      setEnviando(false);
    }
  }

  async function descargar(modo: "concentrado" | "detalle" | "ligas") {
    setBajando(modo);
    const id = toast.loading(
      modo === "detalle"
        ? "Armando el detalle por Consejo…"
        : modo === "ligas"
          ? "Armando el archivo de ligas…"
          : "Armando el concentrado…"
    );
    try {
      const url =
        modo === "detalle"
          ? `/api/relevancia/excel?ronda=${rondaId}&modo=detalle`
          : modo === "ligas"
            ? `/api/relevancia/excel?ronda=${rondaId}&modo=ligas`
            : `/api/relevancia/excel?ronda=${rondaId}`;

      const r = await fetch(url);
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        toast.error(j.error || "No se pudo generar el Excel.", { id, duration: 9000 });
        return;
      }

      const blob = await r.blob();
      const enlace = document.createElement("a");
      enlace.href = URL.createObjectURL(blob);
      enlace.download = `relevancia-${modo}-${periodo}.xlsx`;
      document.body.appendChild(enlace);
      enlace.click();
      enlace.remove();
      URL.revokeObjectURL(enlace.href);

      toast.success(
        modo === "detalle"
          ? "Excel descargado: una pestaña por Consejo."
          : modo === "ligas"
            ? "Ligas descargadas: una hoja por coach y otra por alumno."
            : "Concentrado descargado.",
        { id, duration: 5000 }
      );
    } catch {
      toast.error("No se pudo descargar el Excel. Intenta de nuevo.", { id, duration: 9000 });
    } finally {
      setBajando(null);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        className="btn btn-suave"
        onClick={() => void descargar("ligas")}
        disabled={bajando !== null}
      >
        {bajando === "ligas" ? "Generando…" : "↓ Ligas por Consejo"}
      </button>
      <button
        type="button"
        className="btn btn-suave"
        onClick={() => void descargar("concentrado")}
        disabled={bajando !== null}
      >
        {bajando === "concentrado" ? "Generando…" : "↓ Concentrado (todos los Consejos)"}
      </button>

      <button
        type="button"
        className="btn btn-suave"
        onClick={() => void descargar("detalle")}
        disabled={bajando !== null}
      >
        {bajando === "detalle" ? "Generando…" : "↓ Detalle por Consejo"}
      </button>

      <button
        type="button"
        className="btn btn-suave"
        onClick={() => void enviarAMonday()}
        disabled={enviando}
      >
        {enviando ? "Enviando…" : "Enviar a monday"}
      </button>
    </div>
  );
}
