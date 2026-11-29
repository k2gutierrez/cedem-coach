import Link from "next/link";
import FormularioAlumno from "@/componentes/FormularioAlumno";
import { paginaAlumnos, listarCoaches } from "@/lib/datos";
import { usuarioDePagina } from "@/lib/sesion";

export const instant = false;

export default async function Alumnos({
  searchParams,
}: {
  searchParams: Promise<{ pagina?: string }>;
}) {
  const usuario = await usuarioDePagina();
  const { pagina } = await searchParams;
  const { alumnos, total, pagina: actual, paginas } = await paginaAlumnos(usuario, Number(pagina) || 1);
  const coaches = usuario.rol === "admin" ? await listarCoaches() : [];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Alumnos</h1>
          <p className="mt-1 text-[var(--texto-suave)]">
            {alumnos.length === 0
              ? "Todavía no hay ninguno."
              : `${total} ${total === 1 ? "alumno" : "alumnos"} en acompañamiento${
                  paginas > 1 ? ` · página ${actual} de ${paginas}` : ""
                }.`}
          </p>
        </div>
        <Link href="/subir" className="btn btn-suave">
          ↑ Subir sesión coaching
        </Link>
      </header>

      <FormularioAlumno abierto={alumnos.length === 0} coaches={coaches} />

      {alumnos.length > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2">
          {alumnos.map((a) => (
            <li key={a.id}>
              <Link
                href={`/alumnos/${a.id}`}
                className="tarjeta block h-full no-underline transition hover:border-[var(--azul-claro)]"
              >
                <div className="text-lg font-bold">{a.nombre}</div>
                <div className="text-[var(--texto-suave)]">
                  {[a.cargo, a.empresa].filter(Boolean).join(" · ") || "Sin empresa registrada"}
                </div>
                {a.reto && (
                  <p className="mt-3 border-t border-[var(--borde)] pt-3 text-sm text-[var(--texto-suave)]">
                    Reto: {a.reto}
                  </p>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}

      {paginas > 1 && (
        <nav className="flex items-center justify-between gap-3">
          <a
            href={`/alumnos?pagina=${Math.max(1, actual - 1)}`}
            className={`btn btn-suave ${actual === 1 ? "pointer-events-none opacity-40" : ""}`}
          >
            ← Anterior
          </a>
          <span className="text-sm text-[var(--texto-suave)]">
            {actual} de {paginas}
          </span>
          <a
            href={`/alumnos?pagina=${Math.min(paginas, actual + 1)}`}
            className={`btn btn-suave ${actual === paginas ? "pointer-events-none opacity-40" : ""}`}
          >
            Siguiente →
          </a>
        </nav>
      )}
    </div>
  );
}
