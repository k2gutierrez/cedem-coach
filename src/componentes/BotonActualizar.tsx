"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

/** Refresca el estatus de la ronda sin recargar a mano. */
export default function BotonActualizar({ etiqueta = "Actualizar estatus" }: { etiqueta?: string }) {
  const router = useRouter();
  const [cargando, empezar] = useTransition();

  return (
    <button
      type="button"
      className="btn btn-suave"
      disabled={cargando}
      onClick={() => {
        empezar(() => {
          router.refresh();
          toast.success("Estatus actualizado.");
        });
      }}
    >
      {cargando ? "Actualizando…" : `⟳ ${etiqueta}`}
    </button>
  );
}
