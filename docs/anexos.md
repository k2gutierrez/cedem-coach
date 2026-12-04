# Documentos y notas (anexos)

Cada coach tiene dos espacios para subir archivos y notas que **no son sesiones**:

- **Por alumno**, en su ficha: fichas con observaciones, acuerdos, diagnósticos.
- **Por Consejo**, en la página de Consejo: documentos del grupo.

## Reglas

- Se pueden subir **varios** documentos y notas; **no se reemplazan** entre sí.
- Cada archivo se convierte a texto con el mismo extractor de las sesiones (PDF, Word,
  audio, imagen o texto).
- El texto se **trocea en fragmentos de 1,200 caracteres** y cada fragmento se
  **vectoriza** con `text-embedding-3-small`, igual que el material de la firma.
- El agente consulta estos fragmentos **antes** de responder, y los cita como
  "notas del coach".

## Dónde vive

| Tabla | Qué guarda |
|---|---|
| `anexos` | Un renglón por documento o nota: dueño (coach), alumno, nombre, texto y archivo |
| `anexo_fragmentos` | Los trozos del texto, con su vector y su índice de palabras |

Funciones de búsqueda: `buscar_anexos` (por significado) y `buscar_anexos_texto` (por palabras).

## Límites

- 50 MB por archivo.
- El texto debe pasar de 40 caracteres; si no, se avisa que el archivo no tiene texto legible.

## Lo que no hace

- **No reemplaza**: subir dos veces el mismo archivo crea dos registros. Se borra a mano
  desde la lista.
- Las **sesiones acumulan**: si se sube otro archivo para el mismo alumno y fecha, el
  texto se **suma** al anterior y el archivo queda como anexo de esa sesión, con sus
  vectores.
