# REVERTIR — Contingencia por restricción de egress en Supabase

> **Fecha límite: 4 de diciembre de 2026.**
> Todo lo descrito aquí es temporal y debe retirarse. Si no se retira, el código
> deja de funcionar por sí solo (caducidad incorporada), pero los archivos y las
> variables siguen ahí y hay que limpiarlos.

## ESTADO DE LA REVERSION — 2026-12-08

La restriccion se levanto: los cinco servicios de Supabase estan
`ACTIVE_HEALTHY`, Auth responde y Storage sirve. Esto es lo que ya se hizo y lo
que queda.

| Paso | Estado | Nota |
|---|---|---|
| PASO 1 comprobar Supabase | **hecho** | 200 en PostgREST con la `ANON_KEY` real de produccion |
| PASO 4-BIS devolver las imagenes | **hecho** | 70 filas revertidas en una transaccion. 0 apuntan ya a `/cms-rescate/`. Las 228 URLs originales de Storage responden 200 |
| PASO 2 quitar las variables | **hecho en Vercel** | 24 variables borradas (8 x production/preview/development). **Falta el despliegue**: Vercel no aplica el cambio hasta que se construye de nuevo |
| Cron de `vercel.json` | **hecho** | entrada `crons` eliminada |
| `temp-forward-emails.yml` | **hecho** | eliminado. Se comprobo que la ingesta de correo al CRM nunca se detuvo, asi que el reenvio a Gmail ya no hacia falta |
| `backup.yml` | **hecho** | repartido en diario (base, ~3,4 MB) y domingos (+ Storage, 198 MB). Ver abajo |
| PASO 6 recuperar adjuntos | **innecesario** | 0 correos con `storage_path` nulo o error de ingesta entre el 27-nov y hoy. No se perdio ningun adjunto |
| PASO 2 en `.env.local` | pendiente | ojo: `scripts/email/reingest.mjs` lee `SUPABASE_DB_*` de ahi y se conserva |
| PASO 3 borrar ficheros | pendiente | hacerlo en **un solo commit** con el PASO 4: el orden del runbook deja el repo sin compilar entre ambos |
| PASO 4 revertir el codigo | pendiente | |
| PASO 5 `npm uninstall pg` | pendiente | despues de borrar `lib/db/pg/` |
| Borrar `public/cms-rescate/` | pendiente | en un despliegue **posterior** al que devuelve las URLs, no en el mismo |
| Rotar credenciales | pendiente | ver la seccion de abajo |

### Lo que NO era la causa raiz

El arreglo del buzon (`dd69642`) **no reduce el egress**: recorta el cuerpo de
los correos en el servidor de Next, *despues* de que Supabase ya envio los
bytes. El consumidor dominante era `backup.yml`, medido el 2026-12-08:

```
Storage                198,3 MB x 30 dias = 5,81 GB/mes
Volcado de la base      35,0 MB x 30 dias = 1,05 GB/mes
                                     total  6,86 GB/mes   cuota 5,5 GB
```

De los 35,0 MB del volcado, **31,6 MB eran las tablas `obs_*`** del propio
monitor (el 90%), que crecen 5.664 filas al dia por un `pg_cron` cada 30
minutos. Leads, cotizaciones, correos y CMS caben en 3,4 MB.

Corregido: `--exclude-table-data='public.obs_*'` y Storage solo los domingos.
Quedo en **0,93 GB/mes, el 17% de la cuota**. Revisado otra vez el 2026-12-10:
ahora la cadencia es semanal y Storage mensual, **0,21 GB/mes, el 3,8%**.

### Averia del backup: corregida el 2026-12-10

`backup.yml` fallo **13 veces seguidas** entre el 2026-11-28 y el 2026-12-10,
siempre en el volcado de Postgres, antes de llegar a Storage. `keepalive.yml`
fallaba desde el 2026-11-29 en su `Ping the database`. **No hubo copia valida
entre el 2026-11-27 y el 2026-12-10.**

Que se descarto y que no:

- La hipotesis anterior era el puerto: los dos fijaban `PGPORT: '5432'` y la
  API de gestion solo reporta el pooler en 6543, `pool_mode: transaction`.
  **Pierde fuerza**: un sondeo TCP del 2026-12-10 muestra que el 5432 acepta
  conexiones con normalidad en `aws-1-us-east-1.pooler.supabase.com`.
- La causa que encaja con las fechas es el **host**. El 2026-11-27 se anoto en
  `.env.local` que `aws-0-us-east-1.pooler.supabase.com` responde
  "Tenant or user not found" y que el proyecto pasó a `aws-1`. El backup dejo
  de funcionar **al dia siguiente**, y la API de gestion confirma
  `db_host: aws-1-us-east-1.pooler.supabase.com`. Todo apunta a que el secreto
  `SUPABASE_DB_HOST` del repositorio quedo en el host viejo.
