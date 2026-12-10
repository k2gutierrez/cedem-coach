"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

type Junta = {
  id: string;
  coach_id: string;
  fecha: string;
  titulo: string;
  alumnos: { id: string; nombre: string }[];
  formato: string | null;
  nombre_archivo: string | null;
  caracteres: number;
  monday_estado: "pendiente" | "enviado" | "error";
  monday_error: string | null;
};

export default function Juntas({
  alumnoId,
  alumnos,
  esAdmin,
  coaches = [],
}: {
  alumnoId?: string;
  alumnos: { id: string; nombre: string }[];
  esAdmin?: boolean;
  coaches?: { id: string; nombre: string }[];
}) {
  const [juntas, setJuntas] = useState<Junta[]>([]);
  const [fecha, setFecha] = useState(new Date().toISOString().slice(0, 10));
  const [titulo, setTitulo] = useState("");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [etiquetados, setEtiquetados] = useState<string[]>(alumnoId ? [alumnoId] : []);
  const [subiendo, setSubiendo] = useState(false);
  const [enviando, setEnviando] = useState<string | null>(null);

  const cargar = async () => {
    const r = await fetch("/api/juntas");
    const j = (await r.json().catch(() => ({}))) as { juntas?: Junta[] };
    setJuntas(j.juntas ?? []);
  };

  useEffect(() => {
    void cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function subir() {
    if (!archivo) return toast.error("Elige el documento de la junta.");

    setSubiendo(true);
    const id = toast.loading("Guardando la junta y preparando la búsqueda…");
    try {
      const datos = new FormData();
      datos.set("fecha", fecha);
      datos.set("titulo", titulo);
      datos.set("alumnos", JSON.stringify(etiquetados));
      datos.set("archivo", archivo);

      const r = await fetch("/api/juntas", { method: "POST", body: datos });
      const j = (await r.json().catch(() => ({}))) as {
        error?: string;
        reemplazada?: boolean;
        caracteres?: number;
        monday?: string;
      };

      if (!r.ok) return toast.error(j.error || "No se pudo guardar la junta.", { id, duration: 9000 });

      toast.success(
        `${j.reemplazada ? "Junta reemplazada" : "Junta guardada"} · ${j.caracteres ?? 0} caracteres listos para el agente` +
          (j.monday === "enviado" ? " · enviada a monday" : " · quedó pendiente en monday"),
        { id, duration: 7000 }
      );

      setTitulo("");
      setArchivo(null);
      await cargar();
    } catch {
      toast.error("Se cortó la conexión. Intenta de nuevo.", { id, duration: 9000 });
    } finally {
      setSubiendo(false);
    }
  }

  async function reintentar(juntaId: string) {
    setEnviando(juntaId);
    const t = toast.loading("Reintentando el envío a monday…");
    try {
      const r = await fetch("/api/juntas/monday", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: juntaId }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string; archivo?: boolean };
      if (!r.ok || !j.archivo) {
        toast.error(j.error || "monday no aceptó el archivo. Intenta más tarde.", { id: t, duration: 9000 });
        return;
      }
      toast.success("Enviada a monday con su archivo.", { id: t });
      await cargar();
    } catch {
      toast.error("Se cortó la conexión.", { id: t, duration: 9000 });
    } finally {
      setEnviando(null);
    }
  }

  async function borrar(juntaId: string, nombre: string) {
    if (!confirm(`¿Borrar "${nombre}"? Se elimina también el archivo.`)) return;
    const t = toast.loading("Borrando…");
    const r = await fetch(`/api/juntas?id=${juntaId}`, { method: "DELETE" });
    if (!r.ok) {
      toast.error("No se pudo borrar.", { id: t });
      return;
    }
    toast.success("Borrada.", { id: t });
    await cargar();
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="tarjeta" style={{ padding: 22 }}>
        <h2 className="text-lg font-bold">Subir la junta técnica</h2>
        <p className="mt-1 text-sm text-[var(--texto-suave)]">
          Puedes subir PDF, PowerPoint, Word, texto o imágenes. Si vuelves a subir con la misma fecha y
          título, se reemplaza.
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="campo">
            <label htmlFor="j-fecha">Fecha de la junta</label>
            <input id="j-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </div>
          <div className="campo">
            <label htmlFor="j-titulo">Título (opcional)</label>
            <input id="j-titulo" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Caso de…" />
          </div>
          <div className="campo sm:col-span-2">
            <label htmlFor="j-archivo">Documento</label>
            <input
              id="j-archivo"
              type="file"
              onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
              accept=".pdf,.pptx,.docx,.txt,.md,.png,.jpg,.jpeg,.webp"
            />
          </div>
        </div>

        {alumnos.length > 0 && (
          <div className="mt-4">
            <p className="text-sm font-semibold">Alumnos del caso (opcional)</p>
            <div className="mt-2 grid gap-1 sm:grid-cols-2">
              {alumnos.map((a) => (
                <label key={a.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={etiquetados.includes(a.id)}
                    onChange={(e) =>
                      setEtiquetados((prev) =>
                        e.target.checked ? [...prev, a.id] : prev.filter((x) => x !== a.id)
                      )
                    }
                  />
                  {a.nombre}
                </label>
              ))}
            </div>
          </div>
        )}

        <button type="button" className="btn btn-primario mt-5" onClick={() => void subir()} disabled={subiendo}>
          {subiendo ? "Guardando…" : "Guardar junta"}
        </button>
      </section>

      <section className="tarjeta" style={{ padding: 22 }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Juntas técnicas</h2>
          {esAdmin && juntas.some((j) => j.monday_estado !== "enviado") && (
            <button
              type="button"
              className="btn btn-suave"
              disabled={enviando === "pendientes"}
              onClick={async () => {
                setEnviando("pendientes");
                const t = toast.loading("Reenviando las pendientes a monday…");
                const r = await fetch("/api/juntas/monday", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ pendientes: true }),
                });
                const j = (await r.json().catch(() => ({}))) as { enviadas?: number; con_error?: number };
                if (!r.ok) toast.error("No se pudo reenviar.", { id: t, duration: 8000 });
                else toast.success(`Enviadas ${j.enviadas ?? 0} · con error ${j.con_error ?? 0}`, { id: t, duration: 8000 });
                setEnviando(null);
                await cargar();
              }}
            >
              {enviando === "pendientes" ? "Reenviando…" : "Reenviar pendientes a monday"}
            </button>
          )}
        </div>
        {juntas.length === 0 ? (
          <p className="mt-2 text-[var(--texto-suave)]">Todavía no hay juntas registradas.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-3">
            {juntas.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--borde)] pb-3 last:border-0">
                <div>
                  <strong>{j.titulo}</strong>
                  <div className="text-sm text-[var(--texto-suave)]">
                    {new Date(`${j.fecha}T12:00:00`).toLocaleDateString("es-MX", { dateStyle: "long" })}
                    {esAdmin && coaches.length ? ` · ${coaches.find((c) => c.id === j.coach_id)?.nombre ?? "—"}` : ""}
                    {j.alumnos?.length ? ` · ${j.alumnos.map((a) => a.nombre).join(", ")}` : ""}
                  </div>
                  <div className="text-xs text-[var(--texto-suave)]">
                    {(j.formato ?? "").toUpperCase()} · {j.caracteres.toLocaleString("es-MX")} caracteres
                    {j.monday_estado === "enviado" ? " · en monday" : j.monday_estado === "error" ? " · monday con error" : " · monday pendiente"}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a className="btn btn-suave" href={`/api/juntas/archivo?id=${j.id}`} target="_blank" rel="noreferrer">
                    Ver archivo
                  </a>
                  {j.monday_estado !== "enviado" && (
                    <button
                      type="button"
                      className="btn btn-suave"
                      onClick={() => void reintentar(j.id)}
                      disabled={enviando === j.id}
                    >
                      {enviando === j.id ? "Enviando…" : "Reintentar monday"}
                    </button>
                  )}
                  <button type="button" className="btn btn-suave" onClick={() => void borrar(j.id, j.titulo)}>
                    Borrar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
