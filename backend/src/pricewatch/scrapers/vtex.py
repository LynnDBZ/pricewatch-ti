"""Extractor para tiendas basadas en API de catálogo VTEX (Promart, Coolbox, PlazaVea, Oechsle, etc.)."""
from __future__ import annotations

import re
from html import unescape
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


def _extract_vtex_raw_specs(p: dict) -> str | None:
    """Extrae atributos de ficha técnica y descripción de la misma respuesta VTEX."""
    parts: list[str] = []
    skip = {"Vendido por", "Garantía", "Atributos", "Alto", "Ancho", "Largo", "Ficha Técnica"}
    for key in p.get("allSpecifications") or []:
        if key in skip:
            continue
        val = p.get(key)
        if isinstance(val, list) and val:
            parts.append(f"{key}: {', '.join(str(v) for v in val)}")
        elif isinstance(val, str) and val.strip():
            parts.append(f"{key}: {val.strip()}")
    desc = p.get("description") or p.get("metaTagDescription") or ""
    if desc:
        clean_desc = " ".join(_TAG_RE.sub(" ", unescape(desc)).split())
        if clean_desc:
            parts.append(clean_desc[:600])
    return " | ".join(parts) if parts else None


def parse_vtex(products: list[dict], base_url: str, cfg: StoreCfg,
               apply_category_filter: bool = True) -> list[Item]:
    items = []
    for p in products:
        price = None
        offer: dict | None = None
        for it in p.get("items", []):
            for s in it.get("sellers", []):
                o = s.get("commertialOffer") or {}
                if o.get("Price", 0) > 0 and o.get("AvailableQuantity", 1) > 0:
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
