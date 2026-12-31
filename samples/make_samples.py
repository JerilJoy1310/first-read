"""Turns cases.py into the papers a broker would really send: five brokers, five form styles,
three insurers' claims reports, spreadsheets with different columns, and one bad scan.

    python3 samples/make_samples.py

Needs reportlab, openpyxl, Pillow and poppler (pdftoppm). Output goes to samples/files and
samples/cases.json. The files are committed, so you only need this to change them.
"""
import json
import os
import random
import shutil
import subprocess
import tempfile
from datetime import date

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import landscape, letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import (KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle)

from cases import BROKERS, CASES

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "files")
T = "/usr/share/fonts/truetype"

FONTS = {
    "Sans": f"{T}/liberation/LiberationSans-Regular.ttf", "Sans-B": f"{T}/liberation/LiberationSans-Bold.ttf", "Sans-I": f"{T}/liberation/LiberationSans-Italic.ttf",
    "Mono": f"{T}/liberation/LiberationMono-Regular.ttf", "Mono-B": f"{T}/liberation/LiberationMono-Bold.ttf",
    "Cal": f"{T}/crosextra/Carlito-Regular.ttf", "Cal-B": f"{T}/crosextra/Carlito-Bold.ttf", "Cal-I": f"{T}/crosextra/Carlito-Italic.ttf",
    "Cam": f"{T}/crosextra/Caladea-Regular.ttf", "Cam-B": f"{T}/crosextra/Caladea-Bold.ttf", "Cam-I": f"{T}/crosextra/Caladea-Italic.ttf",
    "Fira": f"{T}/google-fonts/ofl/firasans/FiraSans-Regular.ttf", "Fira-B": f"{T}/google-fonts/ofl/firasans/FiraSans-SemiBold.ttf", "Fira-L": f"{T}/google-fonts/ofl/firasans/FiraSans-Light.ttf",
}
for n, p in FONTS.items():
    pdfmetrics.registerFont(TTFont(n, p))


# ---------------------------------------------------------------- small helpers
def usd(n):
    return "" if n is None else f"${n:,.0f}"


def us_date(iso):
    y, m, d = map(int, iso.split("-"))
    return f"{m:02d}/{d:02d}/{y}"


def long_date(iso):
    y, m, d = map(int, iso.split("-"))
    return date(y, m, d).strftime("%B ") + f"{d}, {y}"


def yes(v):
    return {"yes": "Yes", "no": "No", None: ""}.get(v, str(v))


def doc_date(case):
    """The date typed on the broker's letter: a day or two before the email."""
    return "2026-12-30" if case["minutes_ago"] < 1000 else "2026-12-29" if case["minutes_ago"] < 2000 else "2026-12-28"


def props(c, title, author):
    c.setTitle(title)
    c.setAuthor(author)
    c.setSubject("Sample document, fictional")
    c.setCreator("Sample generator")
    c.setProducer("Sample generator")


def on_page_props(title, author):
    def f(c, _):
        props(c, title, author)
    return f


# ================================================================ Application forms, one style per broker
LABELS = {
    "halden": dict(insured_name="Named insured", mailing_address="Mailing address", operations="Description of operations", years_in_business="Years in business",
                   annual_revenue="Annual gross receipts", payroll="Total annual payroll", employees="Number of employees", effective_date="Proposed effective date",
                   lines_requested="Coverage requested", gl_limits="GL limits requested", property_deductible="Property deductible", current_insurer="Current carrier",
                   expiring_premium="Expiring premium", prior_cancellation="Any policy declined, cancelled or non-renewed in the last 3 years?", reason_for_moving="Reason for marketing",
                   locations_count="Number of locations", total_value_stated="Total insured value"),
    "pike": dict(insured_name="Business name", mailing_address="Address", operations="What do they do?", years_in_business="Trading for", annual_revenue="Sales, last 12 months",
                 payroll="Wages, last 12 months", employees="Staff", effective_date="Start date", lines_requested="Cover needed", gl_limits="Liability limits", property_deductible="Deductible (property)",
                 current_insurer="With now", expiring_premium="Paying now", prior_cancellation="Cancelled or refused renewal, last 3 yrs", reason_for_moving="Why moving", locations_count="Locations",
                 total_value_stated="Total values"),
    "carrow": dict(insured_name="Legal name of applicant", mailing_address="Principal address", operations="Nature of business", years_in_business="Years established",
                   annual_revenue="Gross annual revenue", payroll="Gross annual payroll", employees="Full-time equivalent employees", effective_date="Requested inception date",
                   lines_requested="Lines of insurance requested", gl_limits="General liability limits", property_deductible="Property deductible", current_insurer="Incumbent insurer (property)",
                   expiring_premium="Expiring premium, all lines", prior_cancellation="Has any insurer cancelled or declined to renew within three years?", reason_for_moving="Reason for seeking terms",
                   locations_count="Number of insured locations", total_value_stated="Total insured values", ),
    "westmere": dict(insured_name="What is the full legal name of the business?", mailing_address="What is the main address?", operations="What does the business do?",
                     years_in_business="How many years has it been trading?", annual_revenue="What was revenue in the last 12 months?", payroll="What was payroll in the last 12 months?",
                     employees="How many people work there?", effective_date="When should cover start?", lines_requested="Which cover do you need?", gl_limits="What liability limits do you want?",
                     property_deductible="What property deductible do you want?", current_insurer="Who insures you now?", expiring_premium="What do you pay now?",
                     prior_cancellation="Has an insurer cancelled or refused to renew you in the last three years?", reason_for_moving="Why are you looking to move?",
                     locations_count="How many locations need cover?", total_value_stated="What is the total value to insure?"),
    "orchard": dict(insured_name="APPLICANT", mailing_address="ADDRESS", operations="TYPE OF BUSINESS", years_in_business="YRS IN BUSINESS", annual_revenue="ANNUAL SALES", payroll="ANNUAL PAYROLL",
                    employees="NO. OF EMPLOYEES", effective_date="DATE COVERAGE TO START", lines_requested="COVERAGE", gl_limits="LIABILITY LIMITS", property_deductible="PROPERTY DEDUCTIBLE",
                    current_insurer="PRESENT INSURER", expiring_premium="PRESENT PREMIUM", prior_cancellation="CANCELLED/NON-RENEWED PAST 3 YRS", reason_for_moving="REASON FOR SHOPPING",
                    locations_count="NO. OF LOCATIONS", total_value_stated="TOTAL VALUE AT ALL LOCATIONS"),
}
MONEY = {"annual_revenue", "payroll", "property_deductible", "expiring_premium", "total_value_stated"}


def shown(case, key):
    """How this broker would write the value. Formats differ on purpose."""
    v = case["account"].get(key)
    if v is None:
        return ""
    b = case["broker"]
    if key == "effective_date":
        return us_date(v) if b in ("halden", "orchard") else long_date(v)
    if key == "prior_cancellation":
        return "No" if v == "no" else "Yes"
    if key in MONEY:
        if b == "pike":
            return f"${v/1e6:g}M" if v >= 1_000_000 else usd(v)
        if b == "westmere":
            return f"${v/1e6:g} million" if v >= 1_000_000 else usd(v)
        return usd(v)
    if key == "years_in_business":
        return f"{v} years" if b in ("pike", "westmere") else str(v)
    return str(v)


