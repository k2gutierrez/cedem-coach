"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

type Alumno = { nombre: string; email: string };

export default function CorregirAsistencia({
  rondaId,
  consejoId,
  alumnos,
  asistencia,
}: {
  rondaId: string;
  consejoId: string;
  alumnos: Alumno[];
  asistencia: Record<string, boolean>;
}) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [presentes, setPresentes] = useState<Record<string, boolean>>(asistencia ?? {});

  async function guardar() {
    setGuardando(true);
    const id = toast.loading("Corrigiendo la asistencia…");
    try {
      const r = await fetch("/api/relevancia/asistencia", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rondaId, consejoId, asistencia: presentes }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        toast.error(j.error || "No se pudo corregir.", { id, duration: 9000 });
        return;
      }
      toast.success("Asistencia corregida. Los alumnos ya pueden contestar.", { id, duration: 6000 });
      setAbierto(false);
      router.refresh();
    } catch {
      toast.error("Se cortó la conexión. Intenta de nuevo.", { id, duration: 9000 });
    } finally {
      setGuardando(false);
    }
  }

  if (!abierto) {
    return (
      <button type="button" className="btn btn-suave" onClick={() => setAbierto(true)}>
        Corregir asistencia
      </button>
    );
  }

  return (
    <div className="mt-3 w-full rounded-xl border border-[var(--borde)] p-3">
      <p className="text-sm font-semibold">¿Quién asistió realmente?</p>
      <div className="mt-2 flex flex-col gap-1">
        {alumnos.map((a) => {
          const email = a.email.toLowerCase();
          return (
            <label key={email} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={presentes[email] !== false}
                onChange={(e) => setPresentes((prev) => ({ ...prev, [email]: e.target.checked }))}
              />
              {a.nombre}
              <span className="text-[var(--texto-suave)]">
                {presentes[email] === false ? "ausente" : "presente"}
              </span>
            </label>
          );
        })}
      </div>
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn btn-primario" onClick={() => void guardar()} disabled={guardando}>
          {guardando ? "Guardando…" : "Guardar corrección"}
        </button>
        <button type="button" className="btn btn-suave" onClick={() => setAbierto(false)} disabled={guardando}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
