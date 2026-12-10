#!/usr/bin/env python3
"""Decide que releases de copia de seguridad se borran y cuales se conservan.

Se extrajo del propio backup.yml para poder probarlo sin lanzar el workflow:

    python3 .github/scripts/rotar-backups.py --probar

Entrada : JSON de `gh release list --json tagName,name` (ruta como argumento,
          o por entrada estandar).
Salida  : un tag por linea en el archivo indicado con --salida, mas un
          resumen legible por stdout.

POLITICA (cadencia semanal, desde 2026-12-10)
---------------------------------------------
El workflow pasó de diario a semanal, así que la ventana «ultimos 7 dias» del
diseño anterior ya no tiene sentido: dejaría una sola copia dentro de ella.
Ahora se razona por número de copias, no por días:

  1. Se conservan las 8 mas recientes          -> ~2 meses de grano semanal.
  2. Se conserva una copia por mes             -> grano mensual, hasta 1 año.
  3. Se borra lo que pase de 365 dias.
  4. Lo demas se borra.

PROTECCIONES QUE NUNCA SE SALTAN
--------------------------------
  * La copia mas reciente, siempre. Nunca se queda el repositorio a cero.
  * La copia completa (con Storage) mas reciente. Las copias semanales NO
    llevan Storage: si la rotacion borrase la ultima completa, las imagenes,
    PDFs y adjuntos se quedarian sin ninguna copia.
  * Si hay 10 copias o menos no se borra nada. Es la red de seguridad para
    cuando se vuelve de una averia y aun quedan pocas copias buenas.
  * Cualquier release renombrada fuera del patron `backup-YYYYMMDD-HHMM` se
    conserva para siempre. Es la via deliberada para fijar una copia.

La edad se deduce del NOMBRE DEL TAG, no de `createdAt`. El repositorio de
copias solo recibe `gh release create` y nunca commits nuevos, asi que todos
los tags apuntan al mismo commit y GitHub devuelve la misma fecha para todos.
Eso rompio la rotacion entre el 2026-06-30 y el 2026-07-14.
"""

import argparse
import json
import re
import sys
from datetime import datetime, timedelta, timezone

PATRON_TAG = re.compile(r"^backup-(\d{8})-(\d{4})$")

CONSERVAR_RECIENTES = 8
EDAD_MAXIMA_DIAS = 365
MINIMO_PARA_ROTAR = 10


def fecha_de_tag(tag):
    """backup-YYYYMMDD-HHMM -> datetime UTC, o None si no encaja."""
    m = PATRON_TAG.match(tag)
    if not m:
        return None
    try:
        return datetime.strptime(m.group(1) + m.group(2), "%Y%m%d%H%M").replace(
            tzinfo=timezone.utc
        )
    except ValueError:
        return None


def es_completa(release):
    """True si la release incluye Storage, segun su titulo."""
    return "completo" in (release.get("name") or "").lower()


def decidir(releases, ahora):
    """Devuelve (a_borrar, a_conservar, motivos) con motivos por tag."""
    candidatas = []
    for r in releases:
        tag = r.get("tagName") or ""
        fecha = fecha_de_tag(tag)
        if fecha is None:
            continue  # renombrada o ajena: se conserva para siempre
        candidatas.append({"tag": tag, "fecha": fecha, "completa": es_completa(r)})

    candidatas.sort(key=lambda c: c["fecha"], reverse=True)

    motivos = {}
    if len(candidatas) <= MINIMO_PARA_ROTAR:
        for c in candidatas:
            motivos[c["tag"]] = f"se conserva: hay {len(candidatas)} copias o menos"
        return [], [c["tag"] for c in candidatas], motivos

    protegidas = set()
    if candidatas:
        protegidas.add(candidatas[0]["tag"])
        motivos[candidatas[0]["tag"]] = "se conserva: es la copia mas reciente"
    completas = [c for c in candidatas if c["completa"]]
    if completas:
        tag = completas[0]["tag"]
        protegidas.add(tag)
        motivos.setdefault(tag, "se conserva: ultima copia CON Storage")

    a_borrar, a_conservar = [], []
    meses_vistos = set()
    for i, c in enumerate(candidatas):
        tag = c["tag"]
        edad = (ahora - c["fecha"]).days
        mes = c["fecha"].strftime("%Y-%m")

        if tag in protegidas:
            a_conservar.append(tag)
            meses_vistos.add(mes)
            continue
        if edad > EDAD_MAXIMA_DIAS:
            a_borrar.append(tag)
            motivos[tag] = f"se borra: {edad} dias, pasa de {EDAD_MAXIMA_DIAS}"
            continue
        if i < CONSERVAR_RECIENTES:
            a_conservar.append(tag)
            meses_vistos.add(mes)
            motivos[tag] = f"se conserva: esta entre las {CONSERVAR_RECIENTES} mas recientes"
            continue
        if mes not in meses_vistos:
            meses_vistos.add(mes)
            a_conservar.append(tag)
            motivos[tag] = f"se conserva: copia mensual de {mes}"
            continue
        a_borrar.append(tag)
        motivos[tag] = f"se borra: ya hay otra copia de {mes}"

    return a_borrar, a_conservar, motivos


