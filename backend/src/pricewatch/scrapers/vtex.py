"""Extractor para tiendas basadas en API de catálogo VTEX (Promart, Coolbox, PlazaVea, Oechsle, etc.)."""
from __future__ import annotations

import re
from html import unescape
from typing import Any
from urllib.parse import urljoin

from ..core.config import StoreCfg
from ..core.models import Item

_TAG_RE = re.compile(r"<[^>]+>")


def vtex_categories(p: dict) -> list[str]:
    cats = p.get("categories") or []
    if isinstance(cats, dict):
        cats = cats.get("json", [])
    return [c.strip("/").split("/")[-1] for c in cats if isinstance(c, str) and c.strip("/")]


def _detect_card_label(teaser_name: str) -> str:
    low = teaser_name.lower()
    if "oh" in low:
        return "Tarjeta Oh!"
    if "agora" in low:
        return "Agora"
    if "cmr" in low:
        return "CMR"
    if "ripley" in low:
        return "Tarjeta Ripley"
    if "cencosud" in low:
        return "Tarjeta Cencosud"
    if "bbva" in low:
        return "BBVA"
    if "bcp" in low:
        return "BCP"
    if "interbank" in low:
        return "Interbank"
    return "Con tarjeta"


def _extract_vtex_card_price(offer: dict, price: float) -> tuple[float | None, str | None]:
    """Calcula el menor precio con tarjeta desde PromotionTeasers / Teasers de VTEX."""
    teasers = offer.get("PromotionTeasers") or offer.get("Teasers") or []
    base_no_disc = max(float(offer.get("PriceWithoutDiscount") or price), price)

    best_price: float | None = None
    best_name: str | None = None

    for t in teasers:
        name = t.get("Name") or t.get("<Name>k__BackingField") or ""
        conds = t.get("Conditions") or t.get("<Conditions>k__BackingField") or {}
        c_params = conds.get("Parameters") or conds.get("<Parameters>k__BackingField") or []
        has_payment_method = any(
            (cp.get("Name") or cp.get("<Name>k__BackingField")) == "PaymentMethodId"
            for cp in c_params
        )
        if not has_payment_method and "tarjeta" not in name.lower():
            continue

        effects = t.get("Effects") or t.get("<Effects>k__BackingField") or {}
        e_params = effects.get("Parameters") or effects.get("<Parameters>k__BackingField") or []
        candidate: float | None = None
        for ep in e_params:
            pname = ep.get("Name") or ep.get("<Name>k__BackingField") or ""
            pval = ep.get("Value") or ep.get("<Value>k__BackingField")
            if pval is None:
                continue
            try:
                val = float(pval)
            except (TypeError, ValueError):
                continue
            if pname == "PromotionalPriceTableItemsDiscount" and val > 0:
                candidate = round(base_no_disc - val, 2)
            elif pname == "PercentualDiscount" and 0 < val < 100:
                candidate = round(price * (1.0 - val / 100.0), 2)
            elif pname == "NominalDiscount" and val > 0:
                candidate = round(price - val, 2)

        if candidate is not None and 0 < candidate < price and (best_price is None or candidate < best_price):
            best_price = candidate
            best_name = _detect_card_label(name)

    return best_price, best_name


def _clean_spec_text(raw: Any) -> str:
    if isinstance(raw, list):
        items = [_clean_spec_text(v) for v in raw]
        return ", ".join(x for x in items if x)
    if not isinstance(raw, str):
        return str(raw).strip() if raw is not None else ""
    return " ".join(_TAG_RE.sub(" ", unescape(raw)).split())


