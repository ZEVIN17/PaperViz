"""Generate small OFL webfont subsets from the locked packages. No remote font services."""
from pathlib import Path
import re
from subprocess import check_output
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.recordingPen import DecomposingRecordingPen

base = Path(__file__).resolve().parent
packages = base.parent / "node_modules"
output = base / "fonts"
output.mkdir(exist_ok=True)
# Include dynamic labels and the localized copy, but do not ship all
# body glyphs a second time just for the headings in the display family.
text = "".join((base / file).read_text("utf-8") for file in ("page.cjs", "desk.js"))
text += (base / "reading.cjs").read_text("utf-8").split("function feedback(")[0]
html = check_output([
    "node", "-e",
    "process.stdout.write(require('./page.cjs').render({lang:'zh',prefix:'',version:'',downloads:[],screens:{}}))"
], cwd=base, text=True, encoding="utf-8")
headings = re.findall(r"<h[1-3]\b[^>]*>(.*?)</h[1-3]>", html, re.S)
headings += re.findall(r'<p data-frame="\d+"[^>]*>(.*?)</p>', html, re.S)
quotes = re.findall(r'<p class="aside">(.*?)</p>', html)
assert headings and len(quotes) == 4

def glyphs(s):
    return {ord(ch) for ch in s if ord(ch) >= 0x3000}

for family, name, label, chars in [
    ("noto-sans-sc", "noto-sans-sc", "Study Sans", glyphs(text)),
    ("noto-sans-sc", "locale", "Study Locale", glyphs("简体中文")),
    ("noto-serif-sc", "noto-serif-sc", "Study Serif", glyphs("".join(headings))),
]:
    src = packages / "@fontsource-variable" / family / "files" / (family + "-chinese-simplified-wght-normal.woff2")
    font = TTFont(src, recalcTimestamp=False)
    options = subset.Options()
    options.name_IDs += [0, 13, 14]
    sub = subset.Subsetter(options=options)
    sub.populate(unicodes=chars)
    sub.subset(font)
    for table in font["name"].names:
        if table.nameID in (1,3,4,6,16):
            value = label.replace(" ", "") if table.nameID == 6 else label
            table.string = value.encode(table.getEncoding())
    font.flavor = "woff2"
    font.save(output / (name + ".woff2"))

needed = glyphs("".join(quotes))
cmap, metrics, outlines = {}, {}, {}
notdef = ".notdef"
outlines[notdef] = TTGlyphPen(None).glyph()
metrics[notdef] = (1000, 0)
for file in sorted((packages / "lxgw-wenkai-webfont" / "files").glob("lxgwwenkai-regular-subset-*.woff2")):
    font = TTFont(file, recalcTimestamp=False)
    table = font.getBestCmap()
    for code in sorted(needed & table.keys()):
        name = "uni%04X" % code
        original = table[code]
        source = font.getGlyphSet()
        pen = DecomposingRecordingPen(source)
        source[original].draw(pen)
        out = TTGlyphPen(None)
        pen.replay(out)
        outlines[name] = out.glyph()
        cmap[code] = name
        metrics[name] = font["hmtx"][original]
        needed.remove(code)
    if not needed:
        break
if needed:
    raise ValueError("Missing glyphs " + str(needed))
builder = FontBuilder(1000, isTTF=True)
builder.setupGlyphOrder(list(outlines))
builder.setupCharacterMap(cmap)
builder.setupGlyf(outlines)
builder.setupHorizontalMetrics(metrics)
builder.setupHorizontalHeader(ascent=880,descent=-120)
builder.setupOS2(sTypoAscender=880,sTypoDescender=-120,usWinAscent=1000,usWinDescent=240)
builder.setupNameTable({"familyName":"Study Quotation","styleName":"Regular",
    "copyright":font["name"].getDebugName(0),"licenseDescription":"SIL Open Font License, Version 1.1"})
builder.setupPost()
builder.font["head"].created = builder.font["head"].modified = 3800000000
builder.font.recalcTimestamp = False
builder.font.flavor = "woff2"
builder.save(output / "wenkai.woff2")