- No se pudo confirmar leyendo el registro: la descarga de logs de Actions
  exige permisos de administrador (HTTP 403).

Como se corrigio, sin depender de acertar la causa:

1. **La conexion se descubre en tiempo de ejecucion.** Se prueban los
   candidatos conocidos (host del secreto, `aws-1`, `aws-0`; puertos 5432 y
   6543; usuario del secreto, `postgres.<ref>` derivado del JWT, `postgres`) y
   se usa el primero que conteste. El 5432 va primero porque `pg_dump`
   necesita una sesion estable.
2. **Los errores se clasifican.** El registro distingue "host o usuario
   incorrectos" de "CONTRASENA INCORRECTA" y de "sin ruta de red", y si el
   host que funciona no es el del secreto, lo dice y pide corregirlo.
3. **La copia se comprueba antes de subirla.** `pg_restore --list` tiene que
   abrir el volcado, el esquema tiene que traer 40 o mas `CREATE TABLE`, las
   10 tablas criticas tienen que llevar datos y los usuarios de auth tienen
   que estar. Si algo falla, no se sube: antes se subia sin mirar.
4. **Los fallos avisan.** La averia de verdad no fue que fallara, sino que
   fallara 13 veces sin que nadie se enterara. Ahora un fallo abre o comenta
   una incidencia en el repositorio **privado** de copias y GitHub manda
   correo.
5. **La rotacion salio del YAML** a `.github/scripts/rotar-backups.py`, con
   autoprueba (`--probar`, 8 comprobaciones) y protecciones nuevas: nunca se
   borra la copia mas reciente, nunca la ultima **con Storage**, y con 10
   copias o menos no se borra nada.

Queda pendiente de Freddy: **corregir el secreto `SUPABASE_DB_HOST`** a
`aws-1-us-east-1.pooler.supabase.com` en Settings > Secrets and variables >
Actions. Con el descubrimiento automatico la copia funciona igual, pero
conviene dejar de tirar de la red de seguridad en cada pasada.

---

## Qué pasó

El 27 de noviembre de 2026 Supabase aplicó la restricción `exceed_egress_quota`
al proyecto `checkinvenezuela`: 6,65 GB consumidos de 5,5 GB disponibles en el
plan Free. La cuota se recarga el **4 de diciembre de 2026** (con posible
retraso de hasta 48 h según su documentación).

Mientras la restricción está activa, **todos los servicios HTTP de Supabase
devuelven HTTP 402**: PostgREST, Auth, Storage, Realtime y Edge Functions. La
base de datos en sí **no** está restringida y acepta conexiones por el pooler
con normalidad.

Soporte confirmó (ticket SU-572422) que no pueden levantar la restricción
manualmente en el plan Free, y que pausar o borrar el proyecto no borra el
consumo ya registrado.

## Causa raíz (ya corregida, commit `dd69642`)

El buzón del CRM (`app/(pages)/dashboard/email/page.js`) recargaba la bandeja
cada 30 segundos descargando el cuerpo completo de 50 correos, incluso con la
pestaña en segundo plano. Al ritmo de ~20 KB por correo, eso suponía del orden
de 1 GB al día contra una cuota mensual de 5,5 GB.

Corregido en tres frentes: intervalo a 120 s, pausa cuando la pestaña no está
visible, y recorte del cuerpo a 200 caracteres en la respuesta de la lista.

---

## PASO 1 — Comprobar que Supabase ya responde

```bash
curl -s -o /dev/null -w "%{http_code}\n" \
  "https://stbbckupkuxasfthlsys.supabase.co/rest/v1/destinations?select=id&limit=1" \
  -H "apikey: $NEXT_PUBLIC_SUPABASE_ANON_KEY"
```