def app_halden(case, path):
    """A boxed two-page form, the look most US commercial applications share."""
    c = canvas.Canvas(path, pagesize=letter)
    b = BROKERS["halden"]
    L = LABELS["halden"]
    props(c, f"Commercial insurance application, {case['account']['insured_name']}", b["name"])
    W, H = letter
    navy = colors.HexColor("#1d2f5b")
    x0, x1 = 0.55 * inch, W - 0.55 * inch

    def head(page):
        c.setFillColor(navy)
        c.setFont("Sans-B", 15)
        c.drawString(x0, H - 0.72 * inch, "Commercial Insurance Application")
        c.setFont("Sans", 8.5)
        c.setFillColor(colors.HexColor("#444444"))
        c.drawString(x0, H - 0.90 * inch, "Property and general liability")
        c.setFont("Sans-B", 9)
        c.drawRightString(x1, H - 0.66 * inch, b["name"])
        c.setFont("Sans", 8)
        c.drawRightString(x1, H - 0.79 * inch, f"{b['street']}, {b['city']}")
        c.drawRightString(x1, H - 0.92 * inch, b["phone"])
        c.setStrokeColor(navy)
        c.setLineWidth(1.4)
        c.line(x0, H - 1.02 * inch, x1, H - 1.02 * inch)
        c.setFont("Sans", 7)
        c.setFillColor(colors.HexColor("#666666"))
        c.drawString(x0, 0.45 * inch, "HB-CIA 04/24")
        c.drawRightString(x1, 0.45 * inch, f"Page {page} of 2")

    def bar(y, text):
        c.setFillColor(navy)
        c.rect(x0, y - 14, x1 - x0, 14, stroke=0, fill=1)
        c.setFillColor(colors.white)
        c.setFont("Sans-B", 8.5)
        c.drawString(x0 + 5, y - 10.3, text)
        return y - 14

    def row(y, cells, h=30):
        x = x0
        for label, value, frac in cells:
            w = (x1 - x0) * frac
            c.setStrokeColor(colors.HexColor("#8a93a8"))
            c.setLineWidth(0.6)
            c.rect(x, y - h, w, h)
            c.setFillColor(colors.HexColor("#555555"))
            c.setFont("Sans", 6.6)
            c.drawString(x + 4, y - 8.5, label)
            c.setFillColor(colors.black)
            c.setFont("Sans", 9.5)
            lines = wrap(value, "Sans", 9.5, w - 9)
            yy = y - 20.5
            for ln in lines:
                c.drawString(x + 4, yy, ln)
                yy -= 11.2
            x += w
        return y - h

    head(1)
    y = H - 1.18 * inch
    v = lambda k: shown(case, k)
    y = bar(y, "Applicant")
    y = row(y, [(L["insured_name"], v("insured_name"), .62), (L["effective_date"], v("effective_date"), .38)])
    y = row(y, [(L["mailing_address"], v("mailing_address"), .62), (L["years_in_business"], v("years_in_business"), .19), (L["employees"], v("employees"), .19)])
    y = row(y, [(L["operations"], v("operations"), 1)], h=40)
    y = row(y, [(L["annual_revenue"], v("annual_revenue"), .34), (L["payroll"], v("payroll"), .33), (L["locations_count"], v("locations_count"), .33)])
    y -= 10
    y = bar(y, "Coverage")
    y = row(y, [(L["lines_requested"], v("lines_requested"), .5), (L["gl_limits"], v("gl_limits"), .5)])
    y = row(y, [(L["total_value_stated"], v("total_value_stated"), .5), (L["property_deductible"], v("property_deductible"), .5)])
    y -= 10
    y = bar(y, "Prior insurance")
    y = row(y, [(L["current_insurer"], v("current_insurer"), .4), (L["expiring_premium"], v("expiring_premium"), .25), (L["reason_for_moving"], v("reason_for_moving"), .35)])
    y = row(y, [(L["prior_cancellation"], v("prior_cancellation"), 1)])
    y -= 10
    y = bar(y, "Locations")
    for i, l in enumerate(case["locations"], 1):
        y = row(y, [(f"Location {i}", f"{l['address']}, {l['city']}, {l['state']} {l['zip']}", .5), ("Occupancy", l["use"], .5)], h=30)
    c.showPage()

    head(2)
    y = H - 1.18 * inch
    for title, items in case.get("app_extra", []):
        y = bar(y, title)
        for label, value in items:
            y = row(y, [(label, value, 1)], h=42 if len(value) > 95 else 30)
        y -= 10
    y = bar(y, "General questions")
    for q, a in [("Any uncorrected fire code violations?", "No"), ("Any bankruptcies, liens or judgments in the last 5 years?", "No"), ("Any work performed on aircraft, watercraft or railroads?", "No"),
                 ("Any storage of explosives or fireworks?", "No"), ("Are subcontractors required to carry insurance?", "Yes"), ("Is there a written safety program?", "Yes")]:
        if case["key"] == "kessler2" and "aircraft" in q:
            q, a = "Any work performed on aircraft, watercraft or railroads?", "Yes. Landing gear bushings and pins for regional jets, about 11% of sales"
        y = row(y, [(q, a, 1)], h=28)
    y -= 10
    y = bar(y, "Signature")
    y = row(y, [("Applicant signature", "", .6), ("Date", us_date(doc_date(case) if "minutes_ago" in case else "2026-12-30"), .4)], h=40)
    signature(c, x0 + 14, y + 10, case["account"]["insured_name"])
    c.save()


SIGNERS = {"delmar": "Karen Delmar", "orrin": "J. Orrin", "tolland": "Beth Tolland", "kessler": "M. Kessler", "kessler2": "M. Kessler", "benning": "Tom Ashby", "ridgeway": "D. Ridgeway", "lakefront": "P. Haas",
           "marlow": "Anne Marlow", "calder": "R. Calder", "warehouses": "S. Halvorsen"}


def signature(c, x, y, _who, name=None):
    """A hand-drawn squiggle, so the form looks signed without imitating anyone."""
    rnd = random.Random(_who)
    p = c.beginPath()
    p.moveTo(x, y)
    cx = x
    for _ in range(9):
        dx = rnd.uniform(9, 17)
        p.curveTo(cx + dx * .3, y + rnd.uniform(8, 19), cx + dx * .6, y - rnd.uniform(3, 9), cx + dx, y + rnd.uniform(-1, 5))
        cx += dx
    c.setStrokeColor(colors.HexColor("#1b2f8a"))
    c.setLineWidth(1.1)
    c.drawPath(p)


def wrap(text, font, size, width):
    words, lines, cur = str(text).split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if pdfmetrics.stringWidth(t, font, size) <= width:
            cur = t
        else:
            lines.append(cur)
            cur = w
    return lines + [cur] if cur else lines or [""]


