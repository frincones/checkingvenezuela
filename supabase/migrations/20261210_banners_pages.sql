-- =============================================
-- MIGRATION: alcance por pagina para los banners
--
-- Hasta ahora un banner solo tenia `position` (hero | section | sidebar), que
-- dice en QUE HUECO se pinta, y se mostraba unicamente en la home. Esta
-- columna añade la otra mitad de la respuesta: en QUE PAGINAS aparece.
--
-- Valores y a cuantas paginas corresponde cada uno (dic-2026):
--   home            -> la portada                                    (1)
--   blog            -> /blog/<slug>                                 (22)
--   packages        -> /packages y /packages/destino/<slug>         (20)
--   package_detail  -> /packages/<slug>                             (14)
--
-- `/packages/<slug>/book` NO tiene alcance a proposito: es el ultimo paso del
-- embudo de reserva y no se le inserta el componente, asi que no hay forma de
-- encender un banner ahi por error.
--
-- `position = 'sidebar'` IGNORA esta columna. El sidebar se pinta desde el
-- layout raiz en todas las paginas publicas (incluidas /about, /destinos,
-- /support...), que no estan en el enum de arriba. Filtrarlo lo haria
-- desaparecer de media web. Ver el comentario en BannersSection.js.
--
-- Aditiva y reejecutable. En produccion la tabla tiene 0 filas y hay un solo
-- entorno, asi que no hay backfill. Desde PG 11 un DEFAULT no volatil es
-- metadata-only: ni reescritura de tabla ni lock largo.
--
-- El CHECK existe porque `NOT NULL` no impide `'{}'`: un banner con el array
-- vacio seria valido para la base de datos y desapareceria de todas las
-- paginas sin dar ningun error. Es la clase de bug que se depura a ciegas.
--
-- No lleva indice a proposito. El filtrado por pagina se hace en JS sobre una
-- lectura unica y cacheada de los banners activos (ver BannersSection.js), no
-- con un `@>` en Postgres, asi que un GIN aqui no compraria nada y solo
-- costaria escrituras. Si algun dia el filtro se mueve a SQL, se añade.
--
-- Rollback:
--   ALTER TABLE public.banners DROP COLUMN IF EXISTS pages;
-- =============================================

ALTER TABLE public.banners
  ADD COLUMN IF NOT EXISTS pages TEXT[] NOT NULL
  DEFAULT ARRAY['home', 'blog', 'packages']::text[]
  CHECK (
    array_length(pages, 1) >= 1
    AND pages <@ ARRAY['home', 'blog', 'packages', 'package_detail']::text[]
  );

COMMENT ON COLUMN public.banners.pages IS
  'Paginas publicas donde se muestra el banner: home, blog, packages, package_detail. Ortogonal a `position`, que es el hueco de maquetacion. Los banners con position=sidebar ignoran esta columna.';