def autoprueba():
    """Comprueba la politica sin tocar GitHub. Devuelve 0 si todo cuadra."""
    ahora = datetime(2026, 12, 10, 12, 0, tzinfo=timezone.utc)

    def tag(dias, completa=False):
        f = ahora - timedelta(days=dias)
        return {
            "tagName": "backup-" + f.strftime("%Y%m%d-%H%M"),
            "name": "Backup (completo: base + Storage)" if completa else "Backup (solo base, sin Storage)",
        }

    fallos = []

    def comprobar(titulo, ok, detalle=""):
        print(("  ok   " if ok else "  FALLA ") + titulo + (f"  {detalle}" if detalle and not ok else ""))
        if not ok:
            fallos.append(titulo)

    # 1. Con pocas copias no se borra nada.
    rels = [tag(d) for d in (0, 7, 14, 400)]
    borrar, conservar, _ = decidir(rels, ahora)
    comprobar("con 4 copias no se borra ninguna", borrar == [], f"borraria {borrar}")

    # 2. La copia con Storage sobrevive aunque sea antigua.
    rels = [tag(d) for d in range(0, 12)] + [tag(200, completa=True)]
    borrar, conservar, _ = decidir(rels, ahora)
    completa_tag = tag(200, completa=True)["tagName"]
    comprobar("la ultima copia CON Storage no se borra", completa_tag not in borrar,
              f"la borraria: {completa_tag in borrar}")

    # 3. La mas reciente nunca se borra.
    comprobar("la copia mas reciente no se borra", tag(0)["tagName"] not in borrar)

    # 4. Lo que pasa de un año se borra.
    rels = [tag(d) for d in range(0, 12)] + [tag(500)]
    borrar, _, _ = decidir(rels, ahora)
    comprobar("una copia de 500 dias se borra", tag(500)["tagName"] in borrar)

    # 5. Se conservan las 8 mas recientes.
    rels = [tag(d * 7) for d in range(0, 20)]
    borrar, conservar, _ = decidir(rels, ahora)
    ocho = [tag(d * 7)["tagName"] for d in range(0, 8)]
    comprobar("las 8 mas recientes se conservan", all(t in conservar for t in ocho))

    # 6. Grano mensual mas alla de las 8 recientes.
    meses = {fecha_de_tag(t).strftime("%Y-%m") for t in conservar}
    comprobar("queda al menos una copia por mes representado", len(meses) >= 4,
              f"meses conservados: {sorted(meses)}")

    # 7. Un tag renombrado se ignora (se conserva para siempre).
    rels = [tag(d) for d in range(0, 12)] + [{"tagName": "auditoria-2026-06", "name": "fijada"}]
    borrar, _, _ = decidir(rels, ahora)
    comprobar("un tag fuera del patron nunca se borra", "auditoria-2026-06" not in borrar)

    # 8. Nunca se borra todo.
    rels = [tag(d) for d in range(0, 40)]
    borrar, conservar, _ = decidir(rels, ahora)
    comprobar("siempre queda alguna copia", len(conservar) > 0,
              f"conservadas={len(conservar)} borradas={len(borrar)}")

    print()
    if fallos:
        print(f"AUTOPRUEBA FALLIDA: {len(fallos)} comprobacion(es)")
        return 1
    print("AUTOPRUEBA OK: las 8 comprobaciones pasan")
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("entrada", nargs="?", help="JSON de gh release list")
    ap.add_argument("--salida", default="/tmp/to_delete.txt")
    ap.add_argument("--probar", action="store_true", help="autoprueba sin tocar GitHub")
    args = ap.parse_args()

    if args.probar:
        return autoprueba()

    if args.entrada:
        with open(args.entrada, encoding="utf-8") as fh:
            releases = json.load(fh)
    else:
        releases = json.load(sys.stdin)

    ahora = datetime.now(timezone.utc)
    a_borrar, a_conservar, motivos = decidir(releases, ahora)

    print(f"Releases con patron backup-*: {len(a_borrar) + len(a_conservar)}")
    print(f"  se conservan: {len(a_conservar)}")
    print(f"  se borran:    {len(a_borrar)}")
    for tag in a_conservar:
        print(f"    conservar  {tag}  ({motivos.get(tag, '')})")
    for tag in a_borrar:
        print(f"    BORRAR     {tag}  ({motivos.get(tag, '')})")

    with open(args.salida, "w", encoding="utf-8") as fh:
        for tag in a_borrar:
            fh.write(tag + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