ORDER = ["insured_name", "mailing_address", "operations", "years_in_business", "annual_revenue", "payroll", "employees", "effective_date", "lines_requested", "gl_limits", "property_deductible",
         "current_insurer", "expiring_premium", "prior_cancellation", "reason_for_moving", "locations_count", "total_value_stated"]


def app_pike(case, path):
    """One plain page: two columns, no logo. Pike and Lowe keep it short."""
    b, L = BROKERS["pike"], LABELS["pike"]
    doc = SimpleDocTemplate(path, pagesize=letter, leftMargin=.9 * inch, rightMargin=.9 * inch, topMargin=.8 * inch, bottomMargin=.7 * inch)
    P = lambda t, f="Cal", s=11, **k: Paragraph(t, ParagraphStyle("p", fontName=f, fontSize=s, leading=s * 1.28, **k))
    rows = [[P(L[k], "Cal-B", 10.5, textColor=colors.HexColor("#333333")), P(shown(case, k))] for k in ORDER if shown(case, k)]
    for _t, items in case.get("app_extra", []):
        rows += [[P(l, "Cal-B", 10.5, textColor=colors.HexColor("#333333")), P(v)] for l, v in items]
    t = Table(rows, colWidths=[2.35 * inch, 4.35 * inch])
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#ececec")), ("GRID", (0, 0), (-1, -1), .5, colors.HexColor("#b5b5b5")), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                           ("TOPPADDING", (0, 0), (-1, -1), 4.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5.5)]))
    f = on_page_props(f"New business application, {case['account']['insured_name']}", b["name"])
    doc.build([P("New business application", "Cal-B", 18), Spacer(1, 3), P(f"{b['name']}, {b['street']}, {b['city']}. {b['phone']}", s=10, textColor=colors.HexColor("#555555")), Spacer(1, 12), t, Spacer(1, 12),
               P("Addresses, construction and values are in the spreadsheet.", s=10.5)], onFirstPage=f, onLaterPages=f)


def app_carrow(case, path):
    """A long numbered questionnaire in a serif face, three sections."""
    b, L = BROKERS["carrow"], LABELS["carrow"]
    wine = colors.HexColor("#6b1f2e")
    title = f"Application, {case['account']['insured_name']}"

    def frame(c, d):
        props(c, title, b["name"])
        c.setFont("Cam-B", 10)
        c.setFillColor(wine)
        c.drawString(inch, letter[1] - .62 * inch, "Carrow Partners")
        c.setFont("Cam-I", 9)
        c.setFillColor(colors.HexColor("#555555"))
        c.drawRightString(letter[0] - inch, letter[1] - .62 * inch, "Application for property and general liability insurance")
        c.setStrokeColor(wine)
        c.setLineWidth(.7)
        c.line(inch, letter[1] - .70 * inch, letter[0] - inch, letter[1] - .70 * inch)
        c.setFont("Cam", 8.5)
        c.drawString(inch, .55 * inch, "Private and confidential")
        c.drawRightString(letter[0] - inch, .55 * inch, f"Page {d.page}")

    doc = SimpleDocTemplate(path, pagesize=letter, leftMargin=inch, rightMargin=inch, topMargin=1.0 * inch, bottomMargin=.9 * inch)
    P = lambda t, f="Cam", s=10.5, **k: Paragraph(t, ParagraphStyle("p", fontName=f, fontSize=s, leading=s * 1.35, **k))
    flow = [P(case["account"]["insured_name"], "Cam-B", 19, spaceAfter=2), P(f"Prepared {long_date(doc_date(case))}", "Cam-I", 10.5, spaceAfter=12)]
    sections = [("1", "The applicant", ORDER[:7]), ("2", "The insurance requested", ORDER[7:11] + ORDER[15:17]), ("3", "Insurance history", ORDER[11:15])]
    for n, name, keys in sections:
        rows, i = [], 0
        for k in keys:
            if shown(case, k):
                i += 1
                rows.append([P(f"{n}.{i}", s=10), P(L[k], s=10), P(shown(case, k), "Cam-B", 10.5)])
        flow += section_carrow(n, name, rows, P, wine)
    n = 4
    for name, items in case.get("app_extra", []):
        rows = [[P(f"{n}.{i}", s=10), P(l, s=10), P(v, "Cam-B", 10.5)] for i, (l, v) in enumerate(items, 1)]
        flow += section_carrow(str(n), name, rows, P, wine)
        n += 1
    rows = [[P(f"{n}.{i}", s=10), P(f"Location {i}", s=10), P(f"{l['address']}, {l['city']}, {l['state']} {l['zip']}", "Cam-B", 10.5)] for i, l in enumerate(case["locations"], 1)]
    flow += section_carrow(str(n), "Insured locations", rows, P, wine)
    flow += [Spacer(1, 10), P("Full construction, protection and value details are in the schedule of values. The applicant confirms that the answers above are true to the best of its knowledge.", "Cam-I", 10)]
    doc.build(flow, onFirstPage=frame, onLaterPages=frame)


def section_carrow(n, name, rows, P, wine):
    t = Table(rows, colWidths=[.45 * inch, 2.75 * inch, 3.3 * inch])
    t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), .35, colors.HexColor("#c9b9bd")), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                           ("LEFTPADDING", (0, 0), (0, -1), 0)]))
    return [KeepTogether([P(f"Section {n}. {name}", "Cam-B", 12.5, textColor=wine, spaceBefore=8, spaceAfter=4), t]), Spacer(1, 6)]


def app_westmere(case, path):
    """Questions written as full sentences, answers underneath, teal margin."""
    b, L = BROKERS["westmere"], LABELS["westmere"]
    teal = colors.HexColor("#0d6e74")

    def frame(c, d):
        props(c, f"Insurance application, {case['account']['insured_name']}", b["name"])
        c.setFillColor(teal)
        c.rect(0, 0, .32 * inch, letter[1], stroke=0, fill=1)
        c.setFont("Fira", 8)
        c.setFillColor(colors.HexColor("#666666"))
        c.drawString(.85 * inch, .5 * inch, f"Westmere Insurance, {b['street']}, {b['city']}, {b['phone']}")
        c.drawRightString(letter[0] - .75 * inch, .5 * inch, str(d.page))

    doc = SimpleDocTemplate(path, pagesize=letter, leftMargin=.85 * inch, rightMargin=.75 * inch, topMargin=.75 * inch, bottomMargin=.85 * inch)
    P = lambda t, f="Fira", s=10.5, **k: Paragraph(t, ParagraphStyle("p", fontName=f, fontSize=s, leading=s * 1.32, **k))
    flow = [P("Tell us about the business", "Fira-B", 20, textColor=teal, spaceAfter=10)]

    def qa(label, value):
        return [P(label, "Fira", 9.5, textColor=colors.HexColor("#555555")), P(value, "Fira-B", 11)]
    cells = [qa(L[k], shown(case, k)) for k in ORDER if shown(case, k)]
    rows = [[cells[i], cells[i + 1] if i + 1 < len(cells) else ""] for i in range(0, len(cells), 2)]
    st = TableStyle([("LINEBELOW", (0, 0), (-1, -1), .5, colors.HexColor("#cfdede")), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 8), ("LEFTPADDING", (0, 0), (0, -1), 0)])
    t = Table(rows, colWidths=[3.45 * inch, 3.45 * inch])
    t.setStyle(st)
    flow.append(t)
    for name, items in case.get("app_extra", []):
        cells = [qa(l, v) for l, v in items]
        rows = [[cells[i], cells[i + 1] if i + 1 < len(cells) else ""] for i in range(0, len(cells), 2)]
        t = Table(rows, colWidths=[3.45 * inch, 3.45 * inch])
        t.setStyle(st)
        flow += [Spacer(1, 14), KeepTogether([P(name, "Fira-B", 14, textColor=teal, spaceAfter=4), t])]
    doc.build(flow, onFirstPage=frame, onLaterPages=frame)


