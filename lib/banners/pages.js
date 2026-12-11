/**
 * Alcance por pagina de los banners.
 *
 * Vive en su propio modulo, sin ningun import de servidor, porque lo necesitan
 * las dos rutas de API (servidor) y los dos formularios del CMS, que son
 * client components. Si esto estuviera en BannersSection.js, importarlo desde
 * el cliente arrastraria `lib/db/supabase/server.js`, que hace
 * `import { cookies } from "next/headers"` en el nivel superior, y el build
 * fallaria con un error que no menciona banners por ningun lado.
 */

/** Las cuatro superficies, en el orden en que se muestran en el CMS. */
export const PAGINAS_BANNER = [
  { valor: "home", etiqueta: "Inicio" },
  { valor: "blog", etiqueta: "Blog" },
  { valor: "packages", etiqueta: "Paquetes" },
  { valor: "package_detail", etiqueta: "Detalle de paquete" },
];

export const VALORES_PAGINA = PAGINAS_BANNER.map((p) => p.valor);

/**
 * Lo que trae marcado un banner nuevo. `package_detail` queda fuera: en el
 * detalle la persona ya eligio un paquete y un banner compite con el boton de
 * reservar. La opcion existe, pero hay que encenderla a mano.
 *
 * Coincide con el DEFAULT de la columna en 20261210_banners_pages.sql. Si
 * cambias uno, cambia el otro.
 */
export const PAGINAS_POR_DEFECTO = ["home", "blog", "packages"];

/**
 * Sanea lo que llega del cliente antes de guardarlo.
 *
 * Nunca devuelve `[]` ni `null` a proposito:
 *   - `null` violaria el NOT NULL de la columna y daria un 500 de Postgres.
 *   - `[]` lo rechaza el CHECK, y si no lo hiciera dejaria un banner guardado
 *     pero invisible en todas las paginas, sin ningun error que lo explique.
 * Ante cualquier basura cae a `["home"]`, que es el comportamiento que tenian
 * los banners antes de que existiera esta columna.
 */
export function limpiarPages(valor) {
  const limpio = Array.isArray(valor)
    ? valor.filter((p) => VALORES_PAGINA.includes(p))
    : [];
  return limpio.length ? [...new Set(limpio)] : ["home"];
}
