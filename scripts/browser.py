"""Smoke-test both distributions using Chrome and an isolated, temporary database."""
import json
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
        expect(el("#save")).to_be_disabled()
        expect(el(".hit")).to_have_count(0)
        el("#submit").click()
        expect(el("#reader")).to_contain_text("Aucun passage")
        el("[data-tab=bench]").click()
        expect(el("#metrics")).to_contain_text("38 / 40")
        expect(el("#metrics")).to_contain_text("37 / 40")
        el("#stress button").first.click()
        expect(el(".coverage")).to_be_visible()
        el("#strict").check()
        expect(el(".hit")).to_have_count(0)
        el("#compare").click()
        expect(el(".columns > div p")).to_have_count(3)
        el("#strict").uncheck()
        expect(el(".coverage")).to_be_visible()
        el("[data-tab=library]").click()
        expect(el(".book")).to_have_count(6)
    el("[data-tab=search]").click()
    el("#switch").click()
    el("#files").set_input_files(pdf)
    expect(el("[data-filter]")).to_have_count(1)
    el("[data-tab=library]").click()
    el("[data-filter]").click()
    el("#q").fill("ordonnancement")
    el("#submit").click()
    expect(el("#reader")).to_contain_text("PAGE 2 / 2")
    expect(el("#aiOption")).to_be_visible()
    with page.expect_download() as save:
        el("#save").click()
    assert "p. 2" in Path(save.value.path()).read_text()
    el("[data-tab=library]").click()
    page.once("dialog", lambda d: d.accept())
    el("[data-remove]").click()
    expect(el("[data-filter]")).to_have_count(0)
    assert not errors, errors


def hosted(page, width, pdf):
    """Serve the exact Pages artifact, including the PDF worker."""
    el = page.locator
    errors, requests = [], []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("request", lambda r: requests.append((r.method, r.url)))
    page.set_default_timeout(10000)
    page.goto("http://127.0.0.1:8081/")
    expect(el("#aiOption")).to_be_hidden()
    el("#compare").click()
    expect(el(".columns > div")).to_have_count(3)
    el("[data-engine=bm25]").first.click()
    expect(el("#mode")).to_have_value("bm25")
    el("#switch").click()
    el("#files").set_input_files(pdf)
    expect(el("[data-filter]")).to_have_count(1)
    expect(el("#search")).to_be_visible()
    el("#q").fill("ordonnancement")
    el("#submit").click()
    expect(el("#paper canvas")).to_have_count(1)
    expect(el("#reader")).to_contain_text("PAGE 2 / 2")
    el("#prev").click()
    expect(el(".pageNav")).to_contain_text("Page 1 / 2")
    el("#returnPage").click()
    expect(el("#paper canvas")).to_have_count(1)
    el("#pin").click()
    expect(el("#pin")).to_have_attribute("aria-pressed","true")
    el("[data-tab=notes]").click()
    expect(el(".note")).to_have_count(1)
    el("textarea").fill("Mon annotation")
    with page.expect_download() as save:
        el("#exportNotes").click()
    assert "Mon annotation" in Path(save.value.path()).read_text()
    with page.expect_download() as backup:
        el("#backup").click()
    archive = json.loads(Path(backup.value.path()).read_text())
    assert archive["cards"][0]["note"] == "Mon annotation"
    assert "context" not in archive["cards"][0]

    def restore(data):
        el("#archive").set_input_files({"name":"notes.json","mimeType":"application/json",
                                       "buffer":json.dumps(data).encode()})

    el("[data-drop]").click()
    restore(dict(archive, cards=archive["cards"] + [{}]))
    expect(el("#archiveStatus")).to_contain_text("annulé")
    expect(el(".note")).to_have_count(0)
    restore(archive)
    expect(el("textarea")).to_have_value("Mon annotation")
    el("textarea").fill("Correction")
    restore(archive)
    expect(el("#archiveStatus")).to_contain_text("1 doublon")
    expect(el("textarea")).to_have_value("Correction")
    el("#start").click()
    expect(el("#answer")).to_be_hidden()
    el("#reveal").click()
    el("#again").click()
    el("#retry").click()
    expect(el("#answer")).to_be_hidden()
    el("#reveal").click()
    el("#known").click()
    expect(el("#retry")).to_have_count(0)
    expect(el("#quiz")).to_contain_text("1 / 1")
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    el("[data-tab=library]").click()
    page.once("dialog", lambda d: d.accept())
    el("#clear").click()
    expect(el("[data-filter]")).to_have_count(0)
    expect(el("#badge")).to_be_empty()
    el("#files").set_input_files({"name":"notes.txt","mimeType":"text/plain",
                                  "buffer":b"Page une\fDocument <script>injection</script> testeur"})
    expect(el("[data-filter]")).to_have_count(1)
    el("#q").fill("testeur")
    el("#submit").click()
    expect(el("#reader")).to_contain_text("PAGE 2 / 2")
    expect(el("#reader script")).to_have_count(0)
    page.reload()
    el("#switch").click()
    expect(el("[data-filter]")).to_have_count(0)
    assert not errors, errors
    for method, url in requests:
        assert method == "GET" and (url.startswith("http://127.0.0.1:8081/vendor/")
                                    or url == "http://127.0.0.1:8081/"), (method, url)


with tempfile.TemporaryDirectory() as tmp:
    pdf = Path(tmp, "cours.pdf")
    canvas = Canvas(str(pdf))
    for title in ["Rappels", "Algorithme d’ordonnancement"]:
        canvas.drawString(40, 700, title)
        canvas.showPage()
    canvas.save()
    static = subprocess.Popen([sys.executable, "-m", "http.server", "8081",
                               "--directory", "dist", "--bind", "127.0.0.1"])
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
                page = browser.new_page(viewport={"width": width, "height": 920})
                hosted(page, width, pdf)
                page.close()
            browser.close()
    finally:
        static.terminate()
        static.wait(timeout=10)
        proc.terminate()
        proc.wait(timeout=10)
