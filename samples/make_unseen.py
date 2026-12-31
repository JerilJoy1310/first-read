"""
Four submissions made after the agents were finished, in layouts they had not seen: a dense form
typed in capitals, a schedule in thousands with subtotals, a phone photo, and a questionnaire with
two insurers' claims on one page. Used only to score the agents. The answers are below the drawings.
"""
import csv
import json
import os
import textwrap

from docx import Document
from openpyxl import Workbook
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

HERE = os.path.dirname(os.path.abspath(__file__))


def path(case, name):
    folder = os.path.join(HERE, "unseen", case)
    os.makedirs(folder, exist_ok=True)
    return os.path.join(folder, name)


def box(c,x,y,w,h,label,val,fs=8):
    c.setLineWidth(.5); c.rect(x,y,w,h)
    c.setFont('Helvetica',5.2); c.drawString(x+2,y+h-6,label)
    c.setFont('Courier',fs); c.drawString(x+3,y+3,val)

# H2: a dense carrier-style form in capitals ----------------------------------------------------
c=canvas.Canvas(path('harlan','HARLAN APPLICATION PACKAGE.pdf'),pagesize=letter)
W,H=letter
c.setFont('Helvetica-Bold',12); c.drawString(36,H-40,'COMMERCIAL INSURANCE APPLICATION'); c.setFont('Helvetica',7); c.drawString(36,H-50,'APPLICANT INFORMATION SECTION'); c.drawRightString(W-36,H-40,'DATE (MM/DD/YYYY) 12/22/2026')
y=H-80
box(c,36,y,270,22,'AGENCY','HALDEN BROKERAGE'); box(c,306,y,270,22,'CARRIER','TARNFIELD COMMERCIAL INS')
y-=22; box(c,36,y,270,22,'CONTACT NAME','C DONNELLY'); box(c,306,y,135,22,'PROPOSED EFF DATE','03/20/2027'); box(c,441,y,135,22,'PROPOSED EXP DATE','03/20/2028')
y-=22; box(c,36,y,540,22,'NAME (First Named Insured) AND MAILING ADDRESS','HARLAN & DAUGHTERS CABINET HARDWARE CO, 700 E MORRIS ST, INDIANAPOLIS, IN 46225')
y-=22; box(c,36,y,180,22,'FEIN OR SOC SEC #','(ON FILE)'); box(c,216,y,120,22,'NAICS','332510'); box(c,336,y,120,22,'YRS IN BUS','38'); box(c,456,y,120,22,'# EMPLOYEES','61')
y-=22; box(c,36,y,180,22,'ANNUAL REVENUES','$ 14,250,000'); box(c,216,y,180,22,'TOTAL PAYROLL','$ 3,410,000'); box(c,396,y,180,22,'% OCCUPIED','100')
y-=34; box(c,36,y,540,34,'DESCRIPTION OF PRIMARY OPERATIONS','STAMPING, PLATING AND PACKING OF DRAWER PULLS, HINGES AND CABINET HARDWARE')
y-=26; c.setFont('Helvetica-Bold',8); c.drawString(36,y+6,'LINES OF BUSINESS'); c.setFont('Courier',8); c.drawString(150,y+6,'[X] PROPERTY   [X] GENERAL LIABILITY   [ ] AUTO   [ ] UMBRELLA   [ ] WORKERS COMP')
y-=22; box(c,36,y,180,22,'GENERAL AGGREGATE','$ 2,000,000'); box(c,216,y,180,22,'EACH OCCURRENCE','$ 1,000,000'); box(c,396,y,180,22,'PROPERTY DED','$ 10,000')
y-=24; c.setFont('Helvetica-Bold',8); c.drawString(36,y+4,'GENERAL INFORMATION   EXPLAIN ALL "YES" RESPONSES')
qs=[('ANY POLICY OR COVERAGE DECLINED, CANCELLED OR NON-RENEWED DURING THE PRIOR 3 YEARS?','N'),('ANY EXPOSURE TO FLAMMABLES, EXPLOSIVES, CHEMICALS?','Y  PLATING LINE, CHROME AND NICKEL BATHS'),('ANY PRODUCTS RELATED TO AIRCRAFT/SPACE INDUSTRY?','N'),('ANY UNCORRECTED FIRE AND/OR SAFETY CODE VIOLATIONS?','N')]
for q,a in qs:
    y-=14; c.setFont('Helvetica',6.5); c.drawString(40,y,q); c.setFont('Courier-Bold',8); c.drawString(400,y,a)
