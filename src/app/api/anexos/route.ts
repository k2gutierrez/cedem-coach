import { NextResponse } from "next/server";
import { usuarioActual } from "@/lib/sesion";
import { LIMITE_BYTES } from "@/lib/ingesta";
import { ErrorIngesta } from "@/lib/extraer";
import { borrarAnexo, crearAnexo, listarAnexos, textoDeArchivo } from "@/lib/anexos";

export const maxDuration = 60;

/** Lista los documentos y notas de un alumno o del Consejo del coach. */
export async function GET(req: Request) {
  const usuario = await usuarioActual();
  if (!usuario) return NextResponse.json({ error: "Tu sesión venció." }, { status: 401 });

  const url = new URL(req.url);
  const alumnoId = url.searchParams.get("alumno");

  const anexos = await listarAnexos({
    coachId: usuario.rol === "admin" ? (url.searchParams.get("coach") || usuario.id) : usuario.id,
    alumnoId,
  });

  return NextResponse.json({ anexos });
}

/** Sube un archivo o guarda una nota. */
export async function POST(req: Request) {
  const usuario = await usuarioActual();
  if (!usuario) return NextResponse.json({ error: "Tu sesión venció." }, { status: 401 });

  try {
    const formulario = await req.formData();
    const alumnoId = String(formulario.get("alumnoId") || "") || null;
    const nota = String(formulario.get("nota") || "").trim();
    const archivo = formulario.get("archivo");

    let texto = nota;
    let nombre = "Nota";
    let datosArchivo: { nombre: string; mime: string; buffer: Buffer } | null = null;

    if (archivo instanceof File && archivo.size > 0) {
      if (archivo.size > LIMITE_BYTES) {
        return NextResponse.json({ error: "El archivo pasa de 50 MB." }, { status: 400 });
      }
      const buffer = Buffer.from(await archivo.arrayBuffer());
      const leido = await textoDeArchivo(buffer, archivo.name, archivo.type || "application/octet-stream");
      texto = [nota, leido].filter(Boolean).join("\n\n");
      nombre = archivo.name;
      datosArchivo = { nombre: archivo.name, mime: archivo.type || "application/octet-stream", buffer };
    }

    if (!texto.trim()) {
      return NextResponse.json({ error: "Escribe una nota o elige un archivo." }, { status: 400 });
    }

    // El documento pertenece al coach del alumno; el admin no se lo queda.
    let coachId = usuario.id;
    if (alumnoId) {
      const { data: alumno } = await (await import("@/lib/supabase")).db
        .from("alumnos")
        .select("coach_id")
        .eq("id", alumnoId)
        .maybeSingle();
      if (!alumno) return NextResponse.json({ error: "Ese alumno no existe." }, { status: 404 });
      if (usuario.rol !== "admin" && alumno.coach_id !== usuario.id) {
        return NextResponse.json({ error: "Ese alumno no es tuyo." }, { status: 403 });
      }
      coachId = alumno.coach_id;
    }

    const r = await crearAnexo({
      coachId,
      creadoPor: usuario.id,
      alumnoId,
      nombre,
      texto,
      archivo: datosArchivo,
    });

    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 500 });

    return NextResponse.json({ ok: true, id: r.id, fragmentos: r.fragmentos });
  } catch (e) {
    if (e instanceof ErrorIngesta) return NextResponse.json({ error: e.message }, { status: 400 });
    return NextResponse.json({ error: "No se pudo guardar el documento." }, { status: 500 });
  }
}

/** Borra un documento o nota del coach. */
export async function DELETE(req: Request) {
  const usuario = await usuarioActual();
  if (!usuario) return NextResponse.json({ error: "Tu sesión venció." }, { status: 401 });

  const id = new URL(req.url).searchParams.get("id") || "";
  const borrado = await borrarAnexo(id, usuario.rol === "admin" ? usuario.id : usuario.id);
  return NextResponse.json({ ok: borrado });
}
