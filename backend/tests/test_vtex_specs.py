"""Pruebas de extracción de especificaciones VTEX (Metro, PlazaVea, Oechsle, etc.)."""
from __future__ import annotations

import json
from unittest.mock import patch

import pytest

from pricewatch.core.cache import CacheBackend
from pricewatch.scrapers.vtex import _extract_vtex_raw_specs
from pricewatch.services.specs import extract_specs_fast, organize_specs_ai


def test_extract_vtex_specs_reads_groups_and_skips_placeholder_values() -> None:
    product = {
        "brand": "Samsung",
        "allSpecifications": ["Características Principales", "Definición", "Modelo"],
        "Características Principales": ["<ul><li>Mini LED</li><li>Sonido Adaptativo</li></ul>"],
        "Definición": ["Definición"],
        "Modelo": ["Modelo"],
        "allSpecificationsGroups": ["Especificaciones", "Características Destacadas"],
        "Especificaciones": ["Tecnología TV", "Tipo de Producto"],
        "Características Destacadas": ["País de origen"],
        "Tecnología TV": ["Mini LED"],
        "Tipo de Producto": ["Smart TV"],
        "País de origen": ["Vietnam"],
        "specificationGroups": [
            {
                "name": "Especificaciones",
                "specifications": [
                    {"name": "Tamaño de Pantalla", "values": ["65 pulgadas"]},
                    {"name": "Tecnología TV", "values": ["Mini LED"]},
                ],
            }
        ],
    }

    raw = _extract_vtex_raw_specs(product) or ""
    assert "Marca: Samsung" in raw
    assert "Características Principales: Mini LED Sonido Adaptativo" in raw
    assert "Tecnología TV: Mini LED" in raw
    assert "Tipo de Producto: Smart TV" in raw
    assert "País de origen: Vietnam" in raw
    assert "Tamaño de Pantalla: 65 pulgadas" in raw
    assert "Definición: Definición" not in raw
    assert "Modelo: Modelo" not in raw
    assert raw.count("Tecnología TV:") == 1


def test_extract_specs_fast_maps_essential_vtex_fields() -> None:
    raw = (
        "Marca: Samsung | Modelo: UN65U8000HG | Resolución de imagen: UHD 4K | "
        "Tecnología TV: LED | Sistema operativo: Tizen | Número de entradas HDMI: 3 | "
        "Potencia de parlantes: 20 W RMS | Conexión Wi Fi: Sí | Color: Negro"
    )
    specs = extract_specs_fast("TELEVISOR SAMSUNG 65 PULGADAS SMART TV", raw)
    assert specs.attributes is not None
    assert specs.attributes["Modelo"] == "UN65U8000HG"
    assert specs.attributes["Resolución"] == "UHD 4K"
    assert specs.attributes["Tecnología TV"] == "LED"
    assert specs.attributes["Sistema operativo"] == "Tizen"
    assert specs.attributes["Entradas HDMI"] == "3"
    assert specs.attributes["Potencia de sonido"] == "20 W RMS"
    assert specs.attributes["Wi-Fi"] == "Sí"
    assert specs.attributes["Color"] == "Negro"


def test_extract_specs_fast_ignores_marketing_description_colons() -> None:
    raw = (
        "Marca: Samsung | Memoria Interna: 128GB | "
        "Tablet Samsung GALAXY TAB S11 SM-X730 11 128GB 12GB Gris Equipo de la marca Samsung "
        "que trae estas espectaculares características: - 128GB de Memoria Interna. - 12GB de RAM."
    )
    specs = extract_specs_fast("Tablet Samsung GALAXY TAB S11", raw)
    assert specs.attributes is not None
    assert specs.attributes["Marca"] == "Samsung"
    assert specs.attributes["Almacenamiento"] == "128GB"
    assert specs.attributes["Color"] == "Gris"
    assert not any("espectaculares" in k for k in specs.attributes)


def test_extract_shopstar_specs_skips_placeholders_and_distritotf() -> None:
    product = {
        "brand": "Aghaso",
        "allSpecifications": ["Modelo", "Capacidad de lavado (kg)", "caracteristicas", "distritotf brasil"],
        "allSpecificationsGroups": ["Atributos de producto", "gp_especificaciones"],
        "Atributos de producto": ["Modelo", "Capacidad de lavado (kg)", "Color / acabado exterior"],
        "gp_especificaciones": ["caracteristicas", "programas", "distritotf brasil"],
        "Modelo": ["AG-12KG"],
        "Capacidad de lavado (kg)": ["12 kg"],
        "Color / acabado exterior": ["Silver"],
        "caracteristicas": ["--"],
        "programas": ["8"],
        "distritotf brasil": ["Si"],
    }
    raw = _extract_vtex_raw_specs(product) or ""
    assert "Modelo: AG-12KG" in raw
    assert "Capacidad de lavado (kg): 12 kg" in raw
    assert "programas: 8" in raw
    assert "--" not in raw
    assert "distritotf" not in raw

    specs = extract_specs_fast("Lavadora Automatica Aghaso 12 Kg Silver", raw)
    assert specs.attributes is not None
    assert specs.attributes["Modelo"] == "AG-12KG"
    assert specs.attributes["Capacidad"] == "12 kg"
    assert specs.attributes["Programas"] == "8"
    assert specs.attributes["Color"] == "Silver"


@pytest.mark.asyncio
async def test_organize_specs_ai_drops_hallucinated_attributes(monkeypatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    cache = CacheBackend()
    items = [
        {
            "name": 'Tablet Samsung Galaxy Tab S10 FE 10.9" 128GB 8GB RAM Gris',
            "url": "https://ex.com/tab",
            "raw_specs": "Marca: SAMSUNG | Modelo: SM-X520NZAAPEO | Sistema Operativo: Android",
        }
    ]
    fake_ai = json.dumps([
        {
            "id": "https://ex.com/tab",
            "category": "tablet",
            "canonical_model": "samsung galaxy tab s10 fe 128gb 8gb gris",
            "cpu": "Exynos 1580",  # inventado: no aparece en title ni raw_specs
            "ram": "8GB",          # real: aparece en title
            "storage": "128GB",    # real: aparece en title
            "os": "Android",       # real: aparece en raw_specs
            "attributes": {
                "Marca": "SAMSUNG",
                "Modelo": "SM-X520NZAAPEO",
                "Batería": "10090 mAh",  # inventado: no aparece en la página
            },
        }
    ])

    with patch("pricewatch.services.specs._call_gemini_specs", return_value=fake_ai):
        result = await organize_specs_ai(items, model="gemini-3.5-flash-lite", cache=cache)

    spec = result["https://ex.com/tab"]
    assert spec["canonical_model"] == "samsung galaxy tab s10 fe 128gb 8gb gris"
    assert spec["cpu"] is None
    assert spec["ram"] == "8GB"
    assert spec["storage"] == "128GB"
    assert spec["os"] == "Android"
    assert spec["attributes"]["Marca"] == "SAMSUNG"
    assert spec["attributes"]["Modelo"] == "SM-X520NZAAPEO"
    assert "Batería" not in spec["attributes"]
    await cache.close()
