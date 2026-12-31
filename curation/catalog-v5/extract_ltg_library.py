"""Offline LTG PDF library inspector, page-text extractor, and manifest builder.

Reads PDFs ONLY from C:\\Users\\Sanchez O\\multiplan-ltg-library (plus references
existing local 6th-grade Nuestros Saberes PDFs without duplicating or modifying them).
Writes:
  - C:\\Users\\Sanchez O\\multiplan-ltg-library\\extracted-text\\<slug>.pages.json
  - C:\\Users\\Sanchez O\\multiplan-ltg-library\\library-manifest.json
  - <worktree>\\curation\\catalog-v5\\ltg-library-manifest.json
Zero AI calls. Zero network calls. Zero PDF binaries committed to git.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sys
import unicodedata
from pathlib import Path
from pypdf import PdfReader

LIBRARY_ROOT = Path(r"C:\Users\Sanchez O\multiplan-ltg-library")
EXTRACTED_DIR = LIBRARY_ROOT / "extracted-text"
WORKTREE_MANIFEST = Path(
    r"C:\Users\Sanchez O\.codex\worktrees\multiplan-catalog-curation\curation\catalog-v5\ltg-library-manifest.json"
)
EXISTING_LOCAL_REFS = [
    Path(
        r"C:\Users\Sanchez O\Documents\docs. Venustiano Carranza Garza\Planeación y materiales\Libros y recursos\6° P6SDA NUESTROS SABERES.pdf"
    ),
    Path(r"C:\Users\Sanchez O\OneDrive\6° P6SDA NUESTROS SABERES.pdf"),
    Path(r"C:\Users\Sanchez O\OneDrive\6° P6SDA NUESTROS SABERES_OCR.pdf"),
]
GDRIVE_INV_PATH = Path(
    r"C:\Users\Sanchez O\.gemini\antigravity\brain\2ebd03ad-17e6-4825-a33c-11f37e5c414d\scratch\gdrive-ltg-inventory.json"
)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def slugify(value: str) -> str:
    norm = unicodedata.normalize("NFD", value)
    ascii_str = "".join(ch for ch in norm if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-zA-Z0-9]+", "_", ascii_str).strip("_").lower()


def classify_book(filename: str, grade: int | None) -> tuple[str, str]:
    low = unicodedata.normalize("NFD", filename).encode("ascii", "ignore").decode("ascii").lower()
    if "proyectos de aula" in low or "proyectos_de_aula" in low:
        return "proyectos_de_aula", f"Proyectos de Aula ({grade}.º grado)"
    if "proyectos escolares" in low or "proyectos_escolares" in low:
        return "proyectos_escolares", f"Proyectos Escolares ({grade}.º grado)"
    if "proyectos comunitarios" in low or "proyectos_comunitarios" in low:
        return "proyectos_comunitarios", f"Proyectos Comunitarios ({grade}.º grado)"
    if "grandeza y diversidad" in low:
        return "mexico_grandeza_diversidad", f"Nuestros saberes: México, grandeza y diversidad ({grade}.º grado)"
    if "nuestros saberes" in low:
        return "nuestros_saberes", f"Nuestros saberes ({grade}.º grado)"
    if "trazos y numeros" in low:
        return "trazos_y_numeros", f"Múltiples Lenguajes: Trazos y números ({grade}.º grado)"
    if "trazos y palabras" in low:
        return "trazos_y_palabras", f"Múltiples Lenguajes: Trazos y palabras ({grade}.º grado)"
    if "multiples lenguajes" in low or "mutiples lenguajes" in low:
        return "multiples_lenguajes", f"Múltiples Lenguajes ({grade}.º grado)"
    if "cartografia" in low:
        return "cartografia", f"Cartografía de México y el mundo ({grade}.º grado)"
    if "vinculacion" in low:
        return "sep_vinculacion", filename
    return "other_ltg", filename


def detect_edition_and_code(front_text: str) -> dict:
    edition_match = re.search(
        r"((?:Primera|Segunda|Tercera|Cuarta)\s+edici[oó]n,?\s*\b202[3-7]\b|(?:Primera|Segunda|Tercera)\s+reimpresi[oó]n,?\s*\b202[3-7]\b)",
        front_text,
        re.IGNORECASE,
    )
    cycle_match = re.search(
        r"(ciclo\s+escolar\s*202[3-7]\s*[-–/]\s*202[4-8]|202[3-7]\s*[-–]\s*202[4-8])",
        front_text,
        re.IGNORECASE,
    )
    code_match = re.search(r"\b(P[1-6](?:PAA|PEA|PCA|SDA|MLA|TNA|TPA|CMA|MGD))\b", front_text)
    isbn_match = re.search(r"ISBN\s*[:.]?\s*(978-\d{3}-\d{3}-\d{3}-\d)", front_text, re.IGNORECASE)
    return {
        "edition": re.sub(r"\s+", " ", edition_match.group(1)).strip() if edition_match else None,
        "cycle": re.sub(r"\s+", " ", cycle_match.group(1)).strip() if cycle_match else None,
        "conaliteg_code": code_match.group(1) if code_match else None,
        "isbn": isbn_match.group(1).strip() if isbn_match else None,
    }


def load_gdrive_lookup() -> dict[tuple[str, str], dict]:
    if not GDRIVE_INV_PATH.exists():
        return {}
    inv = json.loads(GDRIVE_INV_PATH.read_text(encoding="utf-8-sig"))
    lookup: dict[tuple[str, str], dict] = {}
    for g in ["1", "2", "3", "4", "5", "6"]:
        raw = inv.get(g)
        items = raw.get("value", []) if isinstance(raw, dict) else (raw or [])
        for it in items:
            safe = re.sub(r'[<>:"/\\|?*]', "_", it["name"]).strip()
            lookup[(g, safe)] = it
    return lookup


def extract_pdf(pdf_path: Path, grade: int | None, source_label: str, gdrive_meta: dict | None, skip_text_if_exists: bool = True) -> dict:
    digest = sha256_file(pdf_path)
    size_bytes = pdf_path.stat().st_size
    category, title = classify_book(pdf_path.name, grade)
    slug = f"g{grade}_{category}_{digest[:8]}" if grade else f"base_{slugify(pdf_path.stem)}_{digest[:8]}"
    out_pages_path = EXTRACTED_DIR / f"{slug}.pages.json"

    pages_data: list[dict] = []
    page_count = 0
    error = None

    if skip_text_if_exists and out_pages_path.exists():
        cached = json.loads(out_pages_path.read_text(encoding="utf-8"))
        pages_data = cached["pages"]
        page_count = cached["page_count"]
    else:
        try:
            reader = PdfReader(str(pdf_path))
            page_count = len(reader.pages)
            for idx, page in enumerate(reader.pages, start=1):
                try:
                    txt = page.extract_text() or ""
                except Exception as exc:
                    txt = ""
                    if error is None:
                        error = f"page_{idx}_extract_error:{type(exc).__name__}"
                txt_clean = txt.replace("\x00", "").strip()
                pages_data.append(
                    {
                        "pdf_page": idx,
                        "char_count": len(txt_clean),
                        "text": txt_clean,
                    }
                )
            out_pages_path.write_text(
                json.dumps(
                    {
                        "slug": slug,
                        "file": str(pdf_path),
                        "sha256": digest,
                        "grade": grade,
                        "category": category,
                        "title": title,
                        "page_count": page_count,
                        "pages": pages_data,
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
        except Exception as exc:
            error = f"pdf_open_error:{type(exc).__name__}:{exc}"

    front_text = "\n".join(p["text"] for p in pages_data[:10])
    ed_info = detect_edition_and_code(front_text)
    pages_with_text = sum(1 for p in pages_data if p["char_count"] >= 80)
    total_chars = sum(p["char_count"] for p in pages_data)
    pct_text = round((pages_with_text / page_count) * 100, 1) if page_count > 0 else 0.0
    avg_chars = round(total_chars / page_count, 1) if page_count > 0 else 0.0

    if error and page_count == 0:
        text_avail = "UNREADABLE_ERROR"
        quality = "ERROR"
    elif pct_text >= 85.0:
        text_avail = "NATIVE_TEXT"
        quality = "HIGH"
    elif pct_text >= 20.0:
        text_avail = "PARTIAL_TEXT_NEEDS_OCR"
        quality = "MEDIUM"
    else:
        text_avail = "IMAGE_ONLY_NEEDS_OCR"
        quality = "LOW_OCR_REQUIRED"

    return {
        "slug": slug,
        "grade": grade,
        "category": category,
        "title": title,
        "filename": pdf_path.name,
        "local_path": str(pdf_path),
        "extracted_pages_json": str(out_pages_path) if out_pages_path.exists() else None,
        "size_bytes": size_bytes,
        "sha256": digest,
        "page_count": page_count,
        "pages_with_text_ge80": pages_with_text,
        "pages_with_text_pct": pct_text,
        "avg_chars_per_page": avg_chars,
        "text_availability": text_avail,
        "extraction_quality": quality,
        "edition": ed_info["edition"],
        "cycle": ed_info["cycle"],
        "conaliteg_code": ed_info["conaliteg_code"],
        "isbn": ed_info["isbn"],
        "source": source_label,
        "gdrive_id": gdrive_meta.get("id") if gdrive_meta else None,
        "gdrive_web_url": (
            gdrive_meta.get("webViewLink")
            or (f"https://drive.google.com/file/d/{gdrive_meta['id']}/view" if gdrive_meta.get("id") else None)
        ) if gdrive_meta else None,
        "error": error,
    }


def main() -> None:
    EXTRACTED_DIR.mkdir(parents=True, exist_ok=True)
    gdrive_lookup = load_gdrive_lookup()
    books: list[dict] = []
    seen_sha: dict[str, str] = {}
    duplicates: list[dict] = []

    # 1. Library PDFs by grade
    for g in range(1, 7):
        gdir = LIBRARY_ROOT / f"grado-{g}"
        if not gdir.exists():
            continue
        for pdf in sorted(gdir.glob("*.pdf")):
            meta = gdrive_lookup.get((str(g), pdf.name))
            print(f"EXTRACT g{g}: {pdf.name}", flush=True)
            entry = extract_pdf(pdf, g, "google_drive_authorized", meta)
            if entry["sha256"] in seen_sha:
                duplicates.append({"sha256": entry["sha256"], "kept": seen_sha[entry["sha256"]], "duplicate": entry["local_path"]})
            else:
                seen_sha[entry["sha256"]] = entry["local_path"]
            books.append(entry)

    # 2. Bases curriculares (SEP Vinculación PDFs)
    bdir = LIBRARY_ROOT / "bases-curriculares"
    base_pdfs: list[dict] = []
    if bdir.exists():
        for pdf in sorted(bdir.glob("*.pdf")):
            print(f"EXTRACT base: {pdf.name}", flush=True)
            entry = extract_pdf(pdf, None, "google_drive_authorized_sep_vinculacion", None)
            base_pdfs.append(entry)

    # 3. Existing local 6th-grade references (record metadata only; skip huge OCR text dump unless needed)
    local_refs: list[dict] = []
    for ref in EXISTING_LOCAL_REFS:
        if not ref.exists():
            continue
        digest = sha256_file(ref)
        reader_pages = 0
        try:
            reader_pages = len(PdfReader(str(ref)).pages)
        except Exception:
            reader_pages = 0
        is_dup = digest in seen_sha
        local_refs.append(
            {
                "local_path": str(ref),
                "filename": ref.name,
                "size_bytes": ref.stat().st_size,
                "sha256": digest,
                "page_count": reader_pages,
                "duplicates_library_file": seen_sha.get(digest) if is_dup else None,
            }
        )

    # 4. Check core 24 + Trazos y números coverage
    expected_core: list[dict] = []
    for g in range(1, 7):
        for cat in ["proyectos_de_aula", "proyectos_escolares", "proyectos_comunitarios", "nuestros_saberes"]:
            found = [b for b in books if b["grade"] == g and b["category"] == cat]
            expected_core.append({"grade": g, "category": cat, "present": len(found) > 0, "count": len(found)})
    for g in [1, 2]:
        found = [b for b in books if b["grade"] == g and b["category"] == "trazos_y_numeros"]
        expected_core.append({"grade": g, "category": "trazos_y_numeros", "present": len(found) > 0, "count": len(found)})

    missing_core = [c for c in expected_core if not c["present"]]

    manifest = {
        "schema_version": "MULTIPLAN-LTG-LIBRARY-MANIFEST-V1",
        "library_root": str(LIBRARY_ROOT),
        "pdfs_committed_to_git": False,
        "totals": {
            "library_pdfs": len(books),
            "base_vinculacion_pdfs": len(base_pdfs),
            "native_text_books": sum(1 for b in books if b["text_availability"] == "NATIVE_TEXT"),
            "partial_text_books": sum(1 for b in books if b["text_availability"] == "PARTIAL_TEXT_NEEDS_OCR"),
            "image_only_books": sum(1 for b in books if b["text_availability"] == "IMAGE_ONLY_NEEDS_OCR"),
            "error_books": sum(1 for b in books if b["text_availability"] == "UNREADABLE_ERROR"),
            "total_pages_indexed": sum(b["page_count"] for b in books),
            "exact_sha256_duplicates": len(duplicates),
            "missing_core_books": len(missing_core),
        },
        "missing_core_books": missing_core,
        "duplicates": duplicates,
        "books": books,
        "sep_vinculacion_pdfs": base_pdfs,
        "existing_local_references_checked": local_refs,
    }

    (LIBRARY_ROOT / "library-manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    WORKTREE_MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    WORKTREE_MANIFEST.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps({"status": "MANIFEST_WRITTEN", "totals": manifest["totals"]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
