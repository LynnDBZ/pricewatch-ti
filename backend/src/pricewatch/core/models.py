from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Item:
    store: str
    name: str
    url: str
    price: float
    currency: str = "USD"
    image: str | None = None
    raw_specs: str | None = None
    list_price: float | None = None
    card_price: float | None = None
    card_name: str | None = None
