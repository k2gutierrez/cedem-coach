"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

type Anexo = {
  id: string;
  nombre: string;
  origen: "archivo" | "nota";
  caracteres: number;
  creado_en: string;
};

export default function Anexos({
  alumnoId,
  titulo,
  ayuda,
}: {
  alumnoId?: string;
  titulo: string;
  ayuda: string;
}) {
  const [anexos, setAnexos] = useState<Anexo[]>([]);
  const [nota, setNota] = useState("");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);

  const cargar = async () => {
    const r = await fetch(`/api/anexos${alumnoId ? `?alumno=${alumnoId}` : ""}`);
    const j = (await r.json().catch(() => ({}))) as { anexos?: Anexo[] };
    setAnexos(j.anexos ?? []);
  };

  useEffect(() => {
    void cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alumnoId]);

  async function subir() {
    if (!archivo && !nota.trim()) {
      toast.error("Escribe una nota o elige un archivo.");
      return;
    }

    setSubiendo(true);
    const id = toast.loading("Guardando y preparando la búsqueda…");
    try {
      const datos = new FormData();
      if (alumnoId) datos.set("alumnoId", alumnoId);
      if (nota.trim()) datos.set("nota", nota.trim());
      if (archivo) datos.set("archivo", archivo);

      const r = await fetch("/api/anexos", { method: "POST", body: datos });
      const j = (await r.json().catch(() => ({}))) as { error?: string; fragmentos?: number };

      if (!r.ok) {
        toast.error(j.error || "No se pudo guardar.", { id, duration: 9000 });
        return;
      }

      toast.success(
        `Guardado${j.fragmentos ? ` · ${j.fragmentos} fragmentos listos para el agente` : ""}.`,
        { id, duration: 6000 }
      );
      setNota("");
      setArchivo(null);
      if (entrada.current) entrada.current.value = "";
      await cargar();
    } catch {
      toast.error("Se cortó la conexión. Intenta de nuevo.", { id, duration: 9000 });
    } finally {
      setSubiendo(false);
    }
  }

  async function borrar(id: string, nombre: string) {
    if (!confirm(`¿Borrar "${nombre}"? Esta acción no se puede deshacer.`)) return;
    const t = toast.loading("Borrando…");
    const r = await fetch(`/api/anexos?id=${id}`, { method: "DELETE" });
    if (!r.ok) {
      toast.error("No se pudo borrar.", { id: t });
      return;
    }
    toast.success("Borrado.", { id: t });
    await cargar();
  }

  return (
    <section className="tarjeta" style={{ padding: 22 }}>
      <details>
        <summary className="cursor-pointer text-lg font-bold">{titulo}</summary>
        <p className="mt-2 text-sm text-[var(--texto-suave)]">{ayuda}</p>

        <div className="mt-4 grid gap-3">
          <div className="campo">
            <label htmlFor="anexo-nota">Nota</label>
            <textarea
              id="anexo-nota"
              rows={3}
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              placeholder="Observaciones, acuerdos, pendientes…"
            />
          </div>

          <div className="campo">
            <label htmlFor="anexo-archivo">Archivo (opcional)</label>
            <input
              ref={entrada}
              id="anexo-archivo"
              type="file"
              onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
              accept=".pdf,.docx,.txt,.md,.vtt,.srt,.m4a,.mp3,.wav,.mp4,.aac,.ogg,.opus,.png,.jpg,.jpeg,.webp"
            />
          </div>

          <button type="button" className="btn btn-primario justify-self-start" onClick={() => void subir()} disabled={subiendo}>
            {subiendo ? "Guardando…" : "Guardar en el espacio"}
          </button>
        </div>

        {anexos.length > 0 && (
          <ul className="mt-5 flex flex-col gap-2">
            {anexos.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--borde)] pb-2 last:border-0">
                <div>
                  <strong className="text-sm">{a.nombre}</strong>
                  <div className="text-xs text-[var(--texto-suave)]">
                    {a.origen === "nota" ? "Nota" : "Archivo"} · {a.caracteres.toLocaleString("es-MX")} caracteres ·{" "}
                    {new Date(a.creado_en).toLocaleString("es-MX", {
                      dateStyle: "medium",
                      timeStyle: "short",
                      timeZone: "America/Mexico_City",
                    })}
                  </div>
                </div>
                <button type="button" className="btn btn-suave" onClick={() => void borrar(a.id, a.nombre)}>
                  Borrar
                </button>
              </li>
            ))}
          </ul>
        )}
      </details>
    </section>
  );
}
