from .client import AsyncScraper, Scraper, StoreSearchResult, parse_page
from .common import USER_AGENT, build_search_url, parse_price, with_page
from .falabella import parse_next_falabella
from .html import parse_html
from .ripley import parse_next_ripley, ripley_slug
from .serper import fetch_serper_shopping, parse_serper_shopping
from .vtex import parse_vtex, vtex_categories

__all__ = [
    "USER_AGENT",
    "AsyncScraper",
    "Scraper",
    "StoreSearchResult",
    "build_search_url",
    "fetch_serper_shopping",
    "parse_html",
    "parse_next_falabella",
    "parse_next_ripley",
    "parse_page",
    "parse_price",
    "parse_serper_shopping",
    "parse_vtex",
    "ripley_slug",
    "vtex_categories",
    "with_page",
]