- `200` → la restricción se levantó. Continuar.
- `402` → sigue activa. **No revertir todavía.**
- `401` → la clave no se cargó; **no** significa que la restricción siga puesta.
  La variable que lee la aplicación es `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  (`lib/db/supabase/{client,server,middleware}.js`) y está definida en Vercel,
  no en `.env.local`. El `.env.local` trae un
  `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` que **ningún fichero lee**: para
  ejecutar este comando en local hay que exportar primero la clave buena
  (`vercel env pull`).

## PASO 2 — Quitar las variables de entorno

En **Vercel** (Settings → Environment Variables) y en el `.env.local` local,
borrar el bloque marcado `CONTINGENCIA POR RESTRICCION DE EGRESS`:

| Variable | Qué activaba |
|---|---|
| `PG_FALLBACK_ENABLED` | acceso a datos por Postgres directo |
| `SUPABASE_DB_PASSWORD` | credencial de ese acceso |
| `SUPABASE_DB_HOST` | host del pooler |
| `SUPABASE_DB_PORT` | puerto del pooler |
| `TEMP_GATE_ENABLED` | puerta de acceso al CRM |
| `TEMP_GATE_PASSWORD` | contraseña de esa puerta |
| `TEMP_GATE_SECRET` | secreto de firma de la cookie |
| `FORWARD_TO` | destino del reenvío de correos |

**Quitar `PG_FALLBACK_ENABLED` y `TEMP_GATE_ENABLED` basta para desactivarlo
todo**: sin ellas, el código recorre exactamente los mismos caminos que antes de
la contingencia. El resto de la limpieza es higiene.

En **GitHub** (Settings → Secrets → Actions), borrar `FORWARD_TO`. El secret
`RESEND_API_KEY` se conserva si lo usa algo más.

## PASO 3 — Borrar los archivos de contingencia

```bash
git rm -r lib/db/pg/ lib/auth/tempGate.js app/temp-login/ \
          app/api/temp-gate/ app/api/cronjob/forward_emails/ \
          scripts/email/forward-to-gmail.mjs \
          .github/workflows/temp-forward-emails.yml
```

`scripts/email/reingest.mjs` **se puede conservar**: no depende de la
contingencia y sirve para recuperar correos desde Resend en cualquier momento.

## PASO 4 — Revertir los archivos modificados

Cuatro archivos tienen bloques marcados como temporales. En cada uno, borrar el
bloque comentado y dejar el código original:

| Archivo | Qué quitar |
|---|---|
| `lib/db/supabase/server.js` | el `if (isPgFallbackEnabled())` de `createAdminClient`, el envoltorio de `auth.getUser` en `createClient`, y los tres imports temporales |
| `lib/auth-supabase.js` | la llamada a `getTempGateSession()` dentro de `auth()` y su import |
| `app/(pages)/dashboard/layout.js` | el `if (isTempGateEnabled()) redirect("/temp-login")` y su import |
| `vercel.json` | la entrada de `crons` |
| `lib/cms.js` | el helper `createCmsReadClient()` y sus dos imports; volver a `createClient()` en las cuatro funciones |

### Qué NO revertir de `lib/cms.js` y compañía

El commit que arregla la sección de destinos trae, además del helper temporal,
tres correcciones que **deben quedarse**. No son contingencia: son defectos que
ya existían y que se encontraron al validar.

| Cambio | Por qué se queda |
|---|---|
| `lib/cms.js`: `.neq("status", "discontinued")` en el conteo de paquetes | Replica la política RLS `Public read available inventory`. Sin él, un paquete descontinuado al que se olvide quitar `is_published` se cuenta y el botón "View packages (N)" miente. Es correcto con y sin adaptador. |
| `components/.../VenezuelaDestinations.js`: iconos `Plane` y `Building2` | Faltaban en `categoryIcons`. La categoría "International Destinations" usa `Plane` y mostraba un círculo vacío **desde antes de la contingencia**. |
| `lib/db/pg/restShim.js`: candidato de clave foránea por alias | Permite resolver `category:destination_categories(...)`, cuya FK es `category_id`. Solo añade un candidato al final; no altera los embeds que ya funcionaban. Si el adaptador se borra entero, se va con él. |
| `lib/actions/authenticateActions.js`: mensaje genérico ante fallos del proveedor | La pantalla de acceso mostraba al visitante el texto crudo de Supabase, con la palabra "violations" y una instrucción de pagar. Cualquier caída futura (502, 503, mantenimiento) filtraría lo mismo. Los errores de credenciales (400/401) siguen mostrándose igual. |

El helper `createCmsReadClient()` **se desactiva solo**: sin
`PG_FALLBACK_ENABLED` vuelve a `createClient()`. Quitarlo del código es
limpieza, no urgencia.

Alternativa más limpia si no hubo otros cambios encima:

```bash
git revert <hash-del-commit-de-contingencia>
```

## PASO 4-BIS — Devolver las imágenes a Supabase Storage

Durante la restricción, 221 imágenes se rescataron de la caché del optimizador
de Vercel y se copiaron a `public/cms-rescate/`. La base apunta a ellas.

**Por qué hizo falta:** los `og:image` —la foto que se ve al compartir un enlace
en WhatsApp o Facebook— apuntan directo a Supabase, sin pasar por el
optimizador, así que ninguna caché los salvaba. 68 de 79 páginas se compartían
sin imagen.

Para deshacerlo, cuando Storage vuelva a responder:

```bash
# 1. Comprobar que Storage ya sirve (debe dar 200, no 402)
curl -o /dev/null -w "%{http_code}\n" \
  "https://stbbckupkuxasfthlsys.supabase.co/storage/v1/object/public/cms-images/destinations/1790167515928-f9i0g1.jpg"