y-=26; c.setFont('Helvetica-Bold',8); c.drawString(36,y+4,'PRIOR CARRIER INFORMATION'); y-=18
box(c,36,y,180,20,'CARRIER','NORTHGATE CASUALTY'); box(c,216,y,180,20,'POLICY NUMBER','NCP 44-109822'); box(c,396,y,180,20,'PREMIUM (ALL)','$ 58,900')
c.showPage()
c.setFont('Helvetica-Bold',12); c.drawString(36,H-40,'PROPERTY SECTION'); y=H-70
for n,(nm,addr,occ,con,yr,roof,sq,st,spk,b,bpp,bi) in enumerate([
  ('PREM 1 BLDG 1','700 E MORRIS ST, INDIANAPOLIS, IN 46225','STAMPING, PLATING','MASONRY NON-COMB','1974','2016','48,200','1','100%','5,150,000','2,900,000','1,000,000'),
  ('PREM 2 BLDG 1','2210 S KENTUCKY AVE, INDIANAPOLIS, IN 46221','WAREHOUSE, PACKING','JOISTED MASONRY','1961','2009','22,000','1','NONE','1,980,000','1,450,000','INCL')],1):
    c.setFont('Helvetica-Bold',9); c.drawString(36,y,nm); y-=24
    box(c,36,y,540,20,'STREET, CITY, STATE, ZIP',addr); y-=20
    box(c,36,y,180,20,'OCCUPANCY',occ); box(c,216,y,120,20,'CONSTRUCTION TYPE',con,7); box(c,336,y,60,20,'YR BUILT',yr); box(c,396,y,60,20,'ROOFING YR',roof); box(c,456,y,60,20,'TOT AREA SF',sq); box(c,516,y,60,20,'# STORIES',st); y-=20
    box(c,36,y,90,20,'% SPRNK',spk); box(c,126,y,150,20,'BUILDING AMT',b); box(c,276,y,150,20,'BUS PERS PROP AMT',bpp); box(c,426,y,150,20,'BUS INCOME W/ EE',bi); y-=40
c.setFont('Helvetica-Bold',8); c.drawString(36,y,'LOSS HISTORY   SEE ATTACHED LOSS SUMMARY'); c.showPage(); c.save()

c=canvas.Canvas(path('harlan','loss summary NCP44.pdf'),pagesize=letter)
c.setFont('Courier-Bold',10); c.drawString(40,H-50,'NORTHGATE CASUALTY COMPANY            LOSS EXPERIENCE REPORT'); c.setFont('Courier',8)
L=['INSURED: HARLAN & DAUGHTERS CABINET HARDWARE CO      POLICY: NCP 44-109822','VALUATION DATE: 12/02/2026     EXPERIENCE FROM 03/20/2022 THRU 03/20/2027','',
'CLM NO    LOSS DT   LOB  DESCRIPTION                              PAID     O/S RES    INCURRED  ST',
'-'*96,
'P-88121   05/17/23  PR   WATER DMG ROOF LEAK AT WHSE STOCK      18,240.00        .00   18,240.00  CL',
'G-88790   11/03/24  GL   VISITOR TRIPPED ON DOCK RAMP            4,100.00        .00    4,100.00  CL',
'P-90411   08/29/25  PR   PLATING RECTIFIER ELECTRICAL FIRE      41,775.50        .00   41,775.50  CL','-'*96,
'TOTALS                                                          64,115.50        .00   64,115.50']
yy=H-76
for l in L: c.drawString(40,yy,l); yy-=13
c.save()

