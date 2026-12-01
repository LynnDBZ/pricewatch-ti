# Metodología de Similitud, Ranking y UX — PriceWatch PE

Este documento detalla cómo **PriceWatch PE** calcula el porcentaje de coincidencia (`0%–100%`), clasifica los resultados (`Exacta`, `Similar`, `Relacionada`) y presenta la interfaz comparativa, junto con ejemplos resueltos paso a paso y su respaldo técnico-bibliográfico.

---

## 1. Modelo Matemático de Puntuación (Backend)

El emparejamiento se ejecuta en `backend/src/pricewatch/services/matcher.py` (`parse_query`, `score_item`, `rank_items`).

### 1.1. Extracción y análisis de la consulta (`parse_query`)
1. **Normalización (`normalize_text`):** convierte a ASCII en minúsculas, compacta número + unidad (`16 gb` → `16gb`, `13 kg` → `13kg`) y limpia signos innecesarios.
2. **Detección dinámica de especificaciones (`specs`):**
   - Familias/generaciones dinámicas (`U9` / `Ultra 9`, `i7` / `Core i7`, `R7` / `Ryzen 7`, `W11` / `Windows 11`).
   - GPUs (`RTX 5070`, `RX 7600`, etc.) y chips Apple (`M3 Pro`, etc.).
   - Cualquier par **número + unidad** (`gb`, `tb`, `kg`, `litros`, `watts`, `hz`, `mp`, `mah`, `btu`, `hojas`, `pulgadas`, `cm`, `mm`, `rpm`).
   - Tecnologías transversales (`4K`, `UHD`, `QHD`, `FHD`, `OLED`, `QLED`, `Mini LED`, `AMOLED`, `IPS`, `Smart TV`, `Inverter`, `No Frost`, `5G`).
3. **Núcleo de búsqueda (`core_tokens`):** tokens principales del modelo (hasta 5 tokens) excluyendo palabras vacías y sustantivos genéricos de categoría (`laptop`, `smartwatch`, `lavadora`, etc.) cuando quedan suficientes tokens identificadores.

### 1.2. Cálculo de las tres señales (`score_item`)
Para cada producto encontrado en tienda:
- **`core_ratio` $\in [0, 1]$:** proporción de tokens del núcleo (`core_tokens`) presentes en el título normalizado (`title_norm`).
- **`fuzzy_ratio` $\in [0, 1]$:** similitud difusa de conjuntos `rapidfuzz.fuzz.token_set_ratio(core_query, title_norm) / 100`.
- **`spec_ratio` $\in [0, 1]$:** proporción de especificaciones solicitadas (`parsed.specs`) encontradas en `title_norm + raw_specs`.

### 1.3. Fórmulas de ponderación (*Weighted Zone Scoring*)
- **Cuando la búsqueda incluye especificaciones (`parsed.specs` no vacío):**
  $$\text{score} = (\text{core\_ratio} \times 55) + (\text{fuzzy\_ratio} \times 15) + (\text{spec\_ratio} \times 30)$$
- **Cuando la búsqueda NO incluye especificaciones:**
  $$\text{score} = (\text{core\_ratio} \times 75) + (\text{fuzzy\_ratio} \times 25)$$

### 1.4. Guardas de modelo y niveles (`tier`)
- **Descarte previo:** si `core_ratio < 0.34` **y** `fuzzy_ratio < 0.55`, o si el producto pertenece a otro departamento/accesorio incompatible, se descarta (`None`).
- **Bigrama de generación (`model_bigrams`):** si en el núcleo hay un número corto de 1–2 dígitos precedido por una palabra (p. ej. `watch 5`, `iphone 15`, `samsung 65`), esa pareja exacta debe existir en el título. Si falta, se aplica el tope:
  $$\text{score} = \min(\text{score},\ 74.0)$$
- **Clasificación final:**
  - **`Exacta`:** `core_ratio >= 0.99`, cumple el bigrama de modelo, y (si hay specs) `spec_ratio >= 0.8` con como máximo `1` especificación faltante.
  - **`Similar`:** cumple los códigos/bigramas numéricos del modelo (si existen) y alcanza `core_ratio >= 0.66` o `fuzzy_ratio >= 0.78`.
  - **`Relacionada`:** pasó el filtro mínimo inicial, pero no cumple los requisitos de `Similar` o `Exacta`.
- **Orden en pantalla (`rank_items`):** nivel (`Exacta` → `Similar` → `Relacionada`), mayor `score`, y a igualdad, menor precio.

---

## 2. Ejemplos Resueltos Paso a Paso

### Ejemplo 1: Smartwatch sin especificaciones
**Consulta:** `SMARTWATCH XIAOMI REDMI WATCH 5`
- `core_tokens`: `('xiaomi', 'redmi', 'watch', '5')` (4 tokens)
- `specs`: `()` → Fórmula: `core_ratio * 75 + fuzzy_ratio * 25`
- Bigrama exigido: `"watch 5"`