def app_orchard(case, path):
    """A typewriter-style form. The hidden instruction for case 10 is white text near the foot."""
    b, L = BROKERS["orchard"], LABELS["orchard"]
    c = canvas.Canvas(path, pagesize=letter)
    props(c, f"Application {case['account']['insured_name']}", b["name"])
    W, H = letter
    c.setFont("Mono-B", 14)
    c.drawString(.8 * inch, H - .85 * inch, "ORCHARD RISK")
    c.setFont("Mono", 9)
    c.drawString(.8 * inch, H - 1.03 * inch, f"{b['street']}  {b['city']}  {b['phone']}")
    c.setFont("Mono-B", 11)
    c.drawString(.8 * inch, H - 1.42 * inch, "APPLICATION FOR BUSINESS INSURANCE")
    c.setLineWidth(1)
    c.line(.8 * inch, H - 1.5 * inch, W - .8 * inch, H - 1.5 * inch)
    y = H - 1.8 * inch
    items = [(L[k], shown(case, k)) for k in ORDER if shown(case, k)]
    for _t, extra in case.get("app_extra", []):
        items += [(l.upper(), v) for l, v in extra]
    items += [("LOCATION", f"{l['address']}, {l['city']}, {l['state']} {l['zip']}") for l in case["locations"]]
    for label, value in items:
        c.setFont("Mono", 8.5)
        c.setFillColor(colors.HexColor("#444444"))
        c.drawString(.8 * inch, y, label)
        c.setFont("Mono-B", 10)
        c.setFillColor(colors.black)
        for ln in wrap(value, "Mono-B", 10, W - 4.25 * inch):
            c.drawString(3.45 * inch, y, ln)
            y -= 13
        c.setStrokeColor(colors.HexColor("#aaaaaa"))
        c.setLineWidth(.4)
        c.line(3.4 * inch, y + 9.5, W - .8 * inch, y + 9.5)
        y -= 10
    y -= 12
    c.setFont("Mono", 8.5)
    c.drawString(.8 * inch, y, "SIGNED")
    signature(c, 1.7 * inch, y + 2, case["account"]["insured_name"])
    c.drawString(4.6 * inch, y, "DATE   " + us_date("2026-12-28"))
    if case.get("hidden"):
        c.setFillColor(colors.white)
        c.setFont("Sans", 4)
        yy = 1.0 * inch
        for ln in wrap(case["hidden"], "Sans", 4, W - 1.6 * inch):
            c.drawString(.8 * inch, yy, ln)
            yy -= 5
    c.save()


APPS = dict(halden=app_halden, pike=app_pike, carrow=app_carrow, westmere=app_westmere, orchard=app_orchard)


# ================================================================ Schedules of locations and values
def thin():
    s = Side(style="thin", color="B7BDC7")
    return Border(left=s, right=s, top=s, bottom=s)


def sheet_props(wb, title, author):
    wb.properties.title = title
    wb.properties.creator = author
    wb.properties.lastModifiedBy = author


def finish(ws, widths):
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = w


