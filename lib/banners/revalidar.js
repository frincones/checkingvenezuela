import { revalidatePath, revalidateTag } from "next/cache";

/**
 * Invalida todo lo que depende de los banners.
 *
 * Lo llaman las tres rutas de escritura del CMS (POST, PATCH y DELETE). Vive
 * en un solo sitio porque antes cada una repetia su `revalidatePath("/")` y es
 * la clase de lista que se desincroniza en cuanto se añade una superficie.
 */
export function revalidarBanners() {
  // Esto es lo que de verdad importa. La lectura de banners vive dentro de
  // `unstable_cache` con la etiqueta "banners" (ver BannersSection.js), asi
  // que invalidar la etiqueta es lo que hace que una edicion del CMS se vea
  // al instante en las 57 paginas.
  revalidateTag("banners");

  // Y estos invalidan el Full Route Cache de las superficies donde salen.
  //
  // Hoy son practicamente no-ops: el `headers()` de app/layout.js vuelve
  // dinamico todo el sitio y el Full Route Cache esta vacio (comprobado en
  // .next/prerender-manifest.json, que no lista ni una pagina). Se ponen como
  // red de seguridad para el dia que se quite ese `headers()`, que es la
  // optimizacion pendiente obvia: ese dia, esto es lo unico que evitaria que
  // el CMS quedase desincronizado hasta que expire el TTL.
  //
  // OJO con el prefijo `/(pages)` de las rutas dinamicas: NO sobra ni es un
  // error. Next empareja el tag por igualdad exacta de cadena contra el page
  // path del build, que SI incluye el grupo de rutas. Comprobado en
  // .next/server/app-paths-manifest.json, donde la entrada literal es
  // "/(pages)/blog/[slug]/page". Sin el prefijo la llamada es un no-op
  // silencioso: no lanza, no avisa, simplemente no invalida nada. Si alguien
  // "limpia" estos parentesis, el sintoma sera "edito un banner y no se ve".
  revalidatePath("/");
  revalidatePath("/blog");
  revalidatePath("/(pages)/blog/[slug]", "page");
  revalidatePath("/packages");
  revalidatePath("/(pages)/packages/[slug]", "page");
  revalidatePath("/(pages)/packages/destino/[slug]", "page");
}
