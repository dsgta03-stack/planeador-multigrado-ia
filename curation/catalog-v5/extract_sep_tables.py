"""Extract full structured tables from the 3 official SEP Vinculación PDFs
using pdfplumber. Offline, deterministic, zero AI calls.
"""

from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path
import pdfplumber

BASES_DIR = Path(r"C:\Users\Sanchez O\multiplan-ltg-library\bases-curriculares")
OUT_PATH = Path(r"C:\Users\Sanchez O\multiplan-ltg-library\extracted-text\sep-vinculacion-tables.json")

DOCS = [
    ("fase_3", 1, 2, BASES_DIR / "FASE_3_Vinculacion_Contenidos_y_Proyectos_LTG.pdf", 8),
    ("fase_4", 3, 4, BASES_DIR / "FASE_4_Vinculacion_Contenidos_y_Proyectos_LTG.pdf", 8),
    ("fase_5", 5, 6, BASES_DIR / "FASE_5_Vinculacion_Contenidos_y_Proyectos_LTG.pdf", 8),
]


def clean_cell(val: object) -> str:
    if val is None:
        return ""
    return re.sub(r"\s+", " ", str(val)).strip()


def norm(s: str) -> str:
    nfd = unicodedata.normalize("NFD", s)
    no_acc = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", no_acc).strip().lower()


def main() -> None:
    rows_out = []
    stats = {}
    for phase_key, g_low, g_high, pdf_path, start_page in DOCS:
        phase_rows = 0
        with pdfplumber.open(str(pdf_path)) as pdf:
            for pno in range(start_page, len(pdf.pages) + 1):
                page = pdf.pages[pno - 1]
                tables = page.extract_tables() or []
                for t in tables:
                    for raw_row in t:
                        cells = [clean_cell(c) for c in raw_row]
                        if len(cells) < 5:
                            continue
                        content = cells[0]
                        if not content or norm(content) in ("contenidos", "contenido", "campo formativo"):
                            continue
                        # Header row detection
                        if "proceso de desarrollo" in norm(cells[1]):
                            continue
                        entry = {
                            "phase": phase_key,
                            "source_pdf": pdf_path.name,
                            "pdf_page": pno,
                            "content": content,
                            "grades": {
                                str(g_low): {
                                    "pda_text": cells[1],
                                    "projects_text": cells[2],
                                    "has_official_project": bool(cells[2]),
                                },
                                str(g_high): {
                                    "pda_text": cells[3],
                                    "projects_text": cells[4],
                                    "has_official_project": bool(cells[4]),
                                },
                            },
                        }
                        rows_out.append(entry)
                        phase_rows += 1
        stats[phase_key] = phase_rows

    payload = {
        "schema_version": "SEP-VINCULACION-TABLES-V1",
        "stats_rows_by_phase": stats,
        "total_rows": len(rows_out),
        "rows": rows_out,
    }
    OUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"status": "SEP_TABLES_EXTRACTED", "stats": stats, "total_rows": len(rows_out)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