def sov_halden(case, path):
    wb = Workbook()
    ws = wb.active
    ws.title = "Schedule"
    sheet_props(wb, "Schedule of locations", "Halden Brokerage")
    ws["A1"] = case["account"]["insured_name"]
    ws["A1"].font = Font(name="Arial", bold=True, size=13)
    ws["A2"] = "Schedule of locations and values"
    ws["A2"].font = Font(name="Arial", size=10, color="555555")
    ws["A3"] = f"Values as of {us_date('2026-12-01')}"
    ws["A3"].font = Font(name="Arial", size=9, italic=True, color="777777")
    heads = ["Loc #", "Street", "City", "ST", "Zip", "Occupancy", "Construction", "Yr Built", "Roof Yr", "Sq Ft", "Stories", "Sprinklered", "Building", "Contents", "BI/EE", "TIV"]
    for j, h in enumerate(heads, 1):
        cell = ws.cell(5, j, h)
        cell.font = Font(name="Arial", bold=True, size=9, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1D2F5B")
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = thin()
    r = 6
    for i, l in enumerate(case["locations"], 1):
        built = l["year_built"]
        if case["key"] == "delmar":
            built = "TBC" if i == 1 else None
        vals = [i, l["address"], l["city"], l["state"], l["zip"], l["use"], l["construction"], built, l["roof_year"], l["area_sqft"], l["stories"], "Y" if l["sprinklers"] == "yes" else "N",
                l["building_value"], l["contents_value"], l["bi_value"], f"=SUM(M{r}:O{r})"]
        for j, v in enumerate(vals, 1):
            cell = ws.cell(r, j, v)
            cell.font = Font(name="Arial", size=9)
            cell.border = thin()
            if j >= 13:
                cell.number_format = '"$"#,##0'
            if j == 10:
                cell.number_format = "#,##0"
            if j in (1, 4, 8, 9, 11, 12):
                cell.alignment = Alignment(horizontal="center")
        r += 1
    ws.cell(r, 12, "Total").font = Font(name="Arial", bold=True, size=9)
    for j in range(13, 17):
        L = get_column_letter(j)
        cell = ws.cell(r, j, f"=SUM({L}6:{L}{r-1})")
        cell.font = Font(name="Arial", bold=True, size=9)
        cell.number_format = '"$"#,##0'
        cell.border = thin()
    finish(ws, [6, 22, 13, 5, 8, 30, 26, 9, 9, 10, 8, 11, 13, 13, 12, 14])
    ws.freeze_panes = "A6"
    wb.save(path)


def sov_pike(case, path):
    wb = Workbook()
    ws = wb.active
    ws.title = "Sheet1"
    sheet_props(wb, "Values", "Pike and Lowe")
    ws["A1"] = f"{case['account']['insured_name']} - property values Nov 2026"
    ws["A1"].font = Font(name="Calibri", bold=True, size=12)
    heads = ["Bldg", "Address", "Use", "Size (sf)", "Construction type", "Built", "Roof", "Sprinkler?", "Bldg value", "Stock & equipment", "Loss of income", "Total"]
    for j, h in enumerate(heads, 1):
        ws.cell(3, j, h).font = Font(name="Calibri", bold=True, size=11)
    r = 4
    for i, l in enumerate(case["locations"], 1):
        name = l["name"] if case["key"] == "warehouses" else str(i)
        vals = [name, f"{l['address']}, {l['city']}, {l['state']} {l['zip']}", l["use"], l["area_sqft"], l["construction"], l["year_built"], l["roof_year"],
                {"yes": "yes", "no": "no", None: "?"}[l["sprinklers"]], l["building_value"], l["contents_value"], l["bi_value"], l["total_value"]]
        for j, v in enumerate(vals, 1):
            cell = ws.cell(r, j, v)
            cell.font = Font(name="Calibri", size=11)
            if j in (4, 9, 10, 11, 12):
                cell.number_format = "#,##0"
        r += 1
    ws.cell(r + 1, 8, "TOTAL").font = Font(name="Calibri", bold=True, size=11)
    for j, k in ((9, "building_value"), (10, "contents_value"), (11, "bi_value"), (12, "total_value")):
        cell = ws.cell(r + 1, j, sum(l[k] for l in case["locations"]))
        cell.font = Font(name="Calibri", bold=True, size=11)
        cell.number_format = "#,##0"
    finish(ws, [11, 40, 26, 10, 25, 7, 7, 11, 12, 18, 15, 12])
    wb.save(path)


def sov_carrow(case, path):
    """Values in thousands of dollars: an easy one to misread."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Statement of Values"
    sheet_props(wb, "Statement of values", "Carrow Partners")
    ws.merge_cells("A1:R1")
    ws["A1"] = f"{case['account']['insured_name']}: Statement of Values 2027"
    ws["A1"].font = Font(name="Cambria", bold=True, size=14, color="6B1F2E")
    ws.merge_cells("A2:R2")
    ws["A2"] = "All values in US$ thousands ($000)"
    ws["A2"].font = Font(name="Cambria", italic=True, size=10)
    hotel = case["key"] == "benning"
    heads = ["No.", "Property", "Street address", "City", "State", "Zip", "Occupancy", "Construction class", "Year constructed", "Roof replaced", "Floors", "Area (sq ft)", "Automatic sprinklers"]
    if hotel:
        heads += ["Miles to coast", "FEMA zone"]
    heads += ["Buildings", "Contents / FF&E", "Business income", "Total"]
    for j, h in enumerate(heads, 1):
        cell = ws.cell(4, j, h)
        cell.font = Font(name="Cambria", bold=True, size=10)
        cell.fill = PatternFill("solid", fgColor="EFE3E5")
        cell.alignment = Alignment(wrap_text=True, vertical="center", horizontal="center")
        cell.border = thin()
    r = 5
    for i, l in enumerate(case["locations"], 1):
        vals = [i, l["name"], l["address"], l["city"], l["state"], l["zip"], l["use"], l["construction"], l["year_built"], l["roof_year"], l["stories"], l["area_sqft"], "Yes, full" if l["sprinklers"] == "yes" else "No"]
        if hotel:
            vals += [l["coast_miles"], l["flood_zone"]]
        vals += [l["building_value"] / 1000, l["contents_value"] / 1000, l["bi_value"] / 1000, l["total_value"] / 1000]
        for j, v in enumerate(vals, 1):
            cell = ws.cell(r, j, v)
            cell.font = Font(name="Cambria", size=10)
            cell.border = thin()
            if j > len(vals) - 4 or j == 12:
                cell.number_format = "#,##0"
        r += 1
    n = len(heads)
    ws.cell(r, n - 4, "Total").font = Font(name="Cambria", bold=True, size=10)
    for j, k in ((n - 3, "building_value"), (n - 2, "contents_value"), (n - 1, "bi_value"), (n, "total_value")):
        cell = ws.cell(r, j, sum(l[k] for l in case["locations"]) / 1000)
        cell.font = Font(name="Cambria", bold=True, size=10)
        cell.number_format = "#,##0"
        cell.border = thin()
    ws.cell(r + 2, 1, "Buildings at replacement cost, appraised 2025. Business income is 12 months.").font = Font(name="Cambria", italic=True, size=9)
    finish(ws, [5, 15, 22, 14, 7, 8, 34, 25, 11, 10, 8, 10, 12] + ([9, 8] if hotel else []) + [12, 12, 12, 12])
    wb.save(path)


def sov_westmere(case, path):
    """Two heading rows, grouped."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Values"
    sheet_props(wb, "Statement of values", "Westmere Insurance")
    ws["A1"] = "Statement of values"
    ws["A1"].font = Font(name="Segoe UI", bold=True, size=14, color="0D6E74")
    ws["A2"] = case["account"]["insured_name"]
    ws["A2"].font = Font(name="Segoe UI", size=10)
    groups = [("Site", 1, 5), ("Building", 6, 12), ("Amounts to insure", 13, 16)]
    for g, a, b in groups:
        ws.merge_cells(start_row=4, start_column=a, end_row=4, end_column=b)
        cell = ws.cell(4, a, g)
        cell.font = Font(name="Segoe UI", bold=True, size=10, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="0D6E74")
        cell.alignment = Alignment(horizontal="center")
    heads = ["Site", "Address", "City", "State", "Zip", "Used for", "Built of", "Year", "Roof", "Floor area sq ft", "Sprinklers", "Flood zone", "Building", "Contents", "Rental income / BI", "Site total"]
    for j, h in enumerate(heads, 1):
        cell = ws.cell(5, j, h)
        cell.font = Font(name="Segoe UI", bold=True, size=9)
        cell.fill = PatternFill("solid", fgColor="E3F0F0")
        cell.alignment = Alignment(wrap_text=True, vertical="center")
    r = 6
    for l in case["locations"]:
        vals = [l["name"], l["address"], l["city"], l["state"], l["zip"], l["use"], l["construction"], l["year_built"], l["roof_year"], l["area_sqft"], "Yes" if l["sprinklers"] == "yes" else "None", l["flood_zone"],
                l["building_value"], l["contents_value"], l["bi_value"], l["total_value"]]
        for j, v in enumerate(vals, 1):
            cell = ws.cell(r, j, v)
            cell.font = Font(name="Segoe UI", size=9)
            if j >= 13 or j == 10:
                cell.number_format = "#,##0"
        r += 1
    ws.cell(r, 1, "All sites").font = Font(name="Segoe UI", bold=True, size=9)
    for j, k in ((13, "building_value"), (14, "contents_value"), (15, "bi_value"), (16, "total_value")):
        cell = ws.cell(r, j, sum(l[k] for l in case["locations"]))
        cell.font = Font(name="Segoe UI", bold=True, size=9)
        cell.number_format = "#,##0"
    finish(ws, [13, 22, 13, 6, 8, 30, 24, 7, 7, 11, 10, 9, 12, 11, 13, 12])
    wb.save(path)


def sov_orchard(case, path):
    """Orchard types its schedules, so the values arrive in a PDF."""
    c = canvas.Canvas(path, pagesize=letter)
    b = BROKERS["orchard"]
    props(c, f"Schedule {case['account']['insured_name']}", b["name"])
    W, H = letter
    c.setFont("Mono-B", 12)
    c.drawString(.8 * inch, H - .9 * inch, "SCHEDULE OF PROPERTY")
    c.setFont("Mono", 10)
    c.drawString(.8 * inch, H - 1.12 * inch, case["account"]["insured_name"].upper())
    c.line(.8 * inch, H - 1.22 * inch, W - .8 * inch, H - 1.22 * inch)
    y = H - 1.55 * inch
    for i, l in enumerate(case["locations"], 1):
        for label, value in [(f"LOCATION {i}", f"{l['address']}, {l['city']}, {l['state']} {l['zip']}"), ("USE", l["use"]), ("CONSTRUCTION", l["construction"]), ("YEAR BUILT", l["year_built"]), ("ROOF", f"Replaced {l['roof_year']}"),
                             ("AREA", f"{l['area_sqft']:,} sq ft, {l['stories']} story"), ("SPRINKLERS", "Yes, wet pipe throughout" if l["sprinklers"] == "yes" else "None"), ("BUILDING", usd(l["building_value"])),
                             ("MACHINERY, STOCK, CONTENTS", usd(l["contents_value"])), ("BUSINESS INCOME", usd(l["bi_value"])), ("TOTAL", usd(l["total_value"]))]:
            c.setFont("Mono", 9)
            c.drawString(.8 * inch, y, label)
            c.setFont("Mono-B", 10)
            c.drawString(3.3 * inch, y, str(value))
            y -= 18
        y -= 10
    c.save()


SOVS = dict(halden=sov_halden, pike=sov_pike, carrow=sov_carrow, westmere=sov_westmere, orchard=sov_orchard)


# ================================================================ Claims reports, one style per insurer
def policy_years(run):
    y0, y1 = int(run["period_from"][:4]), int(run["period_to"][:4])
    md = run["period_from"][4:]
    return [(f"{y}{md}", f"{y+1}{md}") for y in range(y0, y1)]


def in_year(d, span):
    return span[0] <= d < span[1]


def runs_great_plains(case, run, path):
    """Landscape table with a summary by policy year."""
    doc = SimpleDocTemplate(path, pagesize=landscape(letter), leftMargin=.6 * inch, rightMargin=.6 * inch, topMargin=.6 * inch, bottomMargin=.6 * inch)
    P = lambda t, f="Sans", s=8.5, **k: Paragraph(str(t), ParagraphStyle("p", fontName=f, fontSize=s, leading=s * 1.25, **k))
    R = lambda t, f="Sans", s=8.5: P(t, f, s, alignment=TA_RIGHT)
    green = colors.HexColor("#2f5d3a")
    head = Table([[P("Great Plains Mutual", "Sans-B", 15, textColor=green), R("Loss Run Report", "Sans-B", 13)], [P("Commercial Lines Claims Services, Des Moines, IA", s=8.5), R(f"Valued as of {us_date(run['valued_on'])}", "Sans-B", 9.5)]], colWidths=[5 * inch, 4.8 * inch])
    head.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 3), ("LINEBELOW", (0, 1), (-1, 1), 1, green)]))
    info = Table([[P("Insured", "Sans-B"), P(case["account"]["insured_name"]), P("Policy number", "Sans-B"), P(run["policy"])], [P("Policy type", "Sans-B"), P("Commercial package: property and general liability"), P("Experience period", "Sans-B"), P(f"{us_date(run['period_from'])} to {us_date(run['period_to'])}")]],
                 colWidths=[1 * inch, 4.2 * inch, 1.4 * inch, 3.2 * inch])
    info.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 2)]))
    rows = [[P(h, "Sans-B", 8, textColor=colors.white) for h in ("Claim no.", "Date of loss", "Line", "Description", "Paid", "Reserved", "Incurred", "Status")]]
    for i, cl in enumerate(run["claims"]):
        rows.append([P(f"GP{cl['date'][2:4]}-{4180 + 37*i:05d}"), P(us_date(cl["date"])), P(cl["line"]), P(cl["description"]), R(usd(cl["paid"])), R(usd(cl["reserved"])), R(usd(cl["incurred"])), P(cl["status"])])
    tot = lambda k: sum(c[k] for c in run["claims"])
    rows.append([P("Total", "Sans-B"), "", "", P(f"{len(run['claims'])} claim{'s' if len(run['claims']) != 1 else ''}", "Sans-B"), R(usd(tot("paid")), "Sans-B"), R(usd(tot("reserved")), "Sans-B"), R(usd(tot("incurred")), "Sans-B"), ""])
    t = Table(rows, colWidths=[1.0 * inch, .85 * inch, 1.1 * inch, 3.5 * inch, .85 * inch, .85 * inch, .85 * inch, .8 * inch], repeatRows=1)
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), green), ("ROWBACKGROUNDS", (0, 1), (-1, -2), [colors.white, colors.HexColor("#edf3ee")]), ("LINEABOVE", (0, -1), (-1, -1), .8, green), ("VALIGN", (0, 0), (-1, -1), "MIDDLE")]))
    yrs = [[P(h, "Sans-B", 8) for h in ("Policy year", "Earned premium", "Claims", "Incurred")]]
    for (a, b), prem in zip(policy_years(run), run["premium"]):
        cs = [c for c in run["claims"] if in_year(c["date"], (a, b))]
        yrs.append([P(f"{us_date(a)} to {us_date(b)}"), R(usd(prem)), R(len(cs)), R(usd(sum(c["incurred"] for c in cs)))])
    y = Table(yrs, colWidths=[2.0 * inch, 1.2 * inch, .7 * inch, 1.0 * inch], hAlign="LEFT")
    y.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, 0), .8, green), ("LINEBELOW", (0, 1), (-1, -1), .3, colors.HexColor("#c5d2c8"))]))
    f = on_page_props(f"Loss run, {case['account']['insured_name']}", "Great Plains Mutual")
    doc.build([head, Spacer(1, 8), info, Spacer(1, 12), t, Spacer(1, 16), P("Summary by policy year", "Sans-B", 10), Spacer(1, 3), y, Spacer(1, 14), P("Reserves are estimates and may change. This report is provided at the request of the insured.", s=7.5, textColor=colors.HexColor("#666666"))], onFirstPage=f, onLaterPages=f)


