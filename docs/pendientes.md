# Pendientes de CEDEM Coach

> Última actualización: 26 de octubre de 2026, después de la reunión con Galia y Lorena.
> Lo que ya está hecho vive en el README; esto es lo que falta.

## 1 · Presentación de junta técnica

Hecho (26 oct):

- **Alcance**: el botón pregunta si es **de este alumno** o **de todo el grupo**.
- **Información actualizada**: usa la minuta corregida por chat, no los hallazgos originales.
- El nombre del archivo incluye el alcance y la fecha.

Pendiente:

- **Ajustes por chat** de la presentación (requiere guardar una versión por coach; la columna
  `coaches.presentacion_ajustada` ya está en la migración 006, falta la lógica).
- El **guión de la junta técnica** de Galia; cuando llegue, se ajusta la estructura.

## 2 · Deep research al dar de alta

Lorena ya mandó el prompt completo y un brief de ejemplo (Productos Avilés). Validado lo técnico:

- **Funciona con la llave de DeepSeek que ya tenemos**, sin proveedor nuevo: su API compatible con
  Anthropic acepta la herramienta `web_search_20250305` y devuelve resultados reales con fuentes.
- **El problema es el tiempo**: un brief completo tarda 35 a 60 segundos y Amplify corta a los 30.

Plan para que quepa en el límite, en dos pasos desde el navegador:

1. `buscar`: una llamada de búsqueda que devuelve hechos y fuentes (10-15 s).
2. `redactar`: una segunda llamada, sin búsqueda, que escribe el brief con el prompt de Lorena y
   lo guarda (10-15 s).

Guardar en `alumnos.brief` (texto), `brief_fuentes` (jsonb) y `brief_actualizado` (fecha).
Botón "Generar brief" en la ficha del alumno + descarga en PDF. No se genera solo al dar de alta
para no bloquear el registro.

## 3 · Tareas de aplicación

- **Desmarcar** una tarea por chat (hoy solo se puede marcar).
- Reporte por coach y por alumno para el administrador, con filtros.
- Que el catálogo se pueda editar y dar de baja.

## 4 · Audio largo

- Hoy se procesa de una sola vez y el límite práctico son ~7 minutos.
- Para sesiones completas hace falta un proveedor asíncrono con webhook (AssemblyAI, Deepgram) o
  un worker siempre encendido. Estimado: una tarde.

## 5 · Administración

- Filtros por coach y por alumno en las vistas del admin.
- Supervisión de tareas de aplicación por grupo.

## 6 · Menores

- Subdominio en `cedem.com.mx` en lugar de la URL de Amplify.
- Revisar si conviene que el admin pueda crear usuarios desde la app (hoy es por terminal).
- Los videos del Consejo **no** van en la app: se acordó que se quedan en la plataforma de Euncet
  y se respaldan aparte, en un drive de la firma.

## 7 · Fase 2: project managers y consultores

Pendiente de diseñar. La idea planteada por la dirección:

- Usuarios con rol **project manager**, que gestionan clientes.
- Cada PM registra qué consultores (uno o varios) pueden acceder al expediente de cada cliente.
- Es un permiso por cliente, no por persona: el mismo consultor puede tener acceso a unos clientes
  y a otros no, y quien lo autoriza es el PM de ese cliente.

Modelo de permisos acordado (solo el administrador mueve estas piezas):

- El **administrador** asigna el cliente a un PM, cambia de PM y revoca el acceso.
- El **administrador** decide qué consultores entran a cada cliente (uno o varios).
- El **PM** trabaja los clientes que le asignaron; no puede asignarse clientes ni dar accesos.
- El **consultor** solo ve los clientes donde lo habilitaron; tampoco puede dar accesos.
- El **PM trabaja el expediente de su cliente igual que un coach el de su alumno**: sube
  transcripciones y documentos, genera minutas y documentos, y consulta al agente. Lo único que no
  puede es mover accesos.
- Todo movimiento queda con autor y fecha, para que la auditoría pueda reconstruirlo: quién asignó
  el cliente, quién dio o quitó acceso a un consultor, y cuándo.

Notas para cuando se aborde:

- No requiere mover datos: el material de la firma ya es global y las plantillas ya son de la
  coordinación. Lo nuevo es el rol y una tabla de accesos (cliente ↔ consultor).
- Habría que definir qué pasa si el PM cambia, y quién puede revocar un acceso.
- Los coaches actuales seguirían viendo solo a sus alumnos; el modelo de acceso nuevo convive.

### Interfaz del PM (distinta a la del coach)

- **No da de alta alumnos.** Da de alta a **los dueños** de la empresa cliente (una o varias personas).
- Tiene su propio **Consejo**, y además puede crear **Consejos por proyecto** (por ejemplo DECV,
  querencia, etc.) para llevar el control de cada proyecto con ese cliente.
- Puede **crear plantillas** para solicitar documentos (PDF u otros) con la información del cliente,
  y descargarlos, igual que la coordinación.
- Puede subir transcripciones y documentos del cliente, y consultar al agente.

### Modelo de datos acordado (fase 2)

Cuatro piezas, separadas de `alumnos` (que se queda como está para el máster):

1. **Cliente** — la empresa. El administrador le asigna uno o varios PM y habilita consultores.
2. **Personas del cliente** — los dueños y familiares que reciben coaching. Se dan de alta como se
   dan de alta los alumnos, con: nombre, papel en la familia (fundador, segunda o tercera
   generación), puesto, y si trabaja dentro o fuera de la empresa.
3. **Proyectos** — los frentes de trabajo con ese cliente: Consejo, Diseño de la Estrategia de
   Generación de Valor, Querencias, etc. Cada proyecto guarda sus minutas y su documentación.
4. **Sesiones** — de una persona (coaching individual) o de un proyecto (sesión de equipo o Consejo).

### Plantillas del PM

- Son **privadas**: cada PM crea las suyas y solo él las usa.
- Puede **compartirlas** para que el administrador las revise y las vuelva globales.

### Decisiones pendientes de definir

1. ¿Una sesión de coaching individual cuelga de la persona, y una de proyecto del proyecto? ¿O ambas
   cuelgan del cliente y solo se etiquetan?
2. ¿Un documento generado puede mezclar información de una persona y de un proyecto, o van separados?
3. ¿Los documentos del cliente los ve cualquiera de sus PM, o solo quien los generó?
