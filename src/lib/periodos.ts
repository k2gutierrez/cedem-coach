/** Periodos del programa. El nombre es el que se muestra y se guarda. */
export const PERIODOS = [
  { nombre: "Noviembre 26", periodo: "2026-11" },
  { nombre: "Dic. 26 y Ene. 27", periodo: "2026-12/2027-01" },
  { nombre: "Febrero 27", periodo: "2027-02" },
  { nombre: "Marzo 27", periodo: "2027-03" },
  { nombre: "Abril 27", periodo: "2027-04" },
  { nombre: "Mayo 27", periodo: "2027-05" },
  { nombre: "Junio 27", periodo: "2027-06" },
  { nombre: "Julio 27", periodo: "2027-07" },
  { nombre: "Agosto 27", periodo: "2027-08" },
] as const;

export function periodoPorCodigo(codigo: string) {
  return PERIODOS.find((p) => p.periodo === codigo) ?? null;
}