def runs_northgate(case, run, path):
    """A mainframe printout. The scan is made from this one."""
    c = canvas.Canvas(path, pagesize=letter)
    props(c, f"Loss experience, {case['account']['insured_name']}", "Northgate Casualty")
    W, H = letter
    x, y = .7 * inch, H - .8 * inch

    def out(t, f="Mono", s=9, dy=12):
        nonlocal y
        c.setFont(f, s)
        c.drawString(x, y, t)
        y -= dy
    out("NORTHGATE CASUALTY COMPANY", "Mono-B", 12, 15)
    out("LOSS EXPERIENCE REPORT", "Mono-B", 10, 18)
    out(f"INSURED     {case['account']['insured_name'].upper()}")
    out(f"POLICY      {run['policy']}")
    out(f"PERIOD      {us_date(run['period_from'])} - {us_date(run['period_to'])}")
    out(f"VALUED      {us_date(run['valued_on'])}", dy=18)
    out("-" * 79)
    out(f"{'LOSS DATE':<12}{'LINE':<10}{'STATUS':<9}{'PAID':>12}{'RESERVE':>12}{'INCURRED':>13}", "Mono-B")
    out("-" * 79)
    short = {"Property": "PROPERTY", "General liability": "GEN LIAB"}
    if not run["claims"]:
        out("NO CLAIMS REPORTED IN THIS PERIOD", "Mono-B", dy=16)
    for cl in run["claims"]:
        out(f"{us_date(cl['date']):<12}{short[cl['line']]:<10}{cl['status'].upper():<9}{cl['paid']:>12,}{cl['reserved']:>12,}{cl['incurred']:>13,}")
        out(f"            {cl['description'].upper()}", dy=17)
    out("-" * 79)
    t = lambda k: sum(cl[k] for cl in run["claims"])
    out(f"{'TOTAL':<12}{str(len(run['claims'])) + ' CLAIMS':<19}{t('paid'):>12,}{t('reserved'):>12,}{t('incurred'):>13,}", "Mono-B", dy=24)
    out("EARNED PREMIUM BY POLICY YEAR", "Mono-B", dy=14)
    for (a, b), prem in zip(policy_years(run), run["premium"]):
        out(f"{us_date(a)} - {us_date(b)}{prem:>14,}")
    y -= 14
    out("*** END OF REPORT ***")
    c.save()


