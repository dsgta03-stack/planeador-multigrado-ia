"""Offline parser for exported Google Sheets curriculum bases (Fases 3, 4, 5)
and official SEP 'Vinculación entre Contenidos del Programa Sintético y
Proyectos de los Libros de Texto' PDFs.

Zero AI calls. Zero network calls.
"""

from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path
from openpyxl import load_workbook
from pypdf import PdfReader

LIBRARY_ROOT = Path(r"C:\Users\Sanchez O\multiplan-ltg-library")
BASES_DIR = LIBRARY_ROOT / "bases-curriculares"
OUT_PATH = LIBRARY_ROOT / "extracted-text" / "sep-vinculacion-and-bases.json"


def norm(s: object) -> str:
    txt = str(s or "").strip()
    nfd = unicodedata.normalize("NFD", txt)
    no_acc = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    return re.sub(r"\s+", " ", no_acc).strip().lower()


def parse_xlsx_base(xlsx_path: Path) -> dict:
    wb = load_workbook(xlsx_path, read_only=True, data_only=True)
    sheets_summary = {}
    all_rows = []
    for name in wb.sheetnames:
        ws = wb[name]
        rows = list(ws.iter_rows(values_only=True))
        if not rows:
            sheets_summary[name] = {"row_count": 0, "headers": []}
            continue
        headers = [str(h).strip() if h is not None else "" for h in rows[0]]
        records = []
        for r in rows[1:]:
            if not any(v is not None and str(v).strip() != "" for v in r):
                continue
            rec = {}
            for idx, h in enumerate(headers):
                if not h:
                    continue
                val = r[idx] if idx < len(r) else None
                rec[h] = None if val is None else str(val).strip()
            records.append(rec)
        sheets_summary[name] = {"row_count": len(records), "headers": headers}
        for rec in records:
            rec["_sheet"] = name
            all_rows.append(rec)
    wb.close()
    return {
        "file": xlsx_path.name,
        "sheets": sheets_summary,
        "total_records": len(all_rows),
        "records": all_rows,
    }


def extract_proyecto_base_links(parsed: dict) -> list[dict]:
    links = []
    for rec in parsed["records"]:
        pid = rec.get("ID proyecto") or rec.get("id_proyecto") or rec.get("project_id")
        if not pid:
            continue
        pda_raw = (
            rec.get("PDA relacionados")
            or rec.get("pda_relacionados")
            or rec.get("PDA")
            or ""
        )
        pda_ids = re.findall(r"F[345]-(?:LEN|SPC|ENS|DHC)-[1-6]-\d{3}", str(pda_raw))
        links.append(
            {
                "project_id": pid.strip(),
                "grade": rec.get("Grado") or rec.get("grado"),
                "book": rec.get("Libro") or rec.get("libro"),
                "name": rec.get("Nombre del proyecto") or rec.get("nombre"),
                "page_start": rec.get("Página inicial") or rec.get("pagina_inicial"),
                "page_end": rec.get("Página final") or rec.get("pagina_final"),
                "related_contents": rec.get("Contenidos relacionados"),
                "pda_ids": sorted(set(pda_ids)),
                "verification_status": rec.get("Verificación") or rec.get("verificacion"),
                "audit_note": rec.get("Observación de auditoría") or rec.get("observacion"),
                "source_file": parsed["file"],
            }
        )
    return links


def parse_sep_vinculacion_pdf(pdf_path: Path) -> dict:
    reader = PdfReader(str(pdf_path))
    pages = []
    for idx, page in enumerate(reader.pages, start=1):
        txt = (page.extract_text() or "").replace("\x00", "").strip()
        pages.append({"pdf_page": idx, "char_count": len(txt), "text": txt})

    # Extract structured mentions of projects with page ranges
    project_mentions = []
    for p in pages:
        lines = [ln.strip() for ln in p["text"].splitlines() if ln.strip()]
        for i, ln in enumerate(lines):
            # Look for page references like "págs. 144-161", "p. 118-129", "144 a 161"
            pm = re.search(
                r"(?:p[aá]gs?\.?|p\.?)\s*(\d{1,3})\s*(?:[-–a]|al)\s*(\d{1,3})",
                ln,
                re.IGNORECASE,
            )
            if pm:
                ctx = " | ".join(lines[max(0, i - 2) : min(len(lines), i + 2)])
                project_mentions.append(
                    {
                        "vinculacion_pdf_page": p["pdf_page"],
                        "page_start": int(pm.group(1)),
                        "page_end": int(pm.group(2)),
                        "context": ctx[:400],
                    }
                )

    return {
        "file": pdf_path.name,
        "page_count": len(pages),
        "pages_with_text": sum(1 for p in pages if p["char_count"] >= 40),
        "project_mentions_count": len(project_mentions),
        "project_mentions": project_mentions,
        "pages": pages,
    }


def main() -> None:
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    xlsx_files = sorted(BASES_DIR.glob("*.xlsx"))
    pdf_files = sorted(BASES_DIR.glob("*.pdf"))

    parsed_bases = {}
    all_base_project_links = []
    for xf in xlsx_files:
        print(f"PARSE XLSX: {xf.name}", flush=True)
        res = parse_xlsx_base(xf)
        parsed_bases[xf.name] = {
            "file": res["file"],
            "sheets": res["sheets"],
            "total_records": res["total_records"],
        }
        if "BASE_PROYECTOS_LTG" in xf.name.upper():
            extracted = extract_proyecto_base_links(res)
            parsed_bases[xf.name]["project_rows_with_pda"] = len(extracted)
            all_base_project_links.extend(extracted)

    vinculacion_docs = []
    for pf in pdf_files:
        print(f"PARSE PDF: {pf.name}", flush=True)
        vinculacion_docs.append(parse_sep_vinculacion_pdf(pf))

    payload = {
        "schema_version": "SEP-VINCULACION-AND-BASES-V1",
        "xlsx_bases": parsed_bases,
        "base_proyectos_links_count": len(all_base_project_links),
        "base_proyectos_links": all_base_project_links,
        "sep_vinculacion_summary": [
            {
                "file": d["file"],
                "page_count": d["page_count"],
                "pages_with_text": d["pages_with_text"],
                "project_mentions_count": d["project_mentions_count"],
            }
            for d in vinculacion_docs
        ],
        "sep_vinculacion_docs": vinculacion_docs,
    }

    OUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(
        json.dumps(
            {
                "status": "BASES_PARSED",
                "xlsx_count": len(xlsx_files),
                "pdf_count": len(pdf_files),
                "base_proyectos_links": len(all_base_project_links),
                "vinculacion_summary": payload["sep_vinculacion_summary"],
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