# 2. Devolver las URLs a Supabase (restaura las 70 filas originales)
node scripts/rescate/aplicar-urls-locales.mjs --revertir

# 3. Borrar las copias y el script
rm -rf public/cms-rescate scripts/rescate .rescate-imagenes
```

| Archivo | Qué es |
|---|---|
| `public/cms-rescate/` | las 221 imágenes rescatadas (6,9 MB, AVIF) |
| `scripts/rescate/respaldo-urls.json` | **los valores originales de las 70 filas.** Sin esto no hay vuelta atrás |
| `scripts/rescate/manifiesto.json` | qué fichero local corresponde a cada URL de Supabase |
| `scripts/rescate/aplicar-urls-locales.mjs` | aplica y revierte |

**El respaldo está versionado en git a propósito.** `.rescate-imagenes/` está
excluido, así que si el respaldo viviera solo ahí, borrar esa carpeta dejaría la
base sin forma de revertir.

**No se tocaron** `quotations.items` ni `chat_messages.tool_calls`: son
registros históricos de operaciones ya hechas. Reescribirlos falsearía datos de
negocio y no arregla ninguna página pública.

Quedan 59 imágenes apuntando a Supabase (54 en 15 productos, de los que solo 6
están publicados, y 5 portadas de blog en borrador). No se pudieron rescatar
porque nunca llegaron a la caché. **Vuelven solas** al levantarse la
restricción; no hay que hacer nada con ellas.

## PASO 5 — Quitar las dependencias si no se usan

```bash
npm uninstall pg          # solo lo usaba la ruta de Postgres
```

`resend` **se conserva**: ya existía antes (se actualizó de `^6.9.3` a
`^6.41.0`) y lo usa el envío normal de correos.

## PASO 6 — Recuperar los adjuntos perdidos

Durante la restricción, Supabase Storage estuvo caído y los adjuntos de los
correos entrantes no se guardaron. Las filas tienen `storage_path: null` y
`ingest_error: "storage_restringido_egress_2026-11"`.

Los ficheros **siguen en Resend** y se pueden recuperar. Para localizarlos:

```sql
SELECT id, resend_id, subject, created_at
FROM emails
WHERE attachments::text LIKE '%storage_restringido_egress%'
ORDER BY created_at DESC;
```

## PASO 7 — Verificar

```bash
npm run build
npm run start
```

Comprobar: `/`, `/packages`, `/blog`, el login normal en `/user/login`, el
buzón del CRM y el envío de un correo de prueba.

---

## ROTAR CREDENCIALES — HACER ESTO IGUAL

Estas credenciales se pegaron en un chat durante la contingencia y deben
considerarse **expuestas**:

| Credencial | Dónde se rota | Riesgo |
|---|---|---|
| Contraseña de Postgres | Dashboard → Settings → Database | acceso total de lectura y escritura a la base |
| Token de gestión `sbp_` | Dashboard → Account → Access Tokens | **control total de la organización** |
| `service_role` key | Dashboard → Settings → API | salta RLS |
| Tokens de Vercel `vcp_` | vercel.com/account/tokens | despliegues y variables |
| `TEMP_GATE_PASSWORD` | deja de existir al revertir | acceso al CRM |

Rotar la contraseña de Postgres **después** de revertir, o la aplicación perderá
el acceso mientras `PG_FALLBACK_ENABLED` siga activo.

## PREVENIR QUE VUELVA A PASAR

1. **Vigilar el egress** en Dashboard → Usage, no solo al final del ciclo.
2. **No devolver cuerpos completos en listados.** El patrón que agotó la cuota
   fue una lista que traía `body_text` entero de 50 filas cada 30 segundos.
   Recortar en el servidor y pedir el detalle solo al abrir.
3. **Pausar el sondeo con la pestaña oculta.** Un `visibilitychange` evita miles
   de peticiones nocturnas.
4. **Contar en Postgres, no en JavaScript.** `select("id", { count: "exact",
   head: true })` devuelve la cifra sin traer filas.
5. **Considerar el plan Pro** (25 USD/mes): 250 GB de egress frente a 5,5 GB, y
   la restricción se levanta al instante si vuelve a ocurrir.