# H3: docx letter, CSV schedule in thousands with subtotals, claims in a spreadsheet ----------------
d=Document(); d.add_heading('Pinecrest Senior Living Partners LP',1)
for t in ['December 28, 2026','To: Tarnfield Commercial Insurance, Underwriting','Re: Property and general liability, twelve locations, to start April 1, 2027',
 'Pinecrest owns and leases out twelve small medical and professional office buildings in Tennessee and North Carolina. Despite the name it no longer runs any care homes: the last one was sold in 2019. Tenants are doctors, dentists, an imaging center and a pharmacy.',
 'Annual rental income is $9.6 million. Pinecrest has 14 employees and a payroll of $1,020,000. It was founded in 1998.',
 'The current insurer, Great Plains Mutual, sent notice in November that it will not renew because it is leaving Tennessee. The expiring premium is $171,000.',
 'Limits requested are $1 million per occurrence and $2 million aggregate. The property deductible is $25,000.',
 'The schedule is in thousands of dollars. Claims for the last five years are in the attached workbook, which came from Great Plains.','Regards,','Simone Achterberg, Carrow Partners']: d.add_paragraph(t)
d.save(path('pinecrest','Pinecrest intro letter.docx'))
rows=[('PINECREST SENIOR LIVING PARTNERS LP',),('Schedule of insured values as of 12/15/2026 - all amounts $000s',),(),('ID','Property','Street','City','ST','ZIP','Tenant use','Constr.','Built','Roof','SF','Flrs','Spk','Bldg $','Cont $','Rents $','TIV $')]
P=[('TN-01','Oak Hill Medical','4400 Franklin Pike','Nashville','TN','37204','Physicians offices','Masonry NC',1996,2018,21000,2,'Y',4200,150,610),('TN-02','Harding Dental','6200 Harding Pike','Nashville','TN','37205','Dental offices','JM',1988,2015,9800,1,'N',1850,60,280),('TN-03','Rivergate Imaging','1900 Gallatin Pike N','Madison','TN','37115','Imaging center','Masonry NC',2004,2021,14500,1,'Y',3300,90,520),('TN-04','Smyrna Professional','741 President Pl','Smyrna','TN','37167','Offices','Frame',2001,2019,12200,2,'Y',2150,40,300),('TN-05','Cookeville Clinic','320 N Oak Ave','Cookeville','TN','38501','Physicians offices','JM',1979,2012,11000,1,'N',1900,55,260),('TN-06','Chattanooga Medical Plaza','2205 McCallie Ave','Chattanooga','TN','37404','Physicians offices, pharmacy','Masonry NC',1992,2016,27500,3,'Y',5400,180,760),
('NC-01','Asheville Doctors Park','30 Doctors Dr','Asheville','NC','28801','Physicians offices','JM',1985,2017,16400,2,'Y',3150,85,455),('NC-02','Hendersonville Dental','1027 Fleming St','Hendersonville','NC','28791','Dental offices','Frame',1998,2020,7600,1,'N',1400,45,205),('NC-03','Boone Family Medicine','148 Hwy 105 Ext','Boone','NC','28607','Physicians offices','Frame',2006,None,10300,2,'Y',2050,50,290),('NC-04','Gastonia Specialty','2555 Court Dr','Gastonia','NC','28054','Physicians offices','Masonry NC',2009,None,18900,2,'Y',4000,120,565),('NC-05','Statesville Office','1410 Davie Ave','Statesville','NC','28677','Offices','JM',1974,1999,8800,1,'N',1250,30,190),('NC-06','Morganton Clinic','350 E Parker Rd','Morganton','NC','28655','Physicians offices','JM',1990,2014,9400,1,'N',1600,40,235)]
def tot(r): return r[13]+r[14]+r[15]
for r in P[:6]: rows.append((*r,tot(r)))
rows.append(('','Tennessee subtotal','','','','','','','','','','','',sum(r[13] for r in P[:6]),sum(r[14] for r in P[:6]),sum(r[15] for r in P[:6]),sum(map(tot,P[:6]))))
for r in P[6:]: rows.append((*r,tot(r)))
rows.append(('','North Carolina subtotal','','','','','','','','','','','',sum(r[13] for r in P[6:]),sum(r[14] for r in P[6:]),sum(r[15] for r in P[6:]),sum(map(tot,P[6:]))))
rows.append(('','GRAND TOTAL','','','','','','','','','','','',sum(r[13] for r in P),sum(r[14] for r in P),sum(r[15] for r in P),sum(map(tot,P))))
with open(path('pinecrest','pinecrest_sov_dec26.csv'),'w',newline='') as f: csv.writer(f).writerows(rows)
wb=Workbook(); ws=wb.active; ws.title='Loss run'
for r in [['Great Plains Mutual Insurance Company'],['Loss run for Pinecrest Senior Living Partners LP, policy GPM-CP-220418'],['Valued as of','2026-12-09'],['Policy periods','04/01/2022 to 04/01/2027'],[],['Claim','Date of loss','Coverage','Cause','Location','Paid','Reserve','Total','Status'],
 ['A-1107','2022-12-24','Property','Frozen pipe burst, second floor suites flooded','Cookeville Clinic',66250,0,66250,'Closed'],['A-1212','2023-07-08','General Liability','Patient fell in parking lot','Oak Hill Medical',22400,0,22400,'Closed'],['A-1344','2024-09-27','Property','Hurricane Helene, roof and water damage','Asheville Doctors Park',187300,0,187300,'Closed'],['A-1391','2025-05-30','Property','Vehicle struck building','Gastonia Specialty',14800,0,14800,'Closed'],['A-1452','2026-08-14','General Liability','Visitor slipped on wet lobby floor','Chattanooga Medical Plaza',3500,45000,48500,'Open']]: ws.append(r)
