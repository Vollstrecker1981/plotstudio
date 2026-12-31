#!/usr/bin/env python3
"""Sends the selection, or the whole drawing, to PlotStudio on this computer. It never cuts anything.

Part of PlotStudio, https://github.com/Vollstrecker1981/plotstudio
SPDX-License-Identifier: GPL-3.0-or-later
"""
import copy
import json
import os
import re
import tempfile
import urllib.error
import urllib.parse
import urllib.request

import inkex
from inkex import command

HERE = os.path.dirname(os.path.abspath(__file__))
HREFS = ("href", "{http://www.w3.org/1999/xlink}href")
TEXTS = ("text", "flowRoot")
# A proxy must never get to see what stays on this computer.
WEB = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def settings():
    """Texts in the language of PlotStudio and the place where it tells its address"""
    with open(os.path.join(HERE, "plotstudio_send.json"), encoding="utf-8") as file:
        return json.load(file)


def addresses(runtime):
    """The address PlotStudio left behind when it started, then the usual one"""
    try:
        with open(runtime, encoding="utf-8") as file:
            url = json.load(file)["url"]
        if re.fullmatch(r"http://127\.0\.0\.1:\d+", url):
            yield url
    except (OSError, ValueError, KeyError, TypeError):
        pass
    yield "http://127.0.0.1:4747"


def find(runtime):
    for url in addresses(runtime):
        try:
            with WEB.open(url + "/health", timeout=3) as answer:
                if answer.read(20) == b"plotstudio":
                    return url
        except (OSError, ValueError):
            continue
    return None


def name_of(element):
    return element.tag.rsplit("}", 1)[-1] if isinstance(element.tag, str) else ""


def only(svg, wanted):
    """Takes out everything that was not selected. What a clone or a text on a path refers to stays, but unseen."""
    by_id = {e.get("id"): e for e in svg.iter() if isinstance(e.tag, str) and e.get("id")}
    keep, above, queue, needed = set(), set(), [by_id[i] for i in wanted if i in by_id], []
    chosen = list(queue)
    for element in chosen:
        keep.update(element.iter())
        above.update(element.iterancestors())
    seen = set()
    while queue:
        for element in queue.pop().iter():
            for key in HREFS:
                target = by_id.get((element.get(key) or "").lstrip("#"))
                if target is not None and target not in seen:
                    seen.add(target)
                    queue.append(target)
                    if target not in keep and not any(name_of(a) == "defs" for a in target.iterancestors()):
                        needed.append(target)
    copies = [copy.deepcopy(e) for e in needed]

    def clean(parent):
        for child in list(parent):
            if child in keep or name_of(child) in ("defs", "style", "namedview", "metadata"):
                continue
            if child in above:
                clean(child)
            else:
                parent.remove(child)

    clean(svg)
    if copies:
        defs = svg.makeelement("{http://www.w3.org/2000/svg}defs", {})
        defs.extend(copies)
        svg.insert(0, defs)


class SendToPlotStudio(inkex.EffectExtension):
    def effect(self):
        info = settings()
        say = info["texts"]
        url = find(info["runtime"])
        if not url:
            inkex.errormsg(say["off"])
            return
        document = copy.deepcopy(self.document)
        root = document.getroot()
        title = os.path.splitext(root.get("{http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd}docname") or "Inkscape")[0]
        selected = [i for i in self.svg.selection.ids]
        if selected:
            only(root, selected)
        with tempfile.TemporaryDirectory(prefix="plotstudio-") as folder:
            path = os.path.join(folder, "drawing.svg")
            document.write(path, encoding="utf-8", xml_declaration=True)
            # Inkscape knows its fonts best, so it turns the letters into paths itself.
            if any(name_of(e) in TEXTS for e in root.iter()):
                out = os.path.join(folder, "paths.svg")
                command.inkscape(path, export_type="svg", export_filename=out, export_text_to_path=True, export_plain_svg=True)
                path = out
            with open(path, "rb") as file:
                body = file.read()
        request = urllib.request.Request(
            url + "/open-svg?" + urllib.parse.urlencode({"name": title}), data=body, method="POST", headers={"Content-Type": "image/svg+xml"}
        )
        try:
            with WEB.open(request, timeout=60) as answer:
                answer.read()
        except urllib.error.HTTPError as error:
            inkex.errormsg(error.read().decode("utf-8", "replace")[:500] if error.code == 422 else say["old"])
        except OSError:
            inkex.errormsg(say["off"])


if __name__ == "__main__":
    SendToPlotStudio().run()
