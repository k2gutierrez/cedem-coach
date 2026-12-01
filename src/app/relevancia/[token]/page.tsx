import EvaluacionRelevancia from "@/componentes/EvaluacionRelevancia";

export const instant = false;

export default async function PaginaRelevancia({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col gap-6 px-5 py-10">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wider" style={{ color: "#0e63a6" }}>
          CEDEM · Evaluación de Relevancia
        </p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight">Evalúa a tu Consejo</h1>
        <p className="mt-2 text-[var(--texto-suave)]">
          Elige quién fue el más relevante y quién el menos relevante de tu Consejo. No puedes
          calificarte a ti.
        </p>
      </header>

      <EvaluacionRelevancia token={token} />
    </main>
  );
}
