import { NextResponse } from "next/server";
import { usuarioActual } from "@/lib/sesion";
import { borrarJunta, guardarJunta, listarJuntas } from "@/lib/juntas";
import { sincronizarJunta } from "@/lib/monday-juntas";

export const maxDuration = 60;

export async function GET() {
  const usuario = await usuarioActual();
  if (!usuario) return NextResponse.json({ error: "Tu sesión venció." }, { status: 401 });
  return NextResponse.json({ juntas: await listarJuntas(usuario) });
}

export async function POST(req: Request) {
  const usuario = await usuarioActual();
  if (!usuario) return NextResponse.json({ error: "Tu sesión venció." }, { status: 401 });

  try {
    const formulario = await req.formData();
    const fecha = String(formulario.get("fecha") || "");
    const titulo = String(formulario.get("titulo") || "");
    const archivo = formulario.get("archivo");

    let alumnos: string[] = [];
    try {
      alumnos = JSON.parse(String(formulario.get("alumnos") || "[]"));
    } catch {
      alumnos = [];
    }

    if (!(archivo instanceof File)) {
      return NextResponse.json({ error: "Elige el documento de la junta." }, { status: 400 });
    }

    const r = await guardarJunta({ usuario, fecha, titulo, alumnos, archivo });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });

    // Se manda a monday sin bloquear la respuesta si falla: queda en pendiente.
    const monday = await sincronizarJunta(r.id).catch(() => null);

    return NextResponse.json({
      ok: true,
      id: r.id,
      reemplazada: r.reemplazada,
      caracteres: r.caracteres,
      monday: monday?.ok ? "enviado" : "pendiente",
    });
  } catch (e) {
    console.error("[juntas] fallo:", e);
    return NextResponse.json({ error: "No se pudo guardar la junta." }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const usuario = await usuarioActual();
  if (!usuario) return NextResponse.json({ error: "Tu sesión venció." }, { status: 401 });

  const id = new URL(req.url).searchParams.get("id") || "";
  const borrada = await borrarJunta(id, usuario);
  return NextResponse.json({ ok: borrada });
}