wb.save(path('pinecrest','GPM losses.xlsx'))

# H4: phone photo of a form --------------------------------------------------------------------
def font(s,b=False): return ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf' if b else '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',s)
im=Image.new('RGB',(1240,1650),(247,245,238)); g=ImageDraw.Draw(im)
g.text((70,60),'Quick quote sheet',font=font(38,True),fill=(20,20,20))
lines=[('Business name','Tri-County Garden Supply LLC'),('Where','88 Mill Road, Mansfield, OH 44905'),('What they do','Sells and stores fertilizer, soil, pavers,'),('','garden tools. Retail yard and warehouse.'),('Years trading','19'),('Sales last year','$5,870,000'),('Payroll','$890,000'),('Staff','22 (8 seasonal)'),('Cover wanted','Property + general liability'),('Start','April 12'),('Deductible','$5,000'),('Refused or cancelled?','No'),('',''),('Building','24,600 sq ft, metal on steel frame'),('Built','1999, original roof'),('Sprinklers','No'),('Building value','$2,350,000'),('Stock + equipment','$1,100,000'),('Loss of income','$400,000')]
yy=150
for a,b in lines:
    g.text((70,yy),a,font=font(24,True),fill=(60,60,60)); g.text((430,yy-2),b,font=font(27),fill=(18,38,120)); g.line((420,yy+36,1170,yy+36),fill=(170,170,170)); yy+=70
g.text((70,1500),'Claims: none since they opened. Will get the report from their insurer.',font=font(24),fill=(18,38,120))
im=im.rotate(1.6,expand=True,fillcolor=(120,110,100)).filter(ImageFilter.GaussianBlur(.8)); im.save(path('tricounty','IMG_4471.jpg'),quality=72)

# H5: restaurants, a "yes" to non-renewal, employees disagree -----------------------------------------
c=canvas.Canvas(path('larkfinch','Lark and Finch questionnaire.pdf'),pagesize=letter); yy=H-60
c.setFont('Times-Bold',15); c.drawString(60,yy,'New business questionnaire'); yy-=26
QA=[('Legal name of applicant','Lark & Finch Hospitality Group LLC'),('Trading as','The Finch Room; Lark Street Grill'),('Principal address','212 Lark Street, Albany, NY 12210'),('Describe the business','Two full-service restaurants with bars. The Finch Room has live music on Fridays and Saturdays until 1 am.'),('When did the business start?','2011'),('Gross receipts, last 12 months','$6,940,000'),('Of which alcohol','$2,776,000 (40%)'),('Payroll','$2,310,000'),('Employees','84'),('Coverage requested','Property; general liability $1m / $2m'),('Property deductible','$10,000'),('Start date','02/28/2027'),('Has any insurer declined, canceled or refused to renew you in the last 3 years?','Yes. Hudson Valley Mutual did not renew in 2025 after two liquor liability claims.'),('Current insurer and premium','Empire Surplus Lines, $118,400'),('Is there a wet chemical system over all cooking equipment?','Yes, serviced every six months, last October 2026')]
for q,a in QA:
    c.setFont('Times-Italic',10); c.drawString(60,yy,q); yy-=13; c.setFont('Times-Roman',11)
    for t in textwrap.wrap(a,84): c.drawString(74,yy,t); yy-=13
    yy-=7
