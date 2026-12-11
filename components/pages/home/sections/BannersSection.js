import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/db/supabase/server";
import Link from "next/link";
import Image from "next/image";

/**
 * Tope de ancho de los huecos de banner.
 *
 * Los contenedores del sitio no son iguales: el articulo del blog es
 * `max-w-4xl` (896 px) pero los tres `<main>` de paquetes y el de la home son
 * `w-[90%]` SIN `max-width`. Sin este tope, en un monitor de 2560 px el mismo
 * banner se estira a ~2300 x 300 px (7,7:1) y la foto queda en una tira,
 * mientras en el blog sale a 3:1. Con el tope, una sola imagen de 1600x600
 * sirve en las cinco superficies.
 */
const ANCHO_HUECO = "mx-auto w-full max-w-5xl";

/**
 * Lectura unica y cacheada de TODOS los banners activos.
 *
 * Antes habia una consulta por hueco y por pagina. Con los banners en 57
 * paginas eso eran hasta 8 consultas nuevas por render, y ninguna de esas
 * rutas tiene la cabecera `Vercel-CDN-Cache-Control` que protege la home
 * (esta puesta con `source: "/"` exacto; ver next.config.mjs). En este
 * proyecto eso ya salio caro una vez: el comentario de next.config.mjs
 * documenta que la home consumia el 73% del CPU y agoto el plan de Vercel.
 *
 * Asi que se lee todo de golpe, una vez, y se filtra en memoria. La etiqueta
 * `banners` la invalidan las tres rutas de escritura del CMS con
 * `revalidateTag`, asi que una edicion se ve al instante; el `revalidate` de
 * 300 s es solo la red de seguridad por si alguna escritura no la invalidara.
 */
const leerBannersActivos = unstable_cache(
  async () => {
    try {
      const admin = createAdminClient();

      const { data, error } = await admin
        .from("banners")
        .select("*")
        .eq("is_active", true)
        .order("display_order", { ascending: true });

      if (error) return [];
      return data || [];
    } catch {
      return [];
    }
  },
  ["banners:activos"],
  { tags: ["banners"], revalidate: 300 }
);

/**
 * Filtra los banners activos por hueco, por pagina y por vigencia.
 *
 * El filtro de pagina se hace aqui en JS y no con un `.contains()` en
 * PostgREST a proposito. Si se hiciera en la consulta y la columna `pages`
 * todavia no existiera (la migracion de este proyecto se aplica a mano por el
 * panel, no por CLI), PostgREST devolveria error, el `if (error) return []`
 * se lo comeria y los banners desaparecerian de TODAS las posiciones, incluida
 * la home, sin un solo log. Filtrando aqui, un banner sin `pages` simplemente
 * no se filtra por pagina, que es exactamente el comportamiento que habia
 * antes de esta columna.
 *
 * @param {string} position  hero | section | sidebar
 * @param {string|null} page home | blog | packages | package_detail, o null
 *                           para no filtrar por pagina (lo usa el sidebar).
 */
async function getBannersByPosition(position, page = "home") {
  const todos = await leerBannersActivos();
  const now = new Date();

  return todos.filter((b) => {
    if (b.position !== position) return false;

    if (page !== null && Array.isArray(b.pages) && !b.pages.includes(page)) {
      return false;
    }

    if (b.starts_at && new Date(b.starts_at) > now) return false;
    if (b.ends_at && new Date(b.ends_at) < now) return false;
    return true;
  });
}

/**
 * Una tarjeta de banner.
 *
 * `className` trae el maquetado (alto, ancho minimo, snap, esquinas, sombra) y
 * va SIEMPRE en el elemento de fuera, sea el enlace o el div. Antes iba en el
 * div de dentro y el `<Link>` salia sin ninguna clase, lo que rompia dos cosas
 * cuando el banner tenia enlace:
 *
 *   1. Como hijo de un flex, el `<a>` se dimensionaba por su contenido y el
 *      banner se encogia al ancho de su texto. El `min-w-full` del div de
 *      dentro no lo rescataba, porque medía contra ese ancho ya encogido.
 *   2. El `snap-center` quedaba en el div de dentro cuando el elemento que se
 *      desliza es el de fuera, asi que el carrusel del hero no enganchaba.
 *
 * `block` es obligatorio: un `<a>` es inline y en los huecos que NO son flex
 * (el de seccion, que es `space-y-4`) la altura no aplicaria y la tarjeta
 * colapsaria a 0. Y `overflow-hidden` tiene que viajar con `rounded-2xl` al
 * mismo elemento, porque es lo que recorta la imagen, el velo y el color de
 * fondo, que estan posicionados en absoluto.
 */
function BannerCard({ banner, className = "" }) {
  const inner = (
    <div
      className="relative flex h-full w-full items-center"
      style={{ backgroundColor: banner.background_color || "#0A1A44" }}
    >
      {banner.image_url && (
        <Image
          src={banner.image_url}
          alt={banner.title}
          fill
          className="object-cover"
          sizes="(max-width: 768px) 100vw, 1024px"
        />
      )}
      <div className="absolute inset-0 bg-black/30" />
      {banner.badge_text && (
        <span className="absolute left-3 top-3 z-10 rounded-full bg-yellow-400 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide text-gray-900 shadow">
          {banner.badge_text}
        </span>
      )}
      <div className="relative z-10 flex w-full flex-col items-center justify-center px-4 text-center text-white">
        <h3 className="text-lg font-bold leading-tight drop-shadow-md md:text-2xl lg:text-3xl">
          {banner.title}
        </h3>
        {banner.subtitle && (
          <p className="mt-1.5 max-w-xl text-xs font-medium drop-shadow-sm md:text-sm">
            {banner.subtitle}
          </p>
        )}
        {banner.link_url && (
          <span className="mt-3 inline-block rounded-lg bg-white px-5 py-2 text-xs font-semibold text-gray-900 shadow-md transition-colors hover:bg-gray-100 md:text-sm">
            {banner.link_label || "Learn more"}
          </span>
        )}
      </div>
    </div>
  );

  if (banner.link_url) {
    return (
      <Link
        href={banner.link_url}
        className={`block overflow-hidden ${className}`}
      >
        {inner}
      </Link>
    );
  }

  return <div className={`overflow-hidden ${className}`}>{inner}</div>;
}