def _extract_vtex_raw_specs(p: dict) -> str | None:
    """Extrae atributos esenciales de ficha técnica (allSpecifications, grupos y descripción) desde VTEX."""
    parts: list[str] = []
    seen_keys: set[str] = set()
    skip_keys = {
        "vendido por",
        "atributos",
        "ficha técnica",
        "ficha tecnica",
        "sellerid",
        "productdata",
        "skudata",
        "cart_limit",
        "tag stock tienda",
        "tag stock cd",
        "descuentos exclusivos",
        "tipo de envío",
        "tipo de envio",
        "producto digital",
        "disponible en catálogo extendido",
        "disponible en catalogo extendido",
        "promociones",
        "url-manual-proveedor",
        "material predominante de empaque primario",
        "peso en gramos del empaque primario",
        "peso empaque",
        "observaciones adicionales",
        "observaciones",
        "recomendaciones de uso",
        "advertencia de uso",
        "manual de armado",
        "id video youtube",
        "sku",
        "medidas del empaque",
        "alto del empaque (cm)",
        "largo del empaque (cm)",
        "surtido",
        "edad recomendada",
        "rango edades",
        "descripción",
        "descripcion",
        "descripción del producto",
        "descripcion del producto",
    }
    skip_groups = {
        "atributos no visibles",
        "interno",
        "descuentos",
        "método de entrega",
        "metodo de entrega",
        "vendido por",
        "observaciones y recomendaciones",
    }

    def _push(key: str, raw_val: Any) -> None:
        k_clean = " ".join(str(key).split()).strip()
        k_low = k_clean.lower()
        if (
            not k_clean
            or k_low in skip_keys
            or k_low in seen_keys
            or k_low.startswith("distritotf ")
        ):
            return
        val_clean = _clean_spec_text(raw_val)
        if not val_clean or val_clean.lower() == k_low or val_clean.lower() in {"-", "--", "---", "n/a", "na", "no aplica"}:
            return
        seen_keys.add(k_low)
        parts.append(f"{k_clean}: {val_clean}")

    if p.get("brand"):
        _push("Marca", p.get("brand"))

    # 1. Campos directos listados en allSpecifications (incluye Características Principales / Especificaciones)
    for key in p.get("allSpecifications") or []:
        if isinstance(key, str):
            _push(key, p.get(key))

    # 2. Grupos de especificaciones por nombre (allSpecificationsGroups -> p[grupo])
    for grp_name in p.get("allSpecificationsGroups") or []:
        if not isinstance(grp_name, str) or grp_name.strip().lower() in skip_groups:
            continue
        grp_val = p.get(grp_name)
        if isinstance(grp_val, list):
            for field_name in grp_val:
                if isinstance(field_name, str):
                    _push(field_name, p.get(field_name))
        elif isinstance(grp_val, dict):
            for fk, fv in grp_val.items():
                _push(str(fk), fv)

    # 3. Formato specificationGroups ([{name, specifications: [{name, values}]}])
    for grp in p.get("specificationGroups") or []:
        if not isinstance(grp, dict):
            continue
        grp_label = str(grp.get("name") or "").strip().lower()
        if grp_label in skip_groups:
            continue
        for spec in grp.get("specifications") or []:
            if isinstance(spec, dict) and spec.get("name"):
                _push(str(spec["name"]), spec.get("values"))

    desc = p.get("description") or p.get("metaTagDescription") or ""
    if desc:
        clean_desc = _clean_spec_text(desc)
        if clean_desc:
            parts.append(clean_desc[:1000])
    return " | ".join(parts) if parts else None


def parse_vtex(products: list[dict], base_url: str, cfg: StoreCfg,
               apply_category_filter: bool = True) -> list[Item]:
    non_web_channel_re = re.compile(rf"[?&]sc=(?!{re.escape(cfg.sales_channel)}(?:&|$))\d+")
    items = []
    for p in products:
        price = None
        offer: dict | None = None
        for it in p.get("items", []):
            sellers = sorted(
                it.get("sellers", []),
                key=lambda s: (0 if s.get("sellerDefault") or s.get("sellerId") == "1" else 1),
            )
            for s in sellers:
                add_link = str(s.get("addToCartLink") or "")
                if add_link and non_web_channel_re.search(add_link):
                    continue
                o = s.get("commertialOffer") or {}
                if (
                    o.get("Price", 0) > 0
                    and o.get("AvailableQuantity", 1) > 0
                    and o.get("IsAvailable") is not False
                ):
                    price = float(o["Price"])
                    offer = o
                    break
            if price:
                break
        if not price or not offer or not p.get("link"):
            continue
        cats = vtex_categories(p)
        if apply_category_filter and cfg.category_regex and cats and not any(
                re.search(cfg.category_regex, c, re.IGNORECASE) for c in cats):
            continue

        raw_list = float(offer.get("ListPrice") or 0)
        list_price = round(raw_list, 2) if raw_list > price else None
        card_price, card_name = _extract_vtex_card_price(offer, price)

        imgs = (p.get("items") or [{}])[0].get("images") or [{}]
        items.append(Item(
            cfg.name,
            " ".join(p["productName"].split()),
            urljoin(base_url, p["link"]),
            price,
            cfg.currency,
            imgs[0].get("imageUrl"),
            _extract_vtex_raw_specs(p),
            list_price=list_price,
            card_price=card_price,
            card_name=card_name,
        ))
    return items