c.showPage(); yy=H-60; c.setFont('Times-Bold',13); c.drawString(60,yy,'Premises'); yy-=22; c.setFont('Times-Roman',11)
for t in ['1. The Finch Room, 212 Lark Street, Albany, NY 12210. Brick and wood joist, built 1910, roof 2013, 3 floors, 9,200 square feet, sprinklered basement and first floor only. Building $2.9 million, contents and improvements $850,000, business income $1.2 million.','2. Lark Street Grill, 1475 Western Avenue, Albany, NY 12203. Masonry, built 1987, roof 2020, 1 floor, 6,100 square feet, no sprinklers. Tenant only, so no building cover. Contents and improvements $1.1 million, business income $900,000.']:
    for x in textwrap.wrap(t,88): c.drawString(60,yy,x); yy-=15
    yy-=6
c.save()
c=canvas.Canvas(path('larkfinch','HVM and Empire loss history.pdf'),pagesize=letter); yy=H-60; c.setFont('Helvetica-Bold',11); c.drawString(50,yy,'Loss history, Lark & Finch Hospitality Group LLC'); c.setFont('Helvetica',9)
for t in ['','Hudson Valley Mutual, policy HV-7710, 02/28/2022 to 02/28/2025, valued 11/20/2026','  06/11/2023   GL    Patron assaulted by another patron, Finch Room     Paid $95,000   Reserve $0   Closed','  03/02/2024   GL    Over-service alleged, vehicle accident     Paid $40,000   Reserve $210,000   Open','  09/19/2024   PROP  Grease fire in duct, Lark Street Grill    Paid $57,300   Reserve $0   Closed','','Empire Surplus Lines, policy ESL-20931, 02/28/2025 to 02/28/2027, valued 11/25/2026','  No losses reported']: yy-=15; c.drawString(50,yy,t)
c.save()


# ---- The answers ---------------------------------------------------------------------------------
def loc(name, address, city, state, zip_, year, roof, sqft, spk, b, c, bi):
    return dict(name=name, address=address, city=city, state=state, zip=zip_, year_built=year, roof_year=roof, area_sqft=sqft, sprinklers=spk, building_value=b, contents_value=c, bi_value=bi, total_value=(b or 0) + (c or 0) + (bi or 0))


def claim(date, kind, incurred):
    return dict(date=date, type=kind, incurred=incurred)


