"""Smoke-test both distributions using Chrome and an isolated, temporary database."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

import httpx
from playwright.sync_api import sync_playwright, expect
from reportlab.pdfgen.canvas import Canvas


def exercise(page, width, pdf):
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    el = page.locator
    page.set_default_timeout(6000)
    for url in (Path("dist/index.html").resolve().as_uri(), "http://127.0.0.1:8000"):
        page.goto(url)
        expect(el("#reader")).to_contain_text("marge totale")
        assert page.evaluate("document.body.scrollWidth <= innerWidth")
        page.screenshot(path=f"local/screens/{width}.png", full_page=True)
        el("#q").fill("zoologie australienne")
        el("#submit").click()
        expect(el("#reader")).to_contain_text("Aucun passage")
        el("[data-tab=bench]").click()
        expect(el("#metrics")).to_contain_text("38 / 40")
        el("[data-tab=library]").click()
        expect(el(".book")).to_have_count(6)
    el("#switch").click()
    el("#files").set_input_files(pdf)
    expect(el("[data-filter]")).to_have_count(1)
    el("[data-filter]").click()
    el("#q").fill("ordonnancement")
    el("#submit").click()
    expect(el("#reader")).to_contain_text("PAGE 2 / 2")
    with page.expect_download() as save:
        el("#save").click()
    assert "p. 2" in Path(save.value.path()).read_text()
    el("[data-tab=library]").click()
    page.once("dialog", lambda d: d.accept())
    el("[data-remove]").click()
    expect(el("[data-filter]")).to_have_count(0)
    assert not errors, errors


with tempfile.TemporaryDirectory() as tmp:
    pdf = Path(tmp, "cours.pdf")
    canvas = Canvas(str(pdf))
    for title in ["Rappels", "Algorithme d’ordonnancement"]:
        canvas.drawString(40, 700, title)
        canvas.showPage()
    canvas.save()
    proc = subprocess.Popen([sys.executable, "-m", "uvicorn", "server:app"],
                            env=dict(os.environ, PS_HOME=tmp))
    try:
        for _ in range(60):
            try:
                httpx.get("http://127.0.0.1:8000",trust_env=False).raise_for_status()
                break
            except httpx.ConnectError:
                time.sleep(.25)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome")
            for width in (1440, 375):
                page = browser.new_page(viewport={"width":width,"height":920})
                exercise(page, width, pdf)
                page.close()
            browser.close()
    finally:
        proc.terminate()
        proc.wait(timeout=10)
