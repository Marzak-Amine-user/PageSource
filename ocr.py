"""Opt-in local OCR. Page images are passed over pipes, never written to disk."""
import os
import shutil
import subprocess
from threading import Lock

OCR_LOCK = Lock()


def available():
    return bool(shutil.which("pdftoppm") and shutil.which("tesseract"))


def recognize(raw, number):
    if not available():
        raise ValueError("OCR indisponible. Installez Poppler et Tesseract ou utilisez Docker.")
    lang = os.getenv("PS_OCR_LANG", "fra+eng")
    page = str(number)
    try:
        with OCR_LOCK:
            image = subprocess.run(
                ["pdftoppm", "-f", page, "-l", page, "-singlefile", "-scale-to",
                 "2200", "-gray", "-"],
                input=raw, check=True, capture_output=True, timeout=30,
            ).stdout
            text = subprocess.run(
                ["tesseract", "stdin", "stdout", "-l", lang, "--dpi", "220"],
                input=image, check=True, capture_output=True, timeout=35,
            ).stdout
        return text.decode("utf8").strip()
    except (OSError, subprocess.SubprocessError) as err:
        raise ValueError(f"OCR impossible page {number}. Vérifiez les langues installées.") from err
