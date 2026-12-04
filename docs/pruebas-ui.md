# Pruebas de interfaz con Chrome

Las pantallas se prueban con **Playwright manejando Chrome de verdad**, no solo por API.
Así se detecta lo que la API no ve: formularios que no reaccionan, avisos que no salen,
botones deshabilitados o textos que confunden.

## Requisitos (una sola vez)

```bash
mkdir -p ~/.cedem-tools/pw && npm i --prefix ~/.cedem-tools/pw playwright-core
```

No se instala dentro del proyecto: así no pesa en el repositorio ni en el build de Amplify.

## Cómo correrlas

```bash
# 1) compilar y levantar la app en modo producción, en otra terminal
npm run build && npx next start -p 3200

# 2) correr las pruebas
node scripts/prueba-ui.mjs

# solo un grupo
node scripts/prueba-ui.mjs --solo agenda
node scripts/prueba-ui.mjs --solo relevancia

# contra producción
node scripts/prueba-ui.mjs --url https://main.d3a7ay59eifi5o.amplifyapp.com
```

Las capturas quedan en `/tmp/pruebas-ui/`.

## Qué prueba hoy

| Grupo | Casos |
|---|---|
| **agenda** | Agendar 3 Consejos con dos fechas el mismo mes; que queden en la base; agendar 2 sesiones individuales desde la ficha del alumno |
| **relevancia** | Que el alumno espere el pase de lista; guardar asistencia; que la asistencia no se pueda cambiar; que el ausente no conteste; que un presente vote desde la pantalla |

Cada prueba crea su propio coach, alumno y ronda, y **los borra al terminar**. Si algo falla,
el script sale con código 1 para que se note.

## Cuándo correrlas

Antes de decir que una pantalla quedó lista. En particular después de tocar:

- formularios de agenda,
- evaluación de relevancia (asistencia, votos, cierre),
- cualquier pantalla con avisos emergentes.

## Nota sobre el servidor de desarrollo

En `next dev` el canal de recarga puede fallar y los botones dejan de responder
sin que sea un error de la app. Por eso las pruebas corren contra la versión compilada.