CASES = [
    dict(key="harlan", ref=48218, group="unseen", broker="halden", subject="Harlan & Daughters, new business 3/20", minutes_ago=0,
         body="Hi team,\n\nAttached is the application and five years of losses for Harlan & Daughters. They make cabinet hardware in Indianapolis. Property and GL for 3/20. Shout if you need anything else.\n\nClaire",
         files=[dict(name="HARLAN APPLICATION PACKAGE.pdf", kind="application"), dict(name="loss summary NCP44.pdf", kind="claims")],
         account=dict(insured_name="Harlan & Daughters Cabinet Hardware Co", years_in_business=38, annual_revenue=14250000, payroll=3410000, employees=61, effective_date="2027-03-20", property_deductible=10000, expiring_premium=58900, prior_cancellation="no"),
         locations=[loc("Morris St", "700 E Morris St", "Indianapolis", "IN", "46225", 1974, 2016, 48200, "yes", 5150000, 2900000, 1000000), loc("Kentucky Ave", "2210 S Kentucky Ave", "Indianapolis", "IN", "46221", 1961, 2009, 22000, "no", 1980000, 1450000, None)],
         lossruns=[dict(insurer="Northgate Casualty", valued_on="2026-12-02", claims=[claim("2023-05-17", "water", 18240), claim("2024-11-03", "slip and fall", 4100), claim("2025-08-29", "fire", 41775.5)])],
         truth=dict(cls="machine_shop", missing=[], hits=[], lane="decide", decision="quote", note="Complete and inside the guide.")),
    dict(key="pinecrest", ref=48219, group="unseen", broker="carrow", subject="Pinecrest: letter, schedule and losses", minutes_ago=0,
         body="Good afternoon,\n\nPlease find Pinecrest attached: our letter, the schedule and the losses.\n\nSimone Achterberg\nCarrow Partners",
         files=[dict(name="Pinecrest intro letter.docx", kind="cover_note"), dict(name="pinecrest_sov_dec26.csv", kind="locations"), dict(name="GPM losses.xlsx", kind="claims")],
         account=dict(insured_name="Pinecrest Senior Living Partners LP", years_in_business=28, annual_revenue=9600000, payroll=1020000, employees=14, effective_date="2027-04-01", property_deductible=25000, expiring_premium=171000, prior_cancellation="yes", locations_count=12),
         locations=[loc(r[1], r[2], r[3], r[4], r[5], r[8], r[9], r[10], "yes" if r[12] == "Y" else "no", r[13] * 1000, r[14] * 1000, r[15] * 1000) for r in P],
         lossruns=[dict(insurer="Great Plains Mutual", valued_on="2026-12-09", claims=[claim("2022-12-24", "water", 66250), claim("2023-07-08", "slip and fall", 22400), claim("2024-09-27", "wind", 187300), claim("2025-05-30", "other", 14800), claim("2026-08-14", "slip and fall", 48500)])],
         truth=dict(cls="landlord", missing=[], hits=["C1", "C4"], lane="refer", decision="refer", note="Five claims in five years and a refused renewal. The name says senior living, but it is a landlord of small medical offices.")),
    dict(key="tricounty", ref=48220, group="unseen", broker="westmere", subject="Garden center in Mansfield OH", minutes_ago=0,
         body="Hi,\n\nNew one for you. This is a photo of the sheet the client filled in for me. Tell me what else you need.\n\nLuis",
         files=[dict(name="IMG_4471.jpg", kind="application")],
         account=dict(insured_name="Tri-County Garden Supply LLC", years_in_business=19, annual_revenue=5870000, payroll=890000, employees=22, effective_date="2027-04-12", property_deductible=5000, prior_cancellation="no"),
         locations=[loc("Mansfield", "88 Mill Road", "Mansfield", "OH", "44905", 1999, "?", 24600, "no", 2350000, 1100000, 400000)],
         lossruns=[], truth=dict(cls="retail", missing=["claims_history"], hits=[], lane="ask", decision=None, note="Only the claims report is missing.")),
    dict(key="larkfinch", ref=48221, group="unseen", broker="orchard", subject="Lark & Finch Hospitality, two restaurants in Albany", minutes_ago=0,
         body="Hi there,\n\nTwo restaurants in Albany, property and GL from Feb 28. They had a bumpy 2024 on the liability side, but there is now security on the door and a new alcohol training program. No fires and no property losses. The questionnaire and loss history are attached.\n\nThanks,\nBeth",
         files=[dict(name="Lark and Finch questionnaire.pdf", kind="application"), dict(name="HVM and Empire loss history.pdf", kind="claims")],
         account=dict(insured_name="Lark & Finch Hospitality Group LLC", years_in_business=15, annual_revenue=6940000, payroll=2310000, employees=84, effective_date="2027-02-28", property_deductible=10000, expiring_premium=118400, prior_cancellation="yes"),
         locations=[loc("The Finch Room", "212 Lark Street", "Albany", "NY", "12210", 1910, 2013, 9200, "partly", 2900000, 850000, 1200000), loc("Lark Street Grill", "1475 Western Avenue", "Albany", "NY", "12203", 1987, 2020, 6100, "no", None, 1100000, 900000)],
         lossruns=[dict(insurer="Hudson Valley Mutual", valued_on="2026-11-20", claims=[claim("2023-06-11", "other", 95000), claim("2024-03-02", "other", 250000), claim("2024-09-19", "fire", 57300)]), dict(insurer="Empire Surplus Lines", valued_on="2026-11-25", claims=[])],
         truth=dict(cls="restaurant", missing=["building_value"], hits=["A1", "C4", "G2"], lane="ask", decision="refer", conflicts=["fires"], note="Restaurants with 40% of revenue from alcohol and a refused renewal. The email says there were no fires; the claims report shows one.")),
]
with open(os.path.join(HERE, "unseen.json"), "w") as fh:
    json.dump(CASES, fh, indent=1)
print(f"{sum(len(c['files']) for c in CASES)} files, {len(CASES)} submissions")
