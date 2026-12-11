"use client";

import { PAGINAS_BANNER } from "@/lib/banners/pages";

/**
 * Grupo de casillas "Mostrar en" para el CMS de banners.
 *
 * Vive aparte porque los dos formularios (crear y editar) tienen que ofrecer
 * exactamente lo mismo, y porque NO puede engancharse al `handleChange`
 * generico de esos formularios: ese handler trata cualquier checkbox como un
 * booleano (`type === "checkbox" ? checked : ...`), asi que convertiria
 * `formData.pages` en `true` y el siguiente render reventaria al llamar a
 * `.includes()` sobre un booleano. De ahi que lleve su propio onChange.
 */
export function SelectorPaginas({ valor, onChange, position }) {
  // Defensivo: un banner creado antes de la columna `pages` puede llegar sin
  // el campo, y el formulario de edicion reemplaza el estado entero al cargar.
  const seleccion = Array.isArray(valor) ? valor : [];
  const esSidebar = position === "sidebar";

  function alternar(pagina, marcado) {
    onChange(
      marcado
        ? [...seleccion, pagina]
        : seleccion.filter((p) => p !== pagina)
    );
  }

  return (
    <fieldset className="md:col-span-2">
      <legend className="block text-sm font-medium text-gray-700">
        Mostrar en
      </legend>

      {esSidebar ? (
        <p className="mt-1 text-sm text-gray-500">
          Los banners de la barra lateral se muestran en todas las páginas
          públicas del sitio, así que esta opción no aplica.
        </p>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
            {PAGINAS_BANNER.map(({ valor: v, etiqueta }) => (
              <label
                key={v}
                className="flex items-center gap-2 text-sm text-gray-700"
              >
                <input
                  type="checkbox"
                  checked={seleccion.includes(v)}
                  onChange={(e) => alternar(v, e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                />
                {etiqueta}
              </label>
            ))}
          </div>

          {seleccion.length === 0 && (
            <p className="mt-2 text-sm text-amber-600">
              Sin ninguna marcada, el banner se guardará solo en Inicio.
            </p>
          )}
        </>
      )}
    </fieldset>
  );
}