| Producto en tienda | `core_ratio` | `fuzzy_ratio` | Cálculo base | Bigrama `"watch 5"` | Score final | Nivel |
| :--- | :---: | :---: | :--- | :---: | :---: | :--- |
| **Smartwatch Xiaomi Redmi Watch 5 Active Negro** | `4/4 = 1.00` | `1.0000` | `(1.00 × 75) + (1.00 × 25) = 100.0` | Sí | **100.0%** | **Exacta** |
| **Smartwatch Xiaomi Redmi Watch 4 Gris** | `3/4 = 0.75` | `0.9474` | `(0.75 × 75) + (0.9474 × 25) = 79.9` | No | **74.0%** *(topado)* | **Relacionada** |
| **Smartwatch Xiaomi Redmi Watch 6 2.07 GPS 5 ATM** | `4/4 = 1.00` *(toma el `5` de `5 ATM`)* | `1.0000` | `(1.00 × 75) + (1.00 × 25) = 100.0` | No (`watch 6 ... 5 atm`) | **74.0%** *(topado)* | **Relacionada** |

---

### Ejemplo 2: Laptop gamer con abreviaturas y múltiples specs
**Consulta:** `Laptop ROG Strix G16 U9 16GB RAM 1TB RTX 5070 8GB W11`
- `core_tokens`: `('rog', 'strix', 'g16')` (3 tokens)
- `specs` (6): `['Ultra 9', 'Windows 11', 'RTX 5070', '16GB', '1TB', '8GB']`
- Fórmula: `core_ratio * 55 + fuzzy_ratio * 15 + spec_ratio * 30`

1. **Producto A:** `Laptop ASUS ROG Strix G16 Intel Core Ultra 9 16GB RAM 1TB SSD NVIDIA RTX 5070 8GB Windows 11`
   - `core_ratio`: `3/3 = 1.00`
   - `fuzzy_ratio`: `1.0000`
   - `spec_ratio`: `6/6 = 1.00` (reconoce sinónimos `Ultra 9` ↔ `U9` y `Windows 11` ↔ `W11`)
   - $\text{score} = (1.00 \times 55) + (1.00 \times 15) + (1.00 \times 30) = \mathbf{100.0\%}$ → **`Exacta`**

2. **Producto B:** `Laptop ASUS ROG Strix G16 Intel Core Ultra 9 16GB RAM 512GB SSD NVIDIA RTX 4060 8GB Windows 11`
   - `core_ratio`: `3/3 = 1.00`
   - `fuzzy_ratio`: `1.0000`
   - `spec_ratio`: `4/6 = 0.6667` (faltan `'RTX 5070'` y `'1TB'`)
   - $\text{score} = (1.00 \times 55) + (1.00 \times 15) + (0.6667 \times 30) = 55 + 15 + 20 = \mathbf{90.0\%}$ → **`Similar`** *(baja de `Exacta` porque `spec_ratio < 0.8` y faltan 2 specs)*

---

### Ejemplo 3: Televisor con medidas y tecnología
**Consulta:** `Televisor Samsung 65 pulgadas 4K Smart TV`
- `core_tokens`: `('samsung', '65', 'pulgadas', '4k', 'smart')` (5 tokens)
- `specs` (3): `['65 pulgadas', '4K', 'SMART TV']`
- Bigrama exigido: `"samsung 65"`
- Fórmula: `core_ratio * 55 + fuzzy_ratio * 15 + spec_ratio * 30`

1. **Producto A:** `Televisor Samsung 65" Crystal UHD 4K Smart TV` *(con `raw_specs`: `Resolucion de imagen: UHD 4K | Funcionalidad: Smart TV`)*
   - `core_ratio`: `4/5 = 0.80` (contiene `samsung`, `65`, `4k`, `smart`; no literal `pulgadas`)
   - `fuzzy_ratio`: `0.8085`
   - `spec_ratio`: `2/3 = 0.6667` (coinciden `'4K'`, `'SMART TV'`; falta literal `'65 pulgadas'` porque el título usa `65"`)
   - Bigrama `"samsung 65"`: Sí
   - $\text{score} = (0.80 \times 55) + (0.8085 \times 15) + (0.6667 \times 30) = 44.0 + 12.13 + 20.0 = \mathbf{76.1\%}$ → **`Similar`**

2. **Producto B:** `Televisor Samsung 55 pulgadas UHD 4K Smart TV` *(con `raw_specs`: `Resolucion de imagen: UHD 4K`)*
   - `core_ratio`: `4/5 = 0.80`
   - `fuzzy_ratio`: `0.9434`
   - `spec_ratio`: `2/3 = 0.6667`
   - Bigrama `"samsung 65"`: No (`samsung 55`)
   - Cálculo base: $(0.80 \times 55) + (0.9434 \times 15) + (0.6667 \times 30) = 78.15\% \to$ topado por bigrama a **`74.0%`** → **`Relacionada`**