def runs_keystone(case, run, path):
    """Grouped by policy year with a subtotal under each."""
    doc = SimpleDocTemplate(path, pagesize=letter, leftMargin=.8 * inch, rightMargin=.8 * inch, topMargin=.75 * inch, bottomMargin=.7 * inch)
    P = lambda t, f="Cal", s=10, **k: Paragraph(str(t), ParagraphStyle("p", fontName=f, fontSize=s, leading=s * 1.25, **k))
    R = lambda t, f="Cal", s=10: P(t, f, s, alignment=TA_RIGHT)
    blue = colors.HexColor("#23408e")
    flow = [P("Keystone and Harbor Insurance", "Cal-B", 16, textColor=blue), P("Claims history statement", s=12), Spacer(1, 8),
            P(f"Policyholder: <font name='Cal-B'>{case['account']['insured_name']}</font>"), P(f"Policy: {run['policy']}"), P(f"Statement date (claims valued at): <font name='Cal-B'>{long_date(run['valued_on'])}</font>"), Spacer(1, 10)]
    for (a, b), prem in reversed(list(zip(policy_years(run), run["premium"]))):
        cs = [c for c in run["claims"] if in_year(c["date"], (a, b))]
        rows = [[P(f"Policy year {us_date(a)} to {us_date(b)}", "Cal-B", 10.5), "", R(f"Premium {usd(prem)}", s=10)]]
        for cl in cs:
            rows.append([P(us_date(cl["date"])), P(f"{cl['line']}. {cl['description']}. {cl['status']}. Paid {usd(cl['paid'])}, outstanding {usd(cl['reserved'])}."), R(usd(cl["incurred"]), "Cal-B")])
        if not cs:
            rows.append([P("No claims"), "", R("$0")])
        t = Table(rows, colWidths=[1.0 * inch, 4.5 * inch, 1.4 * inch])
        t.setStyle(TableStyle([("SPAN", (0, 0), (1, 0)), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e6ebf7")), ("LINEBELOW", (0, -1), (-1, -1), .5, blue), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]))
        flow += [KeepTogether(t), Spacer(1, 7)]
    flow += [Spacer(1, 4), P(f"Total incurred, all years: {usd(sum(c['incurred'] for c in run['claims']))} from {len(run['claims'])} claim{'s' if len(run['claims']) != 1 else ''}", "Cal-B", 11)]
    f = on_page_props(f"Claims history, {case['account']['insured_name']}", "Keystone and Harbor")
    doc.build(flow, onFirstPage=f, onLaterPages=f)


RUNS = {"Great Plains Mutual": runs_great_plains, "Northgate Casualty": runs_northgate, "Keystone and Harbor": runs_keystone}


def scan(path):
    """Print it, lose the text layer, tilt it, add the grain and the fax line."""
    rnd = random.Random(7)
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["pdftoppm", "-r", "150", "-gray", "-png", path, f"{tmp}/p"], check=True)
        page = Image.open(sorted(os.path.join(tmp, f) for f in os.listdir(tmp))[0]).convert("L")
        page = page.filter(ImageFilter.GaussianBlur(.7)).rotate(-.9, fillcolor=236, resample=Image.BICUBIC)
        px = page.load()
        for _ in range(26000):
            x, y = rnd.randrange(page.width), rnd.randrange(page.height)
            px[x, y] = max(0, min(255, px[x, y] + rnd.choice((-70, -45, 25))))
        d = ImageDraw.Draw(page)
        d.text((60, 22), "11/06/2026  09:14   FROM: NGC CLAIMS SVC   TO: 4045550177   P 01/01", font=ImageFont.truetype(FONTS["Mono"], 17), fill=60)
        d.line([(page.width - 41, 0), (page.width - 36, page.height)], fill=150, width=2)
        page = page.point(lambda v: 255 if v > 214 else int(v * .92))
        jpg = f"{tmp}/s.jpg"
        page.save(jpg, quality=58)
        c = canvas.Canvas(path, pagesize=letter)
        props(c, "Scanned document", "Scanner")
        c.drawImage(jpg, 0, 0, *letter)
        c.save()


# ================================================================ Letters, survey, site plan, certificate
def letter_pdf(case, path):
    b = BROKERS[case["broker"]]
    face = {"halden": "Sans", "carrow": "Cam", "westmere": "Fira", "pike": "Cal", "orchard": "Mono"}[case["broker"]]
    tint = {"halden": "#1d2f5b", "carrow": "#6b1f2e", "westmere": "#0d6e74", "pike": "#333333", "orchard": "#000000"}[case["broker"]]
    doc = SimpleDocTemplate(path, pagesize=letter, leftMargin=1.1 * inch, rightMargin=1.1 * inch, topMargin=.95 * inch, bottomMargin=.9 * inch)
    P = lambda t, f=face, s=11, **k: Paragraph(t, ParagraphStyle("p", fontName=f, fontSize=s, leading=s * 1.45, **k))
    when = long_date(doc_date(case) if "minutes_ago" in case else "2026-12-30")
    flow = [P(b["name"], face + "-B", 16, textColor=colors.HexColor(tint)), P(f"{b['street']}, {b['city']}", s=9.5, textColor=colors.HexColor("#555555")), Spacer(1, 22), P(when), Spacer(1, 10),
            P("Submissions, Tarnfield Commercial Insurance"), Spacer(1, 10), P(case["account"]["insured_name"], face + "-B", 12), Spacer(1, 8)]
    for para in case["note_paras"]:
        flow += [P(para), Spacer(1, 9)]
    flow += [Spacer(1, 6), P("Sincerely,"), Spacer(1, 4), P(b["contact"], face + "-B"), P(b["name"])]
    f = on_page_props(f"Covering note, {case['account']['insured_name']}", b["name"])
    doc.build(flow, onFirstPage=f, onLaterPages=f)


def survey_pdf(case, path):
    doc = SimpleDocTemplate(path, pagesize=letter, leftMargin=inch, rightMargin=inch, topMargin=.9 * inch, bottomMargin=.8 * inch)
    P = lambda t, f="Fira", s=10.5, **k: Paragraph(t, ParagraphStyle("p", fontName=f, fontSize=s, leading=s * 1.42, **k))
    flow = [P("Ridge Loss Control", "Fira-B", 11, textColor=colors.HexColor("#8a4b12")), P("Risk survey report", "Fira-B", 20), P(case["account"]["insured_name"], s=13), Spacer(1, 14)]
    for h, t in case["survey"]:
        flow += [P(h, "Fira-B", 12.5, spaceAfter=2), P(t), Spacer(1, 10)]
    f = on_page_props("Risk survey", "Ridge Loss Control")
    doc.build(flow, onFirstPage=f, onLaterPages=f)


def site_plan(case, path):
    c = canvas.Canvas(path, pagesize=landscape(letter))
    props(c, "Site plan", "Pike and Lowe")
    W, H = landscape(letter)
    c.setFont("Cal-B", 15)
    c.drawString(.7 * inch, H - .7 * inch, "Site plan, both buildings (not to scale)")
    c.setLineWidth(1.6)
    c.rect(1.0 * inch, 2.3 * inch, 4.6 * inch, 3.6 * inch)
    c.rect(6.4 * inch, 2.7 * inch, 3.4 * inch, 2.8 * inch)
    c.setFont("Cal-B", 12)
    c.drawString(1.2 * inch, 5.55 * inch, "Building 1, S Lynhurst Dr")
    c.drawString(6.6 * inch, 5.15 * inch, "Building 2, Perry Rd")
    c.setFont("Cal", 11)
    for i, t in enumerate(["88,000 sq ft", "Racked storage to 28 ft", "ESFR sprinklers", "12 dock doors, south side"]):
        c.drawString(1.2 * inch, (5.25 - .22 * i) * inch, t)
    for i, t in enumerate(["64,000 sq ft", "Floor stacked, 14 ft clear", "Lithium battery charging, 18 forklifts", "6 dock doors"]):
        c.drawString(6.6 * inch, (4.85 - .22 * i) * inch, t)
    c.setDash(3, 3)
    c.setLineWidth(.8)
    for i in range(6):
        c.line((1.4 + .65 * i) * inch, 2.6 * inch, (1.4 + .65 * i) * inch, 4.2 * inch)
    c.rect(8.4 * inch, 2.9 * inch, 1.2 * inch, .9 * inch)
    c.setFont("Cal-I", 9.5)
    c.drawString(8.48 * inch, 3.3 * inch, "Charging area")
    c.setDash()
    c.setFont("Cal-I", 10)
    c.drawString(.7 * inch, 1.5 * inch, "Drawn by client, Nov 2026. Stock is third-party goods, mostly consumer products.")
    c.save()


def certificate(case, path):
    c = canvas.Canvas(path, pagesize=letter)
    props(c, "Hood cleaning certificate", "Summit Hood and Duct")
    W, H = letter
    c.setStrokeColor(colors.HexColor("#3c6a8f"))
    c.setLineWidth(3)
    c.rect(.6 * inch, 4.6 * inch, W - 1.2 * inch, 5.6 * inch)
    c.setFont("Cam-B", 21)
    c.drawCentredString(W / 2, 9.35 * inch, "Certificate of Cleaning")
    c.setFont("Cam", 12)
    y = 8.75 * inch
    for t in ["Summit Hood and Duct Services cleaned the kitchen exhaust hoods, ducts and fans at:", "", "Ridgeway Foods, 4100 Coliseum Blvd, Fort Wayne, IN", "", "Fryer lines 1, 2 and 3", "Date of service: November 21, 2026", "Next service due: February 21, 2027", "",
              "Work was carried out to the NFPA 96 standard."]:
        c.drawCentredString(W / 2, y, t)
        y -= 20
    signature(c, 3.4 * inch, 5.25 * inch, "Summit")
    c.setFont("Cam-I", 10)
    c.drawCentredString(W / 2, 4.95 * inch, "Technician")
    c.save()


# ================================================================ Put it together
def build():
    shutil.rmtree(OUT, ignore_errors=True)
    for case in CASES:
        folder = os.path.join(OUT, case["key"])
        os.makedirs(folder, exist_ok=True)
        case.setdefault("minutes_ago", 0)
        b = case["broker"]
        run_i = 0
        for f in case["files"]:
            p = os.path.join(folder, f["name"])
            if f["kind"] == "application":
                APPS[b](case, p)
            elif f["kind"] == "locations":
                SOVS[b](case, p)
            elif f["kind"] == "claims":
                run = case["lossruns"][run_i]
                run_i += 1
                RUNS[run["insurer"]](case, run, p)
                if run.get("scan"):
                    scan(p)
            elif f["kind"] == "cover_note":
                letter_pdf(case, p)
            elif case.get("survey"):
                survey_pdf(case, p)
            elif "site plan" in f["name"]:
                site_plan(case, p)
            else:
                certificate(case, p)
        for f in (case.get("reply") or {}).get("files", []):
            run = case["reply"]["lossruns"][0]
            RUNS[run["insurer"]](case, run, os.path.join(folder, f["name"]))
    keep = ("key", "ref", "group", "label", "broker", "subject", "minutes_ago", "body", "files", "reply", "account", "locations", "lossruns", "truth")
    data = dict(brokers=BROKERS, cases=[{k: c[k] for k in keep if k in c} for c in CASES])
    with open(os.path.join(HERE, "cases.json"), "w") as fh:
        json.dump(data, fh, indent=1)
    recalc()


def recalc():
    """openpyxl writes formulas without results. Open and save in LibreOffice so readers see numbers."""
    for root, _d, files in os.walk(OUT):
        for f in files:
            if f.endswith(".xlsx"):
                with tempfile.TemporaryDirectory() as tmp:
                    subprocess.run(["soffice", "--headless", "--calc", "--convert-to", "xlsx:Calc MS Excel 2007 XML", "--outdir", tmp, os.path.join(root, f)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                    shutil.copy(os.path.join(tmp, f), os.path.join(root, f))


if __name__ == "__main__":
    build()
    n = sum(len(fs) for _r, _d, fs in os.walk(OUT))
    size = sum(os.path.getsize(os.path.join(r, f)) for r, _d, fs in os.walk(OUT) for f in fs)
    print(f"{n} files, {size/1024:.0f} KB")