/**
 * Banners de hueco hero: carrusel horizontal.
 *
 * El envoltorio con el tope de ancho va DENTRO del componente, despues del
 * `return null`, y no en las paginas que lo llaman. Si lo pusiera fuera, cada
 * pagina renderizaria un div vacio con margenes cuando no hay banners, o sea
 * un hueco en blanco en los 57 sitios mientras la tabla siga vacia.
 */
export async function BannersHero({ page = "home", className = "" }) {
  const banners = await getBannersByPosition("hero", page);
  if (!banners.length) return null;

  return (
    <div className={`${ANCHO_HUECO} ${className}`}>
      <section className="w-full">
        <div
          className="flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth pb-2"
          style={{ scrollbarWidth: "thin" }}
        >
          {banners.map((banner) => (
            <BannerCard
              key={banner.id}
              banner={banner}
              className="h-[200px] w-full min-w-full snap-center rounded-2xl shadow-md md:h-[300px]"
            />
          ))}
        </div>
        {banners.length > 1 && (
          <div className="mt-3 flex items-center justify-center gap-2">
            {banners.map((_, i) => (
              <span
                key={i}
                className={`inline-block h-2 w-2 rounded-full ${i === 0 ? "bg-primary" : "bg-gray-300"}`}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/** Banners de hueco seccion: promocionales apilados dentro del contenido. */
export async function BannersSection({ page = "home", className = "" }) {
  const banners = await getBannersByPosition("section", page);
  if (!banners.length) return null;

  return (
    <div className={`${ANCHO_HUECO} ${className}`}>
      <section className="w-full space-y-4">
        {banners.map((banner) => (
          <BannerCard
            key={banner.id}
            banner={banner}
            className="h-[150px] w-full rounded-2xl shadow-md md:h-[200px]"
          />
        ))}
      </section>
    </div>
  );
}

/**
 * Banners de hueco sidebar: columnas fijas a izquierda y derecha.
 *
 * NO filtra por pagina a proposito, y por eso pasa `null`. Este componente se
 * pinta desde el layout raiz en TODAS las paginas publicas: /about, /destinos,
 * /destinos/<slug>, /support, /user/*, /privacy-policy y demas. Ninguna de
 * esas esta en los cuatro valores de `pages`, asi que filtrarlo haria
 * desaparecer los banners de sidebar de media web, que es un cambio que nadie
 * pidio. Para esta posicion `pages` no significa nada, y el CMS lo dice en
 * pantalla en vez de ofrecer casillas que no hacen nada.
 *
 * Solo se ve en >=1024 px (`hidden lg:block`).
 */
export async function BannersSidebar() {
  const banners = await getBannersByPosition("sidebar", null);
  if (!banners.length) return null;

  const leftBanners = banners.filter((_, i) => i % 2 === 0);
  const rightBanners = banners.filter((_, i) => i % 2 === 1);
  // If only 1 banner, show on both sides
  const left = leftBanners.length ? leftBanners : banners;
  const right = rightBanners.length ? rightBanners : banners;

  return (
    <>
      {/* Left sidebar */}
      <div className="fixed left-0 top-1/2 z-30 hidden -translate-y-1/2 lg:block">
        <div className="flex flex-col gap-3 pl-2">
          {left.map((banner) => (
            <SidebarBannerCard key={banner.id} banner={banner} />
          ))}
        </div>
      </div>
      {/* Right sidebar */}
      <div className="fixed right-0 top-1/2 z-30 hidden -translate-y-1/2 lg:block">
        <div className="flex flex-col gap-3 pr-2">
          {right.map((banner) => (
            <SidebarBannerCard key={banner.id} banner={banner} />
          ))}
        </div>
      </div>
    </>
  );
}

function SidebarBannerCard({ banner }) {
  const content = (
    <div
      className="relative flex h-[280px] w-[120px] flex-col items-center justify-center overflow-hidden rounded-xl shadow-lg transition-transform hover:scale-105"
      style={{ backgroundColor: banner.background_color || "#0A1A44" }}
    >
      {banner.image_url && (
        <Image
          src={banner.image_url}
          alt={banner.title}
          fill
          className="object-cover"
          sizes="120px"
        />
      )}
      <div className="absolute inset-0 bg-black/40" />
      {banner.badge_text && (
        <span className="absolute left-1/2 top-2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-yellow-400 px-2 py-0.5 text-[10px] font-bold uppercase text-gray-900">
          {banner.badge_text}
        </span>
      )}
      <div className="relative z-10 flex flex-col items-center px-2 text-center text-white">
        <p className="text-xs font-bold leading-tight drop-shadow-md">
          {banner.title}
        </p>
        {banner.subtitle && (
          <p className="mt-1 text-[10px] leading-tight opacity-80">
            {banner.subtitle}
          </p>
        )}
        {banner.link_url && (
          <span className="mt-2 rounded bg-white/90 px-3 py-1 text-[10px] font-semibold text-gray-900">
            {banner.link_label || "Learn more"}
          </span>
        )}
      </div>
    </div>
  );

  if (banner.link_url) {
    return (
      <Link href={banner.link_url} className="block">
        {content}
      </Link>
    );
  }
  return content;
}

export default BannersSection;