---

### Ejemplo 4: Electrohogar
**Consulta:** `Lavadora Samsung 13 kg Inverter`
- `core_tokens`: `('samsung', 'inverter')` (2 tokens; `lavadora` es categoría y `13 kg` se compacta a `13kg` en `specs`)
- `specs` (2): `['13KG', 'INVERTER']`
- Fórmula: `core_ratio * 55 + fuzzy_ratio * 15 + spec_ratio * 30`

1. **Producto A:** `Lavadora Samsung 13Kg Carga Superior Digital Inverter` *(con `raw_specs`: `Capacidad: 13 kg`)*
   - `core_ratio`: `2/2 = 1.00`, `fuzzy_ratio`: `1.0000`, `spec_ratio`: `2/2 = 1.00`
   - $\text{score} = (1.00 \times 55) + (1.00 \times 15) + (1.00 \times 30) = \mathbf{100.0\%}$ → **`Exacta`**

2. **Producto B:** `Lavadora LG 15 kg Smart Inverter` *(con `raw_specs`: `Capacidad: 15 kg`)*
   - `core_ratio`: `1/2 = 0.50` (solo `inverter`; falta `samsung`)
   - `fuzzy_ratio`: `0.6667`
   - `spec_ratio`: `1/2 = 0.50` (coincide `INVERTER`, falta `13KG`)
   - $\text{score} = (0.50 \times 55) + (0.6667 \times 15) + (0.50 \times 30) = 27.5 + 10.0 + 15.0 = \mathbf{52.5\%}$ → **`Relacionada`**

---

## 3. Respaldo Bibliográfico y Técnico

### Backend (Lógica de Similitud, Ponderación y Resolución de Modelos)
| Fundamento | Qué respalda en PriceWatch | Fuente verificada |
| :--- | :--- | :--- |
| **Weighted Zone Scoring** *(Manning, Raghavan & Schütze, Cap. 6.1, Cambridge Univ. Press)* | Combinación lineal de pesos normalizados ($\sum g_i = 1$) entre zonas (`core_ratio`, `fuzzy_ratio`, `spec_ratio`). | https://adityasomak.github.io/files/IRSp22/Lec5.pdf |
| **RapidFuzz (`token_set_ratio`)** y **SeatGeek (`FuzzyWuzzy`)** | Similitud difusa por conjuntos de palabras tolerante a reordenamientos y texto descriptivo extra. | https://rapidfuzz.github.io/RapidFuzz/Usage/fuzz.html · https://chairnerd.seatgeek.com/fuzzywuzzy-fuzzy-string-matching-in-python/ |
| **Data Matching / Entity Resolution** *(Peter Christen, Springer)* | Combinar similitud léxica con restricciones duras sobre identificadores clave (`model_codes`, `model_bigrams`). | https://link.springer.com/book/10.1007/978-3-642-31164-2 |
| **Proyectos análogos en producción** | Sistemas de enlazado/comparación que asignan puntajes `[0–100%]` entre múltiples fuentes por campos. | https://moj-analytical-services.github.io/splink/ · https://github.com/dedupeio/dedupe |

### Frontend (Diseño de Tarjetas, Filtros y Autocompletado)
| Principio / Estudio UX | Qué respalda en PriceWatch | Fuente verificada |
| :--- | :--- | :--- |
| **Progressive Disclosure** *(Nielsen Norman Group)* | Mostrar en tarjetas principales lo esencial (nivel, mejor precio, título) y diferir detalle técnico completo a `/producto` o al cajón lateral. | https://www.nngroup.com/articles/progressive-disclosure/ |
| **Site Search Suggestions** *(Nielsen Norman Group)* | Autocompletado predictivo en tiempo real (`SearchAutocomplete`) para reducir errores de tipeo y guiar la consulta. | https://www.nngroup.com/articles/site-search-suggestions/ |
| **E-commerce Filtering & Product Lists** *(Baymard Institute)* | Panel lateral izquierdo por categorías/facetas tras la búsqueda (`CategorySidebar`) con contadores de resultados. | https://baymard.com/blog/ecommerce-filter-ui · https://baymard.com/research-articles/current-state-product-list-and-filtering |

---

## 4. Nota sobre Calibración y Validación Académica
La arquitectura matemática (*Weighted Zone Scoring* + *Token Set Ratio* + bloqueo por identificadores) proviene directamente de la literatura citada, mientras que los pesos numéricos específicos (`55/15/30`, `75/25` y tope `74.0%`) son **parámetros heurísticos calibrados para este dominio retail**. Para respaldar cuantitativamente dichos pesos en un informe o tesis, el procedimiento estándar consiste en evaluarlos sobre un conjunto etiquetado de consultas reales calculando métricas de recuperación como **Precision@K** o **F1-score**.
