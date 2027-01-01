"""Idempotently seed rich demo data into the local development database.

Safety rules:
* Refuses to run unless APP_ENV is development/test.
* Creates/updates only dedicated demo records (demo.*@example.com emails and
  their linked requests/services/history). Existing non-demo rows are untouched.
* Re-running refreshes demo availability freshness and keeps the dataset
  deterministic without creating duplicate requests/reviews/offers.
"""

from __future__ import annotations

import hashlib
import os
import sys
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from io import BytesIO
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import psycopg2
from dotenv import load_dotenv
from PIL import Image, ImageDraw, ImageFont
from psycopg2.extras import Json
from pypdf import PdfWriter

from app.utils.upload_storage import (
    PrivateStorageError,
    read_private_file,
    save_private_file,
)

load_dotenv(BACKEND_ROOT / ".env")

NOW = datetime.now(timezone.utc)
AVATAR_COLORS = [
    "#F25C05",
    "#0F766E",
    "#1D4ED8",
    "#7C3AED",
    "#BE123C",
    "#B45309",
    "#0369A1",
    "#4338CA",
    "#15803D",
    "#C2410C",
]
HOUR = timedelta(hours=1)
DAY = timedelta(days=1)

CUSTOMERS = [
    {
        "key": "asha",
        "name": "Asha Kulkarni",
        "email": "demo.customer.asha@example.com",
        "mobile": "9000000101",
        "address_line": "Flat 402, Shree Residency, Amrapali Marg",
        "area": "Vaishali Nagar",
        "city": "Jaipur",
        "state": "Rajasthan",
        "pincode": "302021",
        "lat": 26.9189,
        "lon": 75.7397,
    },
    {
        "key": "rohan",
        "name": "Rohan Patil",
        "email": "demo.customer.rohan@example.com",
        "mobile": "9000000102",
        "address_line": "House 21, Green Meadows, Madhyam Marg",
        "area": "Mansarovar",
        "city": "Jaipur",
        "state": "Rajasthan",
        "pincode": "302020",
        "lat": 26.8500,
        "lon": 75.7500,
    },
    {
        "key": "neha",
        "name": "Neha Joshi",
        "email": "demo.customer.neha@example.com",
        "mobile": "9000000103",
        "address_line": "B-704, Shyam Heights, Shyam Nagar",
        "area": "Shyam Nagar",
        "city": "Jaipur",
        "state": "Rajasthan",
        "pincode": "302019",
        "lat": 26.9000,
        "lon": 75.7600,
    },
    {
        "key": "arjun",
        "name": "Arjun Mehta",
        "email": "demo.customer.arjun@example.com",
        "mobile": "9000000104",
        "address_line": "Flat 8, Sunshine Towers, Vidyadhar Nagar",
        "area": "Vidyadhar Nagar",
        "city": "Jaipur",
        "state": "Rajasthan",
        "pincode": "302023",
        "lat": 26.9500,
        "lon": 75.7600,
    },
]

DROP_OFFS = [
    {
        "address": "Shop 4, MI Road, C-Scheme, Jaipur",
        "lat": 26.9100,
        "lon": 75.8000,
    },
    {
        "address": "Flat 14, Ashiana Umang, Jagatpura, Jaipur",
        "lat": 26.8280,
        "lon": 75.8600,
    },
    {
        "address": "Office 302, Corporate Park, Gopalpura, Jaipur",
        "lat": 26.8700,
        "lon": 75.7800,
    },
    {
        "address": "Tower B, Vastu Vihar, Jagatpura, Jaipur",
        "lat": 26.8350,
        "lon": 75.8500,
    },
]

PARTNER_DEFAULTS = {
    "gender": "male",
    "dob": date(1990, 6, 15),
    "city": "Jaipur",
    "state": "Rajasthan",
    "working_days": [1, 2, 3, 4, 5, 6],
    "start_time": "09:00",
    "end_time": "19:00",
    "availability": "online",
    "work_status": "available",
    "approval": "approved",
    "ratings": [],
    "skills": [],
    "languages": ["Hindi", "English"],
    "tools_included": True,
    "created_days_ago": 300,
    "max_concurrent_jobs": 3,
    "accepting_work": True,
    "review_reason": None,
}


def P(**kwargs):
    data = dict(PARTNER_DEFAULTS)
    data.update(kwargs)
    return data


PARTNERS = [
    # ---------------- Plumber (5 partners, primary selection demo service)
    P(
        key="plumber_rohan",
        name="Rohan Deshmukh",
        email="demo.partner.plumber.rohan@example.com",
        mobile="9000000201",
        dob=date(1988, 4, 12),
        address_line="12, Shivneri Apartments, Vaishali Nagar",
        area="Vaishali Nagar",
        pincode="302021",
        lat=26.9189,
        lon=75.7397,
        skills=["Leak repair", "Tap and mixer fitting", "Drain cleaning"],
        service_name="Plumber",
        service_mode="on_site",
        description="Licensed plumber for tap leaks, bathroom fittings, drain cleaning and water tank repairs with basic tools included.",
        experience_years=8,
        price_amount=499,
        price_unit="per_visit",
        service_radius_km=12,
        max_concurrent_jobs=3,
        working_days=[1, 2, 3, 4, 5, 6],
        start_time="08:30",
        end_time="19:30",
        ratings=[5, 5, 5, 4, 5, 5],
    ),
    P(
        key="plumber_suresh",
        name="Suresh Jadhav",
        email="demo.partner.plumber.suresh@example.com",
        mobile="9000000202",
        dob=date(1983, 9, 22),
        address_line="7, Aravalli Colony, Shyam Nagar",
        area="Shyam Nagar",
        pincode="302019",
        lat=26.9000,
        lon=75.7600,
        skills=["Pipe fitting", "Bathroom fitting", "Water pump repair"],
        service_name="Plumber",
        service_mode="on_site",
        description="Senior plumber for concealed pipe work, bathroom fittings, motor repairs and complete leakage diagnosis at home.",
        experience_years=10,
        price_amount=599,
        price_unit="per_visit",
        service_radius_km=12,
        max_concurrent_jobs=3,
        working_days=[1, 2, 3, 4, 5, 6],
        start_time="09:00",
        end_time="20:00",
        ratings=[5, 4, 5, 4],
    ),
    P(
        key="plumber_amit",
        name="Amit Kulkarni",
        email="demo.partner.plumber.amit@example.com",
        mobile="9000000203",
        dob=date(1991, 1, 8),
        address_line="Flat 3B, Green Valley, Jhotwara",
        area="Jhotwara",
        pincode="302012",
        lat=26.9300,
        lon=75.7200,
        skills=["Leak repair", "Drain cleaning", "Tap installation"],
        service_name="Plumber",
        service_mode="on_site",
        description="Quick-response plumber for kitchen and bathroom leaks, blocked drains, tap replacement and minor pipe work.",
        experience_years=7,
        price_amount=449,
        price_unit="per_visit",
        service_radius_km=15,
        max_concurrent_jobs=2,
        work_status="busy",
        working_days=[1, 2, 3, 4, 5],
        start_time="09:30",
        end_time="18:30",
        ratings=[4, 5, 4],
    ),
    P(
        key="plumber_ganesh",
        name="Ganesh Shinde",
        email="demo.partner.plumber.ganesh@example.com",
        mobile="9000000204",
        dob=date(1980, 11, 2),
        address_line="18, Tonk Road, Malviya Nagar",
        area="Malviya Nagar",
        pincode="302017",
        lat=26.8530,
        lon=75.8120,
        skills=["Water tank repair", "Pipe fitting", "Leak repair", "Drain cleaning"],
        service_name="Plumber",
        service_mode="on_site",
        description="Experienced plumber for water tank lines, overhead pump work, major leak repairs and drain blockages across Jaipur.",
        experience_years=12,
        price_amount=399,
        price_unit="per_visit",
        service_radius_km=20,
        max_concurrent_jobs=4,
        availability="offline",
        work_status="available",
        working_days=[1, 2, 3, 4, 5, 6],
        start_time="08:00",
        end_time="19:00",
        ratings=[5, 5, 4, 5, 5],
    ),
    P(
        key="plumber_sneha",
        name="Sneha Joshi",
        email="demo.partner.plumber.sneha@example.com",
        mobile="9000000205",
        gender="female",
        dob=date(1993, 7, 19),
        address_line="A-201, Shanti CHS, Murlipura",
        area="Murlipura",
        pincode="302039",
        lat=26.9500,
        lon=75.7100,
        skills=["Tap and fixture installation", "Leak repair", "Bathroom fitting"],
        service_name="Plumber",
        service_mode="on_site",
        description="Detail-oriented plumber specialising in bathroom accessories, tap installation, sink fitting and small repairs.",
        experience_years=5,
        price_amount=699,
        price_unit="per_visit",
        service_radius_km=20,
        max_concurrent_jobs=3,
        start_time="09:00",
        end_time="18:00",
        ratings=[5, 4],
    ),
    # ---------------- Electrician (2 partners)
    P(
        key="electrician_vikram",
        name="Vikram Pawar",
        email="demo.partner.electrician.vikram@example.com",
        mobile="9000000206",
        dob=date(1986, 2, 27),
        address_line="44, Amrapali Circle, Vaishali Nagar",
        area="Vaishali Nagar",
        pincode="302021",
        lat=26.9200,
        lon=75.7450,
        skills=["House wiring", "Switchboard repair", "Fan and light installation", "Fault finding"],
        service_name="Electrician",
        service_mode="on_site",
        description="Certified electrician for wiring, switchboards, fan and light installation, fault finding and appliance fitting.",
        experience_years=9,
        price_amount=599,
        price_unit="per_visit",
        service_radius_km=15,
        max_concurrent_jobs=3,
        working_days=[1, 2, 3, 4, 5, 6],
        start_time="08:30",
        end_time="19:00",
        ratings=[5, 5, 4],
    ),
    P(
        key="electrician_kavita",
        name="Kavita Shah",
        email="demo.partner.electrician.kavita@example.com",
        mobile="9000000207",
        gender="female",
        dob=date(1992, 12, 5),
        address_line="9, Vidyadhar Nagar Sector 2",
        area="Vidyadhar Nagar",
        pincode="302023",
        lat=26.9500,
        lon=75.7600,
        skills=["Switchboard repair", "Appliance installation", "Inverter and UPS"],
        service_name="Electrician",
        service_mode="on_site",
        description="Reliable electrician for switchboard faults, inverter setup, appliance installation and home safety checks.",
        experience_years=6,
        price_amount=749,
        price_unit="per_visit",
        service_radius_km=12,
        max_concurrent_jobs=2,
        work_status="busy",
        working_days=[1, 2, 3, 4, 5, 6],
        start_time="10:00",
        end_time="18:30",
        ratings=[4, 4, 3],
    ),
    # ---------------- Deep Home Cleaning (2 partners)
    P(
        key="cleaning_priya",
        name="Priya Patil",
        email="demo.partner.cleaning.priya@example.com",
        mobile="9000000208",
        gender="female",
        dob=date(1994, 3, 16),
        address_line="6, Kalwar Road, Jhotwara",
        area="Jhotwara",
        pincode="302012",
        lat=26.9320,
        lon=75.7180,
        skills=["Deep home cleaning", "Kitchen cleaning", "Bathroom cleaning", "Sofa cleaning"],
        service_name="Deep Home Cleaning",
        service_mode="on_site",
        description="Professional deep home cleaning for flats, kitchens and bathrooms with team, machines and eco-friendly supplies.",
        experience_years=6,
        price_amount=1499,
        price_unit="per_job",
        service_radius_km=20,
        max_concurrent_jobs=3,
        working_days=[1, 2, 3, 4, 5, 6],
        start_time="08:00",
        end_time="18:00",
        ratings=[5, 5, 4],
    ),
    P(
        key="cleaning_meera",
        name="Meera Nair",
        email="demo.partner.cleaning.meera@example.com",
        mobile="9000000209",
        gender="female",
        dob=date(1989, 8, 9),
        address_line="Flat 12, Pratap Nagar Heights, Pratap Nagar",
        area="Pratap Nagar",
        pincode="302033",
        lat=26.8050,
        lon=75.8200,
        skills=["Deep home cleaning", "Move-in cleaning", "Sofa and carpet cleaning"],
        service_name="Deep Home Cleaning",
        service_mode="on_site",
        description="Move-in and festive deep cleaning specialist with steam sanitisation, sofa shampooing and balcony cleaning.",
        experience_years=8,
        price_amount=1999,
        price_unit="per_job",
        service_radius_km=22,
        max_concurrent_jobs=3,
        availability="offline",
        work_status="available",
        working_days=[1, 2, 3, 4, 5, 6],
        start_time="09:00",
        end_time="18:00",
        ratings=[4, 4, 5],
    ),
    # ---------------- Single-partner services
    P(
        key="ac_imran",
        name="Imran Shaikh",
        email="demo.partner.ac.imran@example.com",
        mobile="9000000210",
        dob=date(1990, 5, 21),
        address_line="Shop 2, Sector 4, Malviya Nagar",
        area="Malviya Nagar",
        pincode="302017",
        lat=26.8530,
        lon=75.8120,
        skills=["AC gas refill", "AC servicing", "Split AC installation"],
        service_name="AC Repair & Service",
        service_mode="on_site",
        description="AC repair and servicing for split and window units including gas refill, coil cleaning and installation checks.",
        experience_years=7,
        price_amount=749,
        price_unit="per_visit",
        service_radius_km=15,
        max_concurrent_jobs=2,
        working_days=[1, 2, 3, 4, 5, 6],
        start_time="09:00",
        end_time="19:00",
        ratings=[5, 4, 4],
    ),
    P(
        key="carpenter_rajesh",
        name="Rajesh Verma",
        email="demo.partner.carpenter.rajesh@example.com",
        mobile="9000000211",
        dob=date(1979, 10, 30),
        address_line="Plot 17, Jagatpura Road, Jagatpura",
        area="Jagatpura",
        pincode="302017",
        lat=26.8280,
        lon=75.8600,
        skills=["Furniture repair", "Door and window work", "Modular installation", "Bed assembly"],
        service_name="Carpenter",
        service_mode="on_site",
        description="Experienced carpenter for furniture repair, door and window work, bed assembly and modular cupboard fixes.",
        experience_years=12,
        price_amount=549,
        price_unit="per_visit",
        service_radius_km=18,
        max_concurrent_jobs=3,
        work_status="busy",
        working_days=[1, 2, 3, 4, 5, 6],
        start_time="09:00",
        end_time="19:00",
        ratings=[5, 4, 4, 5],
    ),
    P(
        key="painter_anil",
        name="Anil Gupta",
        email="demo.partner.painter.anil@example.com",
        mobile="9000000212",
        dob=date(1993, 6, 11),
        address_line="22, Sikar Road, Murlipura",
        area="Murlipura",
        pincode="302039",
        lat=26.9500,
        lon=75.7100,
        skills=["Interior painting", "Exterior painting", "Wall putty"],
        service_name="Painter",
        service_mode="on_site",
        description="Interior and exterior painting with surface preparation, putty touch-ups and clean masking of furniture.",
        experience_years=5,
        price_amount=899,
        price_unit="per_day",
        service_radius_km=20,
        max_concurrent_jobs=2,
        start_time="08:30",
        end_time="18:30",
        ratings=[4, 4],
    ),
    P(
        key="pest_sunita",
        name="Sunita Rao",
        email="demo.partner.pest.sunita@example.com",
        mobile="9000000213",
        gender="female",
        dob=date(1987, 1, 25),
        address_line="5, Vatika Central, Jagatpura",
        area="Jagatpura",
        pincode="302017",
        lat=26.8400,
        lon=75.8700,
        skills=["Cockroach control", "Termite treatment", "Mosquito fogging"],
        service_name="Pest Control",
        service_mode="on_site",
        description="Safe home pest control for cockroaches, ants, mosquitoes and termites with child-safe treatment options.",
        experience_years=9,
        price_amount=1299,
        price_unit="per_job",
        service_radius_km=16,
        max_concurrent_jobs=2,
        availability="offline",
        work_status="available",
        working_days=[1, 2, 3, 4, 5, 6],
        start_time="09:00",
        end_time="18:00",
        ratings=[5, 4, 5],
    ),
    P(
        key="appliance_deepak",
        name="Deepak Yadav",
        email="demo.partner.appliance.deepak@example.com",
        mobile="9000000214",
        dob=date(1991, 11, 14),
        address_line="12, Vidyadhar Nagar Sector 4",
        area="Vidyadhar Nagar",
        pincode="302023",
        lat=26.9500,
        lon=75.7600,
        skills=["Washing machine repair", "Refrigerator repair", "Microwave repair"],
        service_name="Appliance Repair",
        service_mode="on_site",
        description="Doorstep repair for washing machines, refrigerators, microwaves and water purifiers with diagnostic check.",
        experience_years=8,
        price_amount=649,
        price_unit="per_visit",
        service_radius_km=14,
        max_concurrent_jobs=2,
        working_days=[1, 2, 3, 4, 5, 6],
        start_time="09:30",
        end_time="19:00",
        ratings=[4, 4, 3],
    ),
    # ---------------- Bike Courier (4 partners, pickup & drop route demo)
    P(
        key="bike_arjun",
        name="Arjun Singh",
        email="demo.partner.bike.arjun@example.com",
        mobile="9000000215",
        dob=date(1995, 4, 2),
        address_line="Near Bus Stand, Civil Lines",
        area="Civil Lines",
        pincode="302006",
        lat=26.9200,
        lon=75.7900,
        skills=["Document courier", "Small parcel", "Medicine delivery"],
        service_name="Bike Courier",
        service_mode="pickup_drop",
        description="Quick bike courier for documents, small parcels, medicines and gifts across Jaipur with careful handling.",
        experience_years=5,
        price_amount=149,
        price_unit="per_job",
        service_radius_km=15,
        max_concurrent_jobs=5,
        working_days=[0, 1, 2, 3, 4, 5, 6],
        start_time="08:00",
        end_time="21:00",
        ratings=[5, 5, 4, 4],
    ),
    P(
        key="bike_sahil",
        name="Sahil Khan",
        email="demo.partner.bike.sahil@example.com",
        mobile="9000000216",
        dob=date(1996, 9, 18),
        address_line="Shop 8, MI Road Market, C-Scheme",
        area="C-Scheme",
        pincode="302001",
        lat=26.9100,
        lon=75.8000,
        skills=["Small parcel", "Food delivery", "Document courier"],
        service_name="Bike Courier",
        service_mode="pickup_drop",
        description="Same-day bike courier for small parcels, food boxes, documents and personal pickups with live coordination.",
        experience_years=4,
        price_amount=129,
        price_unit="per_job",
        service_radius_km=18,
        max_concurrent_jobs=5,
        working_days=[0, 1, 2, 3, 4, 5, 6],
        start_time="08:30",
        end_time="21:30",
        ratings=[4, 5, 4],
    ),
    P(
        key="bike_farhan",
        name="Farhan Ali",
        email="demo.partner.bike.farhan@example.com",
        mobile="9000000217",
        dob=date(1992, 2, 7),
        address_line="11, Amrapali Marg, Vaishali Nagar",
        area="Vaishali Nagar",
        pincode="302021",
        lat=26.9189,
        lon=75.7397,
        skills=["Document courier", "Gift delivery", "Small parcel"],
        service_name="Bike Courier",
        service_mode="pickup_drop",
        description="Careful bike courier for fragile gifts, cakes, documents and urgent parcels with insulated delivery bag.",
        experience_years=6,
        price_amount=119,
        price_unit="per_job",
        service_radius_km=12,
        max_concurrent_jobs=5,
        working_days=[0, 1, 2, 3, 4, 5, 6],
        start_time="09:00",
        end_time="21:00",
        ratings=[5, 5],
    ),
    P(
        key="bike_nilesh",
        name="Nilesh Patil",
        email="demo.partner.bike.nilesh@example.com",
        mobile="9000000218",
        dob=date(1998, 12, 1),
        address_line="4, Madhyam Marg, Mansarovar",
        area="Mansarovar",
        pincode="302020",
        lat=26.8480,
        lon=75.7520,
        skills=["Small parcel", "Document courier"],
        service_name="Bike Courier",
        service_mode="pickup_drop",
        description="Affordable bike courier for everyday small parcels, documents and local deliveries around west Jaipur.",
        experience_years=3,
        price_amount=179,
        price_unit="per_job",
        service_radius_km=14,
        max_concurrent_jobs=5,
        availability="offline",
        work_status="available",
        working_days=[1, 2, 3, 4, 5, 6],
        start_time="09:00",
        end_time="19:00",
        ratings=[4],
    ),
    # ---------------- Mini Truck Delivery (2 partners)
    P(
        key="truck_imtiaz",
        name="Imtiaz Shaikh",
        email="demo.partner.truck.imtiaz@example.com",
        mobile="9000000219",
        dob=date(1985, 7, 30),
        address_line="19, Kalwar Road, Jhotwara",
        area="Jhotwara",
        pincode="302012",
        lat=26.9320,
        lon=75.7180,
        skills=["Furniture shifting", "Appliance transport", "Loading support"],
        service_name="Mini Truck Delivery",
        service_mode="pickup_drop",
        description="Mini truck pickup and drop for furniture, appliances and shop stock with loading support and careful packing.",
        experience_years=8,
        price_amount=25,
        price_unit="per_km",
        service_radius_km=25,
        max_concurrent_jobs=5,
        working_days=[0, 1, 2, 3, 4, 5, 6],
        start_time="07:00",
        end_time="20:00",
        ratings=[5, 4, 4],
    ),
    P(
        key="truck_balaji",
        name="Balaji Rao",
        email="demo.partner.truck.balaji@example.com",
        mobile="9000000220",
        dob=date(1982, 3, 12),
        address_line="8, Sitapura Chowk, Sitapura",
        area="Sitapura",
        pincode="302022",
        lat=26.7900,
        lon=75.8300,
        skills=["House shifting", "Office relocation", "Furniture transport"],
        service_name="Mini Truck Delivery",
        service_mode="pickup_drop",
        description="Mini truck for house shifting, office relocation and furniture transport with careful loading and unloading.",
        experience_years=10,
        price_amount=499,
        price_unit="per_job",
        service_radius_km=25,
        max_concurrent_jobs=5,
        working_days=[0, 1, 2, 3, 4, 5, 6],
        start_time="07:30",
        end_time="20:00",
        ratings=[4, 4],
    ),
    # ---------------- Admin moderation examples
    P(
        key="pending_karan",
        name="Karan Mehta",
        email="demo.partner.pending.karan@example.com",
        mobile="9000000221",
        dob=date(1994, 8, 24),
        address_line="Flat 5, Vaishali View, Vaishali Nagar",
        area="Vaishali Nagar",
        pincode="302021",
        lat=26.9200,
        lon=75.7450,
        skills=["Window cleaning", "Glass cleaning"],
        service_name="Window Cleaning",
        service_mode="on_site",
        description="Exterior and interior window cleaning for flats and offices using ladder, squeegee and streak-free solution.",
        experience_years=2,
        price_amount=399,
        price_unit="per_visit",
        service_radius_km=10,
        max_concurrent_jobs=1,
        approval="pending",
        availability="offline",
        work_status="available",
    ),
    P(
        key="rejected_nisha",
        name="Nisha Verma",
        email="demo.partner.rejected.nisha@example.com",
        mobile="9000000222",
        gender="female",
        dob=date(1996, 5, 10),
        address_line="Flat 9, Vidyadhar Residency, Vidyadhar Nagar",
        area="Vidyadhar Nagar",
        pincode="302023",
        lat=26.9500,
        lon=75.7600,
        skills=["Pet grooming", "Pet bath"],
        service_name="Pet Grooming at Home",
        service_mode="on_site",
        description="At-home pet grooming and bath services for small dogs and cats with grooming kit included.",
        experience_years=1,
        price_amount=799,
        price_unit="per_job",
        service_radius_km=10,
        max_concurrent_jobs=1,
        approval="rejected",
        availability="offline",
        work_status="available",
        review_reason="Service category is not supported yet.",
    ),
]

HISTORY_TITLES = {
    "Plumber": [
        "Kitchen sink leak repair",
        "Bathroom tap replacement",
        "Drain blockage cleaning",
        "Washbasin pipe fitting",
        "Water tank inlet repair",
        "Toilet flush repair",
    ],
    "Electrician": [
        "Ceiling fan installation",
        "Switchboard repair",
        "Room wiring inspection",
        "LED light fitting",
    ],
    "Deep Home Cleaning": [
        "2 BHK deep cleaning",
        "Kitchen deep cleaning",
        "Bathroom deep cleaning",
        "Sofa and carpet cleaning",
    ],
    "AC Repair & Service": [
        "Split AC gas refill",
        "AC servicing and cleaning",
        "Window AC repair",
    ],
    "Carpenter": [
        "Wardrobe door repair",
        "Bed assembly",
        "Kitchen cabinet hinge fix",
        "Door lock fitting",
    ],
    "Painter": [
        "Living room repainting",
        "Bedroom wall touch-up",
        "Exterior wall painting",
    ],
    "Pest Control": [
        "Cockroach pest control",
        "Termite treatment",
        "Mosquito fogging",
    ],
    "Appliance Repair": [
        "Washing machine repair",
        "Refrigerator cooling issue",
        "Microwave repair",
    ],
    "Bike Courier": [
        "Deliver documents envelope",
        "Send small parcel across city",
        "Pick up medicine and deliver",
        "Courier birthday gift box",
    ],
    "Mini Truck Delivery": [
        "Shift sofa and table",
        "Move refrigerator and washing machine",
        "Transport office chairs",
    ],
}

REVIEW_COMMENTS = {
    5: [
        "Very professional and on time. Work was neat and tidy.",
        "Explained the issue clearly and fixed it completely.",
        "Great service, fair price and polite behaviour.",
        "Arrived on schedule and cleaned up after finishing.",
    ],
    4: [
        "Good work overall, arrived a little late but did a neat job.",
        "Helpful and skilled. Would book again for similar work.",
        "Job was completed properly after a small follow-up.",
    ],
    3: [
        "Service was okay, needed a follow-up visit to finish properly.",
        "Work got done but communication about timing could be better.",
    ],
}

REQUEST_COLUMNS = [
    "customer_id",
    "partner_id",
    "category_id",
    "engagement_mode",
    "location_model",
    "title",
    "details",
    "product_description",
    "product_notes",
    "pickup_address",
    "pickup_latitude",
    "pickup_longitude",
    "drop_address",
    "drop_latitude",
    "drop_longitude",
    "work_address",
    "work_locality",
    "work_latitude",
    "work_longitude",
    "timing_mode",
    "within_minutes",
    "scheduled_at",
    "pricing_mode",
    "initial_price",
    "current_price",
    "agreed_price",
    "last_proposed_by",
    "negotiation_rounds",
    "assignment_mode",
    "service_key",
    "service_name",
    "broadcast_radius_km",
    "status",
    "expires_at",
    "reserved_at",
    "reservation_expires_at",
    "confirmed_at",
    "picked_up_at",
    "started_at",
    "completion_submitted_at",
    "completion_note",
    "completed_at",
    "cancelled_at",
    "cancel_reason",
    "failure_reason",
    "pickup_code",
    "delivery_code",
    "code_attempts",
    "created_at",
    "updated_at",
]


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    import math

    radius = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * radius * math.asin(math.sqrt(min(1.0, a)))


def service_key(name: str) -> str:
    return " ".join(name.lower().split())


def money(value):
    return None if value is None else Decimal(str(value)).quantize(Decimal("0.01"))


def _font(size: int):
    for path in (
        r"C:\Windows\Fonts\arialbd.ttf",
        r"C:\Windows\Fonts\segoeuib.ttf",
        r"C:\Windows\Fonts\arial.ttf",
    ):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def _draw_centered(draw: ImageDraw.ImageDraw, text: str, y: int, width: int, font, fill="#0F172A"):
    bbox = draw.textbbox((0, 0), text, font=font)
    x = max(0, (width - (bbox[2] - bbox[0])) // 2)
    draw.text((x, y), text, font=font, fill=fill)


def avatar_bytes(name: str, color: str) -> bytes:
    width = height = 512
    img = Image.new("RGB", (width, height), "#FFF7F1")
    draw = ImageDraw.Draw(img)
    draw.ellipse((48, 48, width - 48, height - 48), fill="#FFE4D1")
    draw.ellipse((108, 108, width - 108, height - 108), fill=color)
    initials = "".join(part[0] for part in name.split()[:2] if part).upper()
    font = _font(170)
    bbox = draw.textbbox((0, 0), initials, font=font)
    tx = (width - (bbox[2] - bbox[0])) // 2
    ty = (height - (bbox[3] - bbox[1])) // 2 - bbox[1]
    draw.text((tx, ty), initials, font=font, fill="white")
    buf = BytesIO()
    img.save(buf, "JPEG", quality=88)
    return buf.getvalue()


def document_image_bytes(title: str, subtitle: str, accent: str = "#F25C05") -> bytes:
    width, height = 900, 560
    img = Image.new("RGB", (width, height), "#FFFFFF")
    draw = ImageDraw.Draw(img)
    draw.rectangle((0, 0, width, 96), fill=accent)
    draw.text((42, 28), "DELIVERY PARTNER PLATFORM · DEMO", font=_font(28), fill="white")
    draw.rounded_rectangle((36, 128, width - 36, height - 36), radius=24, outline="#E2E8F0", width=4)
    draw.text((72, 176), title, font=_font(46), fill="#0F172A")
    _draw_centered(draw, subtitle, 260, width, _font(30), "#475569")
    _draw_centered(draw, "DEMO DOCUMENT — NOT A REAL CERTIFICATE", 360, width, _font(26), "#C2410C")
    _draw_centered(draw, "Generated dummy data for local UI testing", 410, width, _font(24), "#64748B")
    buf = BytesIO()
    img.save(buf, "PNG", optimize=True)
    return buf.getvalue()


def photo_attachment_bytes(title: str, subtitle: str) -> bytes:
    width, height = 960, 640
    img = Image.new("RGB", (width, height), "#F8FAFC")
    draw = ImageDraw.Draw(img)
    draw.rectangle((0, 0, width, 110), fill="#FFF1E4")
    draw.rectangle((0, 110, width, 118), fill="#F25C05")
    draw.text((44, 35), title, font=_font(38), fill="#7C2D12")
    draw.rounded_rectangle((48, 170, width - 48, height - 90), radius=24, fill="#E2E8F0")
    draw.ellipse((150, 240, 360, 450), fill="#CBD5E1")
    draw.rounded_rectangle((440, 250, 800, 310), radius=14, fill="#CBD5E1")
    draw.rounded_rectangle((440, 335, 720, 395), radius=14, fill="#CBD5E1")
    _draw_centered(draw, subtitle, height - 66, width, _font(26), "#64748B")
    buf = BytesIO()
    img.save(buf, "JPEG", quality=88)
    return buf.getvalue()


def pdf_bytes(title: str) -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=595, height=842)
    writer.add_metadata(
        {
            "/Title": title,
            "/Author": "Delivery Partner Platform Demo",
            "/Subject": "Dummy PDF attachment for local UI testing",
        }
    )
    buf = BytesIO()
    writer.write(buf)
    return buf.getvalue()


def attachment_extension(mime_type: str) -> str:
    return {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "application/pdf": ".pdf",
    }[mime_type]


def _existing_file_ok(storage_key: str | None) -> bool:
    if not storage_key:
        return False
    try:
        read_private_file(storage_key)
        return True
    except PrivateStorageError:
        return False


def upsert_user(cur, *, name, email, mobile, role, active_role, created_at):
    cur.execute("SELECT id FROM users WHERE LOWER(email) = LOWER(%s)", (email,))
    row = cur.fetchone()
    if row:
        user_id = row[0]
        cur.execute(
            """UPDATE users
               SET full_name = %s, mobile = %s, is_mobile_verified = TRUE,
                   is_email_verified = TRUE, account_status = 'active',
                   updated_at = NOW()
               WHERE id = %s""",
            (name, mobile, user_id),
        )
    else:
        cur.execute(
            """INSERT INTO users
                   (full_name, mobile, email, is_mobile_verified, is_email_verified,
                    account_status, created_at, updated_at)
               VALUES (%s, %s, %s, TRUE, TRUE, 'active', %s, %s)
               RETURNING id""",
            (name, mobile, email, created_at, created_at),
        )
        user_id = cur.fetchone()[0]
    cur.execute(
        """INSERT INTO user_roles (user_id, role) VALUES (%s, %s)
           ON CONFLICT (user_id, role) DO NOTHING""",
        (user_id, role),
    )
    cur.execute(
        "UPDATE users SET active_role = %s, updated_at = NOW() WHERE id = %s",
        (active_role, user_id),
    )
    return user_id


def active_admin_id(cur) -> int:
    cur.execute(
        """SELECT a.user_id
           FROM admin_users a
           JOIN users u ON u.id = a.user_id
           WHERE a.is_active AND u.account_status = 'active'
           ORDER BY a.user_id
           LIMIT 1"""
    )
    row = cur.fetchone()
    if row is None:
        raise RuntimeError("No active Admin account found. Create an admin account before seeding.")
    return row[0]


def ensure_kyc_documents(cur, partner_id: int, partner: dict, uploaded_at: datetime):
    for doc_type, label in (
        ("aadhaar", "Aadhaar Card"),
        ("pan", "PAN Card"),
        ("address_proof", "Address Proof"),
    ):
        cur.execute(
            """SELECT 1 FROM partner_kyc_documents
               WHERE partner_profile_id = %s AND document_type = %s AND is_current
               LIMIT 1""",
            (partner_id, doc_type),
        )
        if cur.fetchone() is not None:
            continue
        data = document_image_bytes(label, partner["name"])
        storage_key = save_private_file("kyc", data, ".png")
        digest = hashlib.sha256(data).hexdigest()
        number_hash = (
            None
            if doc_type == "address_proof"
            else hashlib.sha256(f"DEMO-{doc_type.upper()}-{partner['email']}".encode()).hexdigest()
        )
        cur.execute(
            """INSERT INTO partner_kyc_documents
                   (partner_profile_id, document_type, document_number_hash,
                    file_storage_key, file_sha256, mime_type, file_size_bytes,
                    version, is_current, uploaded_at)
               VALUES (%s, %s, %s, %s, %s, 'image/png', %s, 1, TRUE, %s)""",
            (partner_id, doc_type, number_hash, storage_key, digest, len(data), uploaded_at),
        )


def ensure_approval_history(cur, partner_id: int, spec: dict, admin_id: int, submitted_at: datetime):
    cur.execute(
        "SELECT COUNT(*) FROM partner_approval_reviews WHERE partner_profile_id = %s",
        (partner_id,),
    )
    if cur.fetchone()[0]:
        return
    cur.execute(
        """INSERT INTO partner_approval_reviews
               (partner_profile_id, reviewer_user_id, from_kyc_status, to_kyc_status,
                reason, required_document_types, created_at)
           VALUES (%s, %s, 'submitted', 'under_review', NULL, '{}'::TEXT[], %s)""",
        (partner_id, admin_id, submitted_at + DAY),
    )
    if spec["approval"] == "approved":
        cur.execute(
            """INSERT INTO partner_approval_reviews
                   (partner_profile_id, reviewer_user_id, from_kyc_status, to_kyc_status,
                    reason, required_document_types, created_at)
               VALUES (%s, %s, 'under_review', 'approved', 'Profile and KYC documents verified.', '{}'::TEXT[], %s)""",
            (partner_id, admin_id, submitted_at + 2 * DAY),
        )
    elif spec["approval"] == "rejected":
        cur.execute(
            """INSERT INTO partner_approval_reviews
                   (partner_profile_id, reviewer_user_id, from_kyc_status, to_kyc_status,
                    reason, required_document_types, created_at)
               VALUES (%s, %s, 'under_review', 'rejected', %s, '{}'::TEXT[], %s)""",
            (partner_id, admin_id, "Address proof is unclear. Please upload a fresh utility bill.", submitted_at + 2 * DAY),
        )


def upsert_partner(cur, admin_id: int, spec: dict, index: int):
    created_days_ago = 240 + index * 17
    created_at = NOW - timedelta(days=created_days_ago)
    submitted_at = created_at + DAY
    approved_at = created_at + 3 * DAY
    active_role = "partner" if spec["approval"] == "approved" else None
    partner_id = upsert_user(
        cur,
        name=spec["name"],
        email=spec["email"],
        mobile=spec["mobile"],
        role="partner",
        active_role=active_role,
        created_at=created_at,
    )

    cur.execute(
        """SELECT profile_photo_storage_key, profile_photo_mime_type, profile_photo_size_bytes
           FROM partner_profiles WHERE user_id = %s""",
        (partner_id,),
    )
    existing_photo = cur.fetchone()
    if existing_photo and _existing_file_ok(existing_photo[0]):
        photo_key, photo_mime, photo_size = existing_photo
    else:
        photo_data = avatar_bytes(spec["name"], AVATAR_COLORS[index % len(AVATAR_COLORS)])
        photo_key = save_private_file("profile-photos", photo_data, ".jpg")
        photo_mime = "image/jpeg"
        photo_size = len(photo_data)

    if spec["approval"] == "approved":
        kyc_status, approval_status = "approved", "approved"
    elif spec["approval"] == "rejected":
        kyc_status, approval_status = "rejected", "rejected"
    else:
        kyc_status, approval_status = "under_review", "pending"

    cur.execute(
        """INSERT INTO partner_profiles
               (user_id, date_of_birth, gender, address_line, city, state, pincode,
                profile_photo_storage_key, profile_photo_mime_type, profile_photo_size_bytes,
                profile_photo_updated_at, kyc_status, approval_status, submitted_at,
                created_at, updated_at)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
           ON CONFLICT (user_id) DO UPDATE SET
               date_of_birth = EXCLUDED.date_of_birth,
               gender = EXCLUDED.gender,
               address_line = EXCLUDED.address_line,
               city = EXCLUDED.city,
               state = EXCLUDED.state,
               pincode = EXCLUDED.pincode,
               profile_photo_storage_key = EXCLUDED.profile_photo_storage_key,
               profile_photo_mime_type = EXCLUDED.profile_photo_mime_type,
               profile_photo_size_bytes = EXCLUDED.profile_photo_size_bytes,
               profile_photo_updated_at = EXCLUDED.profile_photo_updated_at,
               kyc_status = EXCLUDED.kyc_status,
               approval_status = EXCLUDED.approval_status,
               submitted_at = EXCLUDED.submitted_at,
               updated_at = EXCLUDED.updated_at""",
        (
            partner_id,
            spec["dob"],
            spec["gender"],
            spec["address_line"],
            spec["city"],
            spec["state"],
            spec["pincode"],
            photo_key,
            photo_mime,
            photo_size,
            created_at + timedelta(hours=6),
            kyc_status,
            approval_status,
            submitted_at,
            created_at,
            approved_at if spec["approval"] != "pending" else submitted_at + 2 * DAY,
        ),
    )

    ensure_kyc_documents(cur, partner_id, spec, submitted_at + timedelta(hours=4))
    ensure_approval_history(cur, partner_id, spec, admin_id, submitted_at)

    if spec["approval"] == "approved":
        if spec["approval"] == "approved" and spec["availability"] == "online":
            live_lat = spec.get("live_lat", spec["lat"])
            live_lon = spec.get("live_lon", spec["lon"])
            cur.execute(
                """INSERT INTO partner_availability
                       (user_id, status, work_status, latitude, longitude,
                        location_updated_at, status_changed_at, created_at, updated_at)
                   VALUES (%s, 'online', %s, %s, %s, NOW(), NOW() - INTERVAL '2 hours', %s, NOW())
                   ON CONFLICT (user_id) DO UPDATE SET
                       status = 'online',
                       work_status = EXCLUDED.work_status,
                       latitude = EXCLUDED.latitude,
                       longitude = EXCLUDED.longitude,
                       location_updated_at = NOW(),
                       status_changed_at = NOW() - INTERVAL '2 hours',
                       updated_at = NOW()""",
                (partner_id, spec["work_status"], live_lat, live_lon, created_at),
            )
        else:
            cur.execute(
                """INSERT INTO partner_availability
                       (user_id, status, work_status, latitude, longitude,
                        location_updated_at, status_changed_at, created_at, updated_at)
                   VALUES (%s, 'offline', %s, NULL, NULL, NULL, NOW() - INTERVAL '3 hours', %s, NOW())
                   ON CONFLICT (user_id) DO UPDATE SET
                       status = 'offline',
                       work_status = EXCLUDED.work_status,
                       latitude = NULL,
                       longitude = NULL,
                       location_updated_at = NULL,
                       status_changed_at = NOW() - INTERVAL '3 hours',
                       updated_at = NOW()""",
                (partner_id, spec["work_status"], created_at),
            )

        start_time = time.fromisoformat(spec["start_time"])
        end_time = time.fromisoformat(spec["end_time"])
        cur.execute(
            """INSERT INTO partner_work_schedules
                   (user_id, enabled, working_days, start_time, end_time, updated_at)
               VALUES (%s, TRUE, %s::SMALLINT[], %s, %s, NOW())
               ON CONFLICT (user_id) DO UPDATE SET
                   enabled = TRUE,
                   working_days = EXCLUDED.working_days,
                   start_time = EXCLUDED.start_time,
                   end_time = EXCLUDED.end_time,
                   updated_at = NOW()""",
            (partner_id, spec["working_days"], start_time, end_time),
        )

    start_time = time.fromisoformat(spec["start_time"])
    end_time = time.fromisoformat(spec["end_time"])
    day_names = {0: "Sun", 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat"}
    working_hours = (
        f"{day_names.get(min(spec['working_days']), 'Mon')}-"
        f"{day_names.get(max(spec['working_days']), 'Sat')}, "
        f"{spec['start_time']} - {spec['end_time']}"
    )
    capabilities = Json(
        {
            "skills": spec["skills"],
            "languages": spec["languages"],
            "tools_included": spec["tools_included"],
        }
    )
    service_approval = spec["approval"]
    reviewed_at = approved_at if service_approval in ("approved", "rejected") else None
    reviewed_by = admin_id if service_approval in ("approved", "rejected") else None
    cur.execute(
        """INSERT INTO partner_services
               (partner_id, category_id, experience_years, description, service_radius_km,
                base_address, base_latitude, base_longitude, working_hours, max_concurrent_jobs,
                accepting_work, capabilities, is_active, service_name, service_mode,
                price_amount, price_unit, approval_status, submitted_at, reviewed_at,
                reviewed_by_admin_id, review_reason, working_days, start_time, end_time,
                created_at, updated_at)
           VALUES (%s, NULL, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, TRUE, %s, %s,
                   %s, %s, %s, %s, %s, %s, %s, %s::SMALLINT[], %s, %s, %s, %s)
           ON CONFLICT (partner_id) DO UPDATE SET
               experience_years = EXCLUDED.experience_years,
               description = EXCLUDED.description,
               service_radius_km = EXCLUDED.service_radius_km,
               base_address = EXCLUDED.base_address,
               base_latitude = EXCLUDED.base_latitude,
               base_longitude = EXCLUDED.base_longitude,
               working_hours = EXCLUDED.working_hours,
               max_concurrent_jobs = EXCLUDED.max_concurrent_jobs,
               accepting_work = EXCLUDED.accepting_work,
               capabilities = EXCLUDED.capabilities,
               is_active = TRUE,
               service_name = EXCLUDED.service_name,
               service_mode = EXCLUDED.service_mode,
               price_amount = EXCLUDED.price_amount,
               price_unit = EXCLUDED.price_unit,
               approval_status = EXCLUDED.approval_status,
               submitted_at = EXCLUDED.submitted_at,
               reviewed_at = EXCLUDED.reviewed_at,
               reviewed_by_admin_id = EXCLUDED.reviewed_by_admin_id,
               review_reason = EXCLUDED.review_reason,
               working_days = EXCLUDED.working_days,
               start_time = EXCLUDED.start_time,
               end_time = EXCLUDED.end_time,
               updated_at = EXCLUDED.updated_at
           RETURNING id""",
        (
            partner_id,
            spec.get("experience_years", 1),
            spec["description"],
            spec["service_radius_km"],
            f"{spec['address_line']}, {spec['city']}",
            spec["lat"],
            spec["lon"],
            working_hours,
            spec["max_concurrent_jobs"],
            spec["accepting_work"],
            capabilities,
            spec["service_name"],
            spec["service_mode"],
            money(spec["price_amount"]),
            spec["price_unit"],
            service_approval,
            submitted_at,
            reviewed_at,
            reviewed_by,
            spec["review_reason"],
            spec["working_days"],
            start_time,
            end_time,
            created_at + DAY,
            NOW,
        ),
    )
    service_id = cur.fetchone()[0]

    cur.execute(
        "SELECT COUNT(*) FROM partner_service_reviews WHERE partner_service_id = %s",
        (service_id,),
    )
    if cur.fetchone()[0] == 0 and service_approval in ("approved", "rejected"):
        cur.execute(
            """INSERT INTO partner_service_reviews
                   (partner_service_id, reviewer_admin_id, from_status, to_status, reason, created_at)
               VALUES (%s, %s, 'pending', %s, %s, %s)""",
            (
                service_id,
                admin_id,
                service_approval,
                "Service details verified." if service_approval == "approved" else spec["review_reason"],
                approved_at,
            ),
        )

    result = dict(spec)
    result.update(
        {
            "id": partner_id,
            "service_id": service_id,
            "service_key": service_key(spec["service_name"]),
            "created_at": created_at,
            "approved_at": approved_at,
        }
    )
    return result


def upsert_availability_refresh(cur, partner: dict):
    if partner["approval"] != "approved" or partner["availability"] != "online":
        return
    live_lat = partner.get("live_lat", partner["lat"])
    live_lon = partner.get("live_lon", partner["lon"])
    cur.execute(
        """UPDATE partner_availability
           SET status = 'online', work_status = %s, latitude = %s, longitude = %s,
               location_updated_at = NOW(), updated_at = NOW()
           WHERE user_id = %s""",
        (partner["work_status"], live_lat, live_lon, partner["id"]),
    )


def request_base(**overrides):
    row = {column: None for column in REQUEST_COLUMNS}
    row.update(
        {
            "category_id": None,
            "last_proposed_by": "customer",
            "negotiation_rounds": 0,
            "assignment_mode": "single",
            "broadcast_radius_km": 10.0,
            "code_attempts": 0,
            "status": "open",
        }
    )
    row.update(overrides)
    return row


def build_quote_row(
    customer: dict,
    partner: dict | None,
    *,
    title: str,
    details: str,
    budget,
    status: str,
    created_at: datetime,
    expires_at: datetime,
    **overrides,
) -> dict:
    assert partner is not None
    row = request_base(
        customer_id=customer["id"],
        partner_id=None if partner is None else partner["id"],
        engagement_mode="quote",
        location_model="work_site",
        title=title,
        details=details,
        work_address=f"{customer['address_line']}, {customer['area']}, {customer['city']}",
        work_locality=customer["area"],
        work_latitude=customer["lat"],
        work_longitude=customer["lon"],
        timing_mode="flexible",
        pricing_mode="negotiable",
        initial_price=money(budget),
        current_price=money(budget),
        service_key=partner["service_key"],
        service_name=partner["service_name"],
        status=status,
        expires_at=expires_at,
        created_at=created_at,
        updated_at=created_at,
    )
    row.update(overrides)
    return row


def build_route_row(
    customer: dict,
    partner: dict,
    *,
    description: str,
    notes: str,
    pickup_address: str,
    pickup_lat: float,
    pickup_lon: float,
    drop_address: str,
    drop_lat: float,
    drop_lon: float,
    price,
    status: str,
    created_at: datetime,
    expires_at: datetime,
    **overrides,
) -> dict:
    row = request_base(
        customer_id=customer["id"],
        partner_id=None if partner is None else partner["id"],
        engagement_mode="instant",
        location_model="route",
        product_description=description,
        product_notes=notes,
        pickup_address=pickup_address,
        pickup_latitude=pickup_lat,
        pickup_longitude=pickup_lon,
        drop_address=drop_address,
        drop_latitude=drop_lat,
        drop_longitude=drop_lon,
        timing_mode="now",
        pricing_mode="fixed",
        initial_price=money(price),
        current_price=money(price),
        service_key=partner["service_key"],
        service_name=partner["service_name"],
        status=status,
        expires_at=expires_at,
        created_at=created_at,
        updated_at=created_at,
    )
    row.update(overrides)
    return row


def upsert_request(cur, row: dict) -> int:
    row = dict(row)
    row.setdefault("updated_at", row.get("created_at") or NOW)
    key_column = "title" if row["location_model"] == "work_site" else "product_description"
    cur.execute(
        f"""SELECT id FROM delivery_requests
            WHERE customer_id = %s AND {key_column} = %s AND engagement_mode = %s
              AND service_key = %s AND partner_id IS NOT DISTINCT FROM %s
            ORDER BY id
            LIMIT 1""",
        (
            row["customer_id"],
            row[key_column],
            row["engagement_mode"],
            row["service_key"],
            row["partner_id"],
        ),
    )
    found = cur.fetchone()
    if found:
        request_id = found[0]
        assignments = ", ".join(f"{column} = %s" for column in REQUEST_COLUMNS)
        cur.execute(
            f"UPDATE delivery_requests SET {assignments} WHERE id = %s",
            [row.get(column) for column in REQUEST_COLUMNS] + [request_id],
        )
        return request_id
    placeholders = ", ".join(["%s"] * len(REQUEST_COLUMNS))
    cur.execute(
        f"""INSERT INTO delivery_requests ({", ".join(REQUEST_COLUMNS)})
            VALUES ({placeholders})
            RETURNING id""",
        [row.get(column) for column in REQUEST_COLUMNS],
    )
    return cur.fetchone()[0]


def upsert_offer(
    cur,
    *,
    request_id: int,
    partner: dict,
    source: str,
    status: str,
    distance_km,
    expires_at: datetime,
    created_at: datetime,
    responded_at=None,
    quote_amount=None,
    message=None,
    interested_at=None,
):
    cur.execute(
        "SELECT id FROM delivery_offers WHERE request_id = %s AND partner_id = %s",
        (request_id, partner["id"]),
    )
    found = cur.fetchone()
    values = (
        source,
        status,
        None if distance_km is None else Decimal(str(round(distance_km, 2))),
        money(quote_amount),
        message,
        interested_at,
        partner["service_id"],
        expires_at,
        responded_at,
        created_at,
    )
    if found:
        cur.execute(
            """UPDATE delivery_offers
               SET source = %s, status = %s, distance_km = %s, quote_amount = %s,
                   message = %s, interested_at = %s, partner_service_id = %s,
                   expires_at = %s, responded_at = %s, created_at = %s
               WHERE id = %s""",
            values + (found[0],),
        )
        return found[0]
    cur.execute(
        """INSERT INTO delivery_offers
               (source, status, distance_km, quote_amount, message, interested_at,
                partner_service_id, expires_at, responded_at, created_at,
                request_id, partner_id)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
           RETURNING id""",
        values + (request_id, partner["id"]),
    )
    return cur.fetchone()[0]


def upsert_agreement(
    cur,
    *,
    request_id: int,
    partner: dict,
    version: int,
    proposer_user_id: int,
    proposer_role: str,
    price,
    scope: str,
    status: str,
    created_at: datetime,
    start_at=None,
    expected_completion_date=None,
    materials=None,
    extra_terms=None,
    accepted_by_user_id=None,
    accepted_at=None,
):
    cur.execute(
        "SELECT id FROM service_agreements WHERE request_id = %s AND version = %s",
        (request_id, version),
    )
    found = cur.fetchone()
    values = (
        partner["id"],
        proposer_user_id,
        proposer_role,
        money(price),
        scope,
        start_at,
        expected_completion_date,
        materials,
        extra_terms,
        status,
        accepted_by_user_id,
        accepted_at,
        created_at,
    )
    if found:
        cur.execute(
            """UPDATE service_agreements
               SET partner_id = %s, proposer_user_id = %s, proposer_role = %s, price = %s,
                   scope = %s, start_at = %s, expected_completion_date = %s, materials = %s,
                   extra_terms = %s, status = %s, accepted_by_user_id = %s,
                   accepted_at = %s, created_at = %s
               WHERE id = %s""",
            values + (found[0],),
        )
        return found[0]
    cur.execute(
        """INSERT INTO service_agreements
               (partner_id, proposer_user_id, proposer_role, price, scope, start_at,
                expected_completion_date, materials, extra_terms, status,
                accepted_by_user_id, accepted_at, created_at, request_id, version)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
           RETURNING id""",
        values + (request_id, version),
    )
    return cur.fetchone()[0]


def ensure_events(cur, request_id: int, events: list[tuple]):
    cur.execute("SELECT COUNT(*) FROM delivery_events WHERE request_id = %s", (request_id,))
    if cur.fetchone()[0]:
        return
    for actor_id, event_type, details, created_at in events:
        cur.execute(
            """INSERT INTO delivery_events
                   (request_id, actor_user_id, event_type, details, created_at)
               VALUES (%s, %s, %s, %s, %s)""",
            (request_id, actor_id, event_type, Json(details or {}), created_at),
        )


def ensure_notification(
    cur,
    *,
    user_id: int,
    request_id: int | None,
    event_type: str,
    title: str,
    body: str,
    created_at: datetime,
    read_at=None,
):
    cur.execute(
        """SELECT 1 FROM notifications
           WHERE user_id = %s AND request_id IS NOT DISTINCT FROM %s
             AND event_type = %s AND title = %s
           LIMIT 1""",
        (user_id, request_id, event_type, title),
    )
    if cur.fetchone() is not None:
        return
    cur.execute(
        """INSERT INTO notifications
               (user_id, request_id, event_type, title, body, read_at, created_at)
           VALUES (%s, %s, %s, %s, %s, %s, %s)""",
        (user_id, request_id, event_type, title, body[:300], read_at, created_at),
    )


def ensure_messages(cur, request_id: int, partner_id: int, messages: list[tuple]):
    cur.execute("SELECT COUNT(*) FROM delivery_messages WHERE request_id = %s", (request_id,))
    if cur.fetchone()[0]:
        return
    for sender_id, body, created_at in messages:
        cur.execute(
            """INSERT INTO delivery_messages
                   (request_id, sender_user_id, partner_id, body, created_at)
               VALUES (%s, %s, %s, %s, %s)""",
            (request_id, sender_id, partner_id, body, created_at),
        )


def ensure_attachment(cur, request_id: int, file_name: str, mime_type: str, data: bytes, sort_order: int, created_at: datetime):
    cur.execute(
        """SELECT id, file_storage_key FROM delivery_request_attachments
           WHERE request_id = %s AND file_name = %s
           ORDER BY id LIMIT 1""",
        (request_id, file_name),
    )
    found = cur.fetchone()
    if found and _existing_file_ok(found[1]):
        return
    digest = hashlib.sha256(data).hexdigest()
    storage_key = save_private_file("request-attachments", data, attachment_extension(mime_type))
    if found:
        cur.execute(
            """UPDATE delivery_request_attachments
               SET file_storage_key = %s, file_sha256 = %s, mime_type = %s,
                   file_size_bytes = %s, sort_order = %s, created_at = %s
               WHERE id = %s""",
            (storage_key, digest, mime_type, len(data), sort_order, created_at, found[0]),
        )
        return
    cur.execute(
        """INSERT INTO delivery_request_attachments
               (request_id, file_storage_key, file_sha256, file_name,
                mime_type, file_size_bytes, sort_order, created_at)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""",
        (
            request_id,
            storage_key,
            digest,
            file_name,
            mime_type,
            len(data),
            sort_order,
            created_at,
        ),
    )


def ensure_price_history(cur, request: dict, steps: list[tuple[int, str, object, datetime]]):
    cur.execute("SELECT COUNT(*) FROM price_negotiations WHERE request_id = %s", (request["id"],))
    if cur.fetchone()[0]:
        return
    for proposer_id, role, amount, created_at in steps:
        cur.execute(
            """INSERT INTO price_negotiations
                   (request_id, proposer_user_id, proposer_role, amount, created_at)
               VALUES (%s, %s, %s, %s, %s)""",
            (request["id"], proposer_id, role, money(amount), created_at),
        )


def ensure_problem_report(
    cur,
    *,
    request_id: int,
    reporter_id: int,
    reason: str,
    created_at: datetime,
    status: str = "open",
    admin_id: int | None = None,
    admin_note: str | None = None,
    reviewed_at: datetime | None = None,
):
    cur.execute(
        """SELECT 1 FROM problem_reports
           WHERE request_id = %s AND reporter_user_id = %s AND reason = %s
           LIMIT 1""",
        (request_id, reporter_id, reason),
    )
    if cur.fetchone() is not None:
        return
    if status == "reviewed":
        cur.execute(
            """INSERT INTO problem_reports
                   (request_id, reporter_user_id, reporter_role, reason, status,
                    reviewed_by_admin_id, admin_note, reviewed_at, created_at)
               VALUES (%s, %s, 'customer', %s, 'reviewed', %s, %s, %s, %s)""",
            (request_id, reporter_id, reason, admin_id, admin_note, reviewed_at, created_at),
        )
    else:
        cur.execute(
            """INSERT INTO problem_reports
                   (request_id, reporter_user_id, reporter_role, reason, status, created_at)
               VALUES (%s, %s, 'customer', %s, 'open', %s)""",
            (request_id, reporter_id, reason, created_at),
        )


def history_job_price(partner: dict, index: int) -> int:
    base = int(partner["price_amount"])
    if partner["price_unit"] == "per_km":
        return 320 + index * 45
    if partner["price_unit"] == "per_day":
        return base + (index % 2) * 450
    return base + (index % 3) * 50


def seed_history(cur, customers, partners_by_key, admin_id):
    history_records = []
    approved = [
        p
        for p in partners_by_key.values()
        if p["approval"] == "approved" and p["ratings"]
    ]
    for p_index, partner in enumerate(approved):
        for i, rating in enumerate(partner["ratings"]):
            customer = customers[(p_index + i) % len(customers)]
            days_ago = 3 + i * 11 + (p_index % 4)
            completed_at = NOW - timedelta(days=days_ago, hours=2 + (p_index % 5))
            created_at = completed_at - DAY - timedelta(hours=3)
            reserved_at = created_at + timedelta(hours=2)
            confirmed_at = reserved_at + timedelta(hours=1)
            started_at = confirmed_at + timedelta(hours=2)
            title = HISTORY_TITLES[partner["service_name"]][i % len(HISTORY_TITLES[partner["service_name"]])]
            agreed = history_job_price(partner, i)
            budget = agreed + 120 + (i % 2) * 80
            distance_km = round(haversine_km(partner["lat"], partner["lon"], customer["lat"], customer["lon"]), 2)
            offer_time = created_at + timedelta(minutes=25)
            offer_expiry = offer_time + DAY

            if partner["service_mode"] == "on_site":
                details = (
                    f"{title}. Customer requested a professional for this work. The job was completed, "
                    "checked with the customer and closed after final payment."
                )
                row = build_quote_row(
                    customer,
                    partner,
                    title=title,
                    details=details,
                    budget=budget,
                    status="completed",
                    created_at=created_at,
                    expires_at=created_at + 7 * DAY,
                    timing_mode="scheduled",
                    scheduled_at=confirmed_at,
                    pricing_mode="negotiable",
                    initial_price=money(budget),
                    current_price=money(agreed),
                    agreed_price=money(agreed),
                    last_proposed_by="partner",
                    negotiation_rounds=1,
                    reserved_at=reserved_at,
                    reservation_expires_at=reserved_at + timedelta(hours=72),
                    confirmed_at=confirmed_at,
                    started_at=started_at,
                    completed_at=completed_at,
                    updated_at=completed_at,
                )
                request_id = upsert_request(cur, row)
                upsert_offer(
                    cur,
                    request_id=request_id,
                    partner=partner,
                    source="selected",
                    status="accepted",
                    distance_km=distance_km,
                    expires_at=offer_expiry,
                    created_at=offer_time,
                    responded_at=reserved_at,
                    quote_amount=agreed,
                    message="I can complete this job as quoted.",
                    interested_at=reserved_at,
                )
                upsert_agreement(
                    cur,
                    request_id=request_id,
                    partner=partner,
                    version=1,
                    proposer_user_id=partner["id"],
                    proposer_role="partner",
                    price=agreed,
                    scope=details,
                    status="accepted",
                    created_at=reserved_at,
                    start_at=confirmed_at,
                    expected_completion_date=completed_at.date(),
                    materials="customer",
                    extra_terms="Materials and spare parts billed as agreed before starting.",
                    accepted_by_user_id=customer["id"],
                    accepted_at=confirmed_at,
                )
                ensure_events(
                    cur,
                    request_id,
                    [
                        (customer["id"], "request_created", {}, created_at),
                        (
                            customer["id"],
                            "offers_sent",
                            {
                                "offers_sent": 1,
                                "assignment_mode": "single",
                                "service_name": partner["service_name"],
                                "partner_id": partner["id"],
                            },
                            offer_time,
                        ),
                        (partner["id"], "offer_accepted", {"amount": f"{agreed:.2f}"}, reserved_at),
                        (customer["id"], "agreement_confirmed", {"amount": f"{agreed:.2f}"}, confirmed_at),
                        (partner["id"], "work_started", {}, started_at),
                        (customer["id"], "completed", {}, completed_at),
                    ],
                )
            else:
                drop = DROP_OFFS[(p_index + i) % len(DROP_OFFS)]
                pickup_address = f"{customer['address_line']}, {customer['area']}, Jaipur"
                row = build_route_row(
                    customer,
                    partner,
                    description=title,
                    notes="Demo pickup and drop request with careful handling requested.",
                    pickup_address=pickup_address,
                    pickup_lat=customer["lat"],
                    pickup_lon=customer["lon"],
                    drop_address=drop["address"],
                    drop_lat=drop["lat"],
                    drop_lon=drop["lon"],
                    price=agreed,
                    status="completed",
                    created_at=created_at,
                    expires_at=created_at + timedelta(minutes=45),
                    timing_mode="now",
                    pricing_mode="fixed",
                    initial_price=money(agreed),
                    current_price=money(agreed),
                    agreed_price=money(agreed),
                    reserved_at=reserved_at,
                    confirmed_at=confirmed_at,
                    picked_up_at=confirmed_at + timedelta(minutes=15),
                    completed_at=completed_at,
                    pickup_code=f"{(110000 + p_index * 100 + i * 7) % 900000 + 100000:06d}",
                    delivery_code=f"{(510000 + p_index * 100 + i * 11) % 900000 + 100000:06d}",
                    updated_at=completed_at,
                )
                request_id = upsert_request(cur, row)
                upsert_offer(
                    cur,
                    request_id=request_id,
                    partner=partner,
                    source="selected",
                    status="accepted",
                    distance_km=distance_km,
                    expires_at=offer_expiry,
                    created_at=offer_time,
                    responded_at=reserved_at,
                    quote_amount=None,
                    message=None,
                    interested_at=reserved_at,
                )
                ensure_price_history(
                    cur,
                    {"id": request_id},
                    [
                        (customer["id"], "customer", agreed, created_at),
                        (partner["id"], "partner", agreed, reserved_at),
                    ],
                )
                ensure_events(
                    cur,
                    request_id,
                    [
                        (customer["id"], "request_created", {}, created_at),
                        (
                            customer["id"],
                            "offers_sent",
                            {
                                "offers_sent": 1,
                                "assignment_mode": "single",
                                "service_name": partner["service_name"],
                                "partner_id": partner["id"],
                            },
                            offer_time,
                        ),
                        (partner["id"], "offer_accepted", {"amount": f"{agreed:.2f}"}, reserved_at),
                        (customer["id"], "completed", {}, completed_at),
                    ],
                )

            comment = REVIEW_COMMENTS.get(rating, REVIEW_COMMENTS[4])[
                (p_index + i) % len(REVIEW_COMMENTS.get(rating, REVIEW_COMMENTS[4]))
            ]
            review_time = completed_at + timedelta(hours=3)
            cur.execute(
                """INSERT INTO service_reviews
                       (request_id, partner_id, customer_id, rating, comment, created_at)
                   VALUES (%s, %s, %s, %s, %s, %s)
                   ON CONFLICT (request_id) DO UPDATE SET
                       partner_id = EXCLUDED.partner_id,
                       customer_id = EXCLUDED.customer_id,
                       rating = EXCLUDED.rating,
                       comment = EXCLUDED.comment,
                       created_at = EXCLUDED.created_at""",
                (request_id, partner["id"], customer["id"], rating, comment, review_time),
            )
            history_records.append((request_id, customer["id"]))
    return history_records


def seed_special_requests(cur, customers, partners_by_key):
    c = {item["key"]: item for item in customers}
    p = partners_by_key
    asha, rohan, neha, arjun = c["asha"], c["rohan"], c["neha"], c["arjun"]
    plumber = p["plumber_rohan"]
    truck = p["truck_imtiaz"]
    bike = p["bike_arjun"]

    # 1. Open Plumber request with no offer yet -> primary partner-selection screen.
    created = NOW - 2 * HOUR
    details = (
        "Kitchen sink tap keeps dripping even after closing it fully. Please check the mixer "
        "and replace the washer or tap if needed."
    )
    row = build_quote_row(
        asha,
        plumber,
        title="Kitchen tap is leaking continuously",
        details=details,
        budget=600,
        status="open",
        created_at=created,
        expires_at=NOW + 7 * DAY,
        timing_mode="scheduled",
        scheduled_at=NOW + 2 * DAY,
    )
    row["partner_id"] = None
    rid = upsert_request(cur, row)
    ensure_events(cur, rid, [(asha["id"], "request_created", {}, created)])
    ensure_attachment(
        cur,
        rid,
        "kitchen-tap-leak.jpg",
        "image/jpeg",
        photo_attachment_bytes("Kitchen tap leak", "Demo photo attached by customer"),
        0,
        created + timedelta(minutes=2),
    )
    ensure_attachment(
        cur,
        rid,
        "plumber-visit-checklist.pdf",
        "application/pdf",
        pdf_bytes("Plumber visit checklist"),
        1,
        created + timedelta(minutes=3),
    )

    # 2. Open Plumber request with a pending selected-partner offer.
    created = NOW - timedelta(minutes=45)
    row = build_quote_row(
        rohan,
        plumber,
        title="Bathroom sink pipe replacement",
        details="The pipe under the bathroom washbasin is cracked and leaking on the floor. Please replace the pipe and seal the joint.",
        budget=800,
        status="open",
        created_at=created,
        expires_at=NOW + 7 * DAY,
        timing_mode="flexible",
    )
    row["partner_id"] = None
    rid = upsert_request(cur, row)
    offer_time = created + timedelta(minutes=10)
    distance = round(haversine_km(rohan["lat"], rohan["lon"], plumber["lat"], plumber["lon"]), 2)
    upsert_offer(
        cur,
        request_id=rid,
        partner=plumber,
        source="selected",
        status="pending",
        distance_km=distance,
        expires_at=NOW + DAY,
        created_at=offer_time,
        quote_amount=None,
        message=None,
        interested_at=None,
    )
    ensure_events(
        cur,
        rid,
        [
            (rohan["id"], "request_created", {}, created),
            (
                rohan["id"],
                "offers_sent",
                {
                    "offers_sent": 1,
                    "assignment_mode": "single",
                    "service_name": "Plumber",
                    "partner_id": plumber["id"],
                },
                offer_time,
            ),
        ],
    )
    ensure_notification(
        cur,
        user_id=plumber["id"],
        request_id=rid,
        event_type="offer_received",
        title="New request received",
        body=f"A customer sent you request #{rid} for Plumber. Open it to accept or decline.",
        created_at=offer_time,
    )

    # 3. Open Plumber request where the previously selected partner declined -> re-select another.
    created = NOW - DAY
    row = build_quote_row(
        neha,
        plumber,
        title="Blocked kitchen drain cleaning",
        details="Kitchen drain is slow and water collects in the sink. Please clear the blockage and check the trap.",
        budget=500,
        status="open",
        created_at=created,
        expires_at=NOW + 7 * DAY,
        timing_mode="flexible",
    )
    row["partner_id"] = None
    rid = upsert_request(cur, row)
    declined_partner = p["plumber_suresh"]
    offer_time = created + timedelta(minutes=12)
    decline_time = NOW - 20 * HOUR
    distance = round(haversine_km(neha["lat"], neha["lon"], declined_partner["lat"], declined_partner["lon"]), 2)
    upsert_offer(
        cur,
        request_id=rid,
        partner=declined_partner,
        source="selected",
        status="declined",
        distance_km=distance,
        expires_at=offer_time + DAY,
        created_at=offer_time,
        responded_at=decline_time,
        quote_amount=None,
        message=None,
        interested_at=None,
    )
    ensure_events(
        cur,
        rid,
        [
            (neha["id"], "request_created", {}, created),
            (
                neha["id"],
                "offers_sent",
                {
                    "offers_sent": 1,
                    "assignment_mode": "single",
                    "service_name": "Plumber",
                    "partner_id": declined_partner["id"],
                },
                offer_time,
            ),
            (declined_partner["id"], "offer_declined", {}, decline_time),
        ],
    )
    ensure_notification(
        cur,
        user_id=neha["id"],
        request_id=rid,
        event_type="offer_declined",
        title="Partner declined your request",
        body=f"Your request #{rid} is open again. Choose another partner.",
        created_at=decline_time,
    )

    # 4. Open Electrician request (one available, one busy partner).
    created = NOW - 5 * HOUR
    row = build_quote_row(
        arjun,
        p["electrician_vikram"],
        title="Switchboard sparks when plugging in",
        details="The bedroom switchboard sparks when a charger is plugged in. Please inspect the socket and wiring urgently.",
        budget=700,
        status="open",
        created_at=created,
        expires_at=NOW + 7 * DAY,
    )
    row["partner_id"] = None
    rid = upsert_request(cur, row)
    ensure_events(cur, rid, [(arjun["id"], "request_created", {}, created)])
    ensure_attachment(
        cur,
        rid,
        "flickering-switchboard.jpg",
        "image/jpeg",
        photo_attachment_bytes("Switchboard issue", "Demo photo attached by customer"),
        0,
        created + timedelta(minutes=2),
    )

    # 5. Open Deep Home Cleaning request (available partner + offline partner).
    created = NOW - 4 * HOUR
    row = build_quote_row(
        asha,
        p["cleaning_priya"],
        title="Deep cleaning for 2 BHK flat",
        details="Need complete deep cleaning of a 2 BHK flat including kitchen, two bathrooms, balcony and sofa vacuuming.",
        budget=1800,
        status="open",
        created_at=created,
        expires_at=NOW + 7 * DAY,
        timing_mode="scheduled",
        scheduled_at=NOW + 3 * DAY,
    )
    row["partner_id"] = None
    rid = upsert_request(cur, row)
    ensure_events(cur, rid, [(asha["id"], "request_created", {}, created)])

    # 6. Open Bike Courier route request (3 online + 1 offline, one auto-busy on active job).
    created = NOW - timedelta(minutes=15)
    row = build_route_row(
        rohan,
        bike,
        description="Courier a document envelope to Vaishali Nagar",
        notes="Envelope contains property papers. Please keep it flat and dry.",
        pickup_address="Near Civil Lines Bus Stand, Civil Lines, Jaipur",
        pickup_lat=26.9200,
        pickup_lon=75.7900,
        drop_address="12, Shivneri Apartments, Vaishali Nagar, Jaipur",
        drop_lat=26.9189,
        drop_lon=75.7397,
        price=149,
        status="open",
        created_at=created,
        expires_at=NOW + 6 * HOUR,
        timing_mode="now",
    )
    row["partner_id"] = None
    rid = upsert_request(cur, row)
    ensure_events(cur, rid, [(rohan["id"], "request_created", {}, created)])
    ensure_attachment(
        cur,
        rid,
        "envelope-pickup.jpg",
        "image/jpeg",
        photo_attachment_bytes("Pickup parcel", "Document envelope photo (demo attachment)"),
        0,
        created + timedelta(minutes=1),
    )

    # 7. Open Mini Truck Delivery route request (2 partners).
    created = NOW - timedelta(minutes=30)
    row = build_route_row(
        neha,
        truck,
        description="Move sofa and study table to Malviya Nagar",
        notes="Two-seater sofa and a small study table. Ground floor pickup, lift available at drop.",
        pickup_address=f"{neha['address_line']}, {neha['area']}, Jaipur",
        pickup_lat=neha["lat"],
        pickup_lon=neha["lon"],
        drop_address="Flat 14, Ashiana Umang, Jagatpura, Jaipur",
        drop_lat=26.8530,
        drop_lon=75.8120,
        price=899,
        status="open",
        created_at=created,
        expires_at=NOW + 8 * HOUR,
        timing_mode="within",
        within_minutes=180,
    )
    row["partner_id"] = None
    rid = upsert_request(cur, row)
    ensure_events(cur, rid, [(neha["id"], "request_created", {}, created)])

    # 8. Reserved quote request with a proposed agreement waiting for customer.
    electrician = p["electrician_vikram"]
    created = NOW - DAY
    reserved_at = NOW - 3 * HOUR
    row = build_quote_row(
        asha,
        electrician,
        title="New wiring for 2BHK renovation",
        details="Complete rewiring of a 2 BHK flat with new switchboards, fan points and kitchen sockets. Customer will buy switches and wire.",
        budget=1500,
        status="reserved",
        created_at=created,
        expires_at=NOW + 7 * DAY,
        timing_mode="scheduled",
        scheduled_at=NOW + DAY,
        pricing_mode="negotiable",
        initial_price=money(1500),
        current_price=money(1250),
        last_proposed_by="partner",
        negotiation_rounds=1,
        reserved_at=reserved_at,
        reservation_expires_at=reserved_at + timedelta(hours=72),
        updated_at=reserved_at,
    )
    rid = upsert_request(cur, row)
    distance = round(haversine_km(asha["lat"], asha["lon"], electrician["lat"], electrician["lon"]), 2)
    offer_time = created + timedelta(minutes=15)
    upsert_offer(
        cur,
        request_id=rid,
        partner=electrician,
        source="selected",
        status="accepted",
        distance_km=distance,
        expires_at=offer_time + DAY,
        created_at=offer_time,
        responded_at=reserved_at,
        quote_amount=1250,
        message="Includes wiring and switchboard installation; material extra.",
        interested_at=reserved_at,
    )
    upsert_agreement(
        cur,
        request_id=rid,
        partner=electrician,
        version=1,
        proposer_user_id=electrician["id"],
        proposer_role="partner",
        price=1250,
        scope="Rewiring of 2 BHK flat including switchboards and kitchen sockets.",
        status="proposed",
        created_at=reserved_at + timedelta(minutes=5),
        start_at=NOW + DAY,
        expected_completion_date=(NOW + 3 * DAY).date(),
        materials="customer",
        extra_terms="Work starts at 10 AM. Final payment after testing all points.",
    )
    ensure_events(
        cur,
        rid,
        [
            (asha["id"], "request_created", {}, created),
            (
                asha["id"],
                "offers_sent",
                {
                    "offers_sent": 1,
                    "assignment_mode": "single",
                    "service_name": "Electrician",
                    "partner_id": electrician["id"],
                },
                offer_time,
            ),
            (electrician["id"], "offer_accepted", {"amount": "1250.00"}, reserved_at),
        ],
    )
    ensure_notification(
        cur,
        user_id=asha["id"],
        request_id=rid,
        event_type="offer_accepted",
        title="The partner accepted",
        body=f"The partner accepted request #{rid}. Agree on the terms to book the work.",
        created_at=reserved_at,
    )
    ensure_messages(
        cur,
        rid,
        electrician["id"],
        [
            (asha["id"], "Can you start tomorrow morning around 10?", reserved_at + 20 * timedelta(minutes=1)),
            (electrician["id"], "Yes, 10 AM works. I will bring testing tools.", reserved_at + 35 * timedelta(minutes=1)),
        ],
    )

    # 9. In-progress on-site quote job with accepted agreement.
    cleaning = p["cleaning_priya"]
    created = NOW - 2 * DAY
    reserved_at = NOW - DAY - 2 * HOUR
    confirmed_at = NOW - DAY
    started_at = NOW - 6 * HOUR
    row = build_quote_row(
        rohan,
        cleaning,
        title="Post-renovation deep cleaning",
        details="Deep cleaning after painting work: remove dust from walls, clean kitchen and two bathrooms, mop floors and wipe windows.",
        budget=1800,
        status="in_progress",
        created_at=created,
        expires_at=NOW + 7 * DAY,
        timing_mode="scheduled",
        scheduled_at=confirmed_at,
        pricing_mode="negotiable",
        initial_price=money(1800),
        current_price=money(1450),
        agreed_price=money(1450),
        last_proposed_by="partner",
        negotiation_rounds=1,
        reserved_at=reserved_at,
        reservation_expires_at=reserved_at + timedelta(hours=72),
        confirmed_at=confirmed_at,
        started_at=started_at,
        updated_at=started_at,
    )
    rid = upsert_request(cur, row)
    distance = round(haversine_km(rohan["lat"], rohan["lon"], cleaning["lat"], cleaning["lon"]), 2)
    offer_time = created + timedelta(minutes=20)
    upsert_offer(
        cur,
        request_id=rid,
        partner=cleaning,
        source="selected",
        status="accepted",
        distance_km=distance,
        expires_at=offer_time + DAY,
        created_at=offer_time,
        responded_at=reserved_at,
        quote_amount=1450,
        message="Team of two with cleaning machine and supplies included.",
        interested_at=reserved_at,
    )
    upsert_agreement(
        cur,
        request_id=rid,
        partner=cleaning,
        version=1,
        proposer_user_id=cleaning["id"],
        proposer_role="partner",
        price=1450,
        scope="Post-renovation deep cleaning of 2 BHK flat, kitchen and bathrooms.",
        status="accepted",
        created_at=reserved_at + timedelta(minutes=5),
        start_at=confirmed_at,
        expected_completion_date=(NOW + DAY).date(),
        materials="partner",
        extra_terms="Cleaning supplies and machine included. Customer to provide water and power.",
        accepted_by_user_id=rohan["id"],
        accepted_at=confirmed_at,
    )
    ensure_events(
        cur,
        rid,
        [
            (rohan["id"], "request_created", {}, created),
            (
                rohan["id"],
                "offers_sent",
                {
                    "offers_sent": 1,
                    "assignment_mode": "single",
                    "service_name": "Deep Home Cleaning",
                    "partner_id": cleaning["id"],
                },
                offer_time,
            ),
            (cleaning["id"], "offer_accepted", {"amount": "1450.00"+(chr(32) if False else "")}, reserved_at),
            (rohan["id"], "agreement_confirmed", {"amount": "1450.00"}, confirmed_at),
            (cleaning["id"], "work_started", {}, started_at),
        ],
    )
    ensure_notification(
        cur,
        user_id=cleaning["id"],
        request_id=rid,
        event_type="partner_selected",
        title="You were selected",
        body=f"The customer confirmed you for request #{rid}. Agree on the price to book it.",
        created_at=reserved_at,
    )
    ensure_messages(
        cur,
        rid,
        cleaning["id"],
        [
            (rohan["id"], "Please start with the kitchen and bathrooms first.", started_at + timedelta(minutes=15)),
            (cleaning["id"], "Sure, we have started with the kitchen.", started_at + timedelta(minutes=40)),
        ],
    )

    # 10. Completion submitted by partner, waiting customer review.
    plumber_suresh = p["plumber_suresh"]
    created = NOW - 3 * DAY
    reserved_at = NOW - 2 * DAY - HOUR
    confirmed_at = NOW - 2 * DAY
    started_at = NOW - DAY
    submitted_at = NOW - 2 * HOUR
    row = build_quote_row(
        neha,
        plumber_suresh,
        title="Leaking bathroom tap replacement",
        details="The bathroom tap is leaking from the base. Please replace the tap and check the inlet connection.",
        budget=600,
        status="completion_submitted",
        created_at=created,
        expires_at=NOW + 7 * DAY,
        timing_mode="scheduled",
        scheduled_at=confirmed_at,
        pricing_mode="negotiable",
        initial_price=money(600),
        current_price=money(520),
        agreed_price=money(520),
        last_proposed_by="partner",
        negotiation_rounds=1,
        reserved_at=reserved_at,
        reservation_expires_at=reserved_at + timedelta(hours=72),
        confirmed_at=confirmed_at,
        started_at=started_at,
        completion_submitted_at=submitted_at,
        completion_note="Old tap replaced with new brass tap and leak tested for 10 minutes.",
        updated_at=submitted_at,
    )
    rid = upsert_request(cur, row)
    distance = round(haversine_km(neha["lat"], neha["lon"], plumber_suresh["lat"], plumber_suresh["lon"]), 2)
    offer_time = created + timedelta(minutes=18)
    upsert_offer(
        cur,
        request_id=rid,
        partner=plumber_suresh,
        source="selected",
        status="accepted",
        distance_km=distance,
        expires_at=offer_time + DAY,
        created_at=offer_time,
        responded_at=reserved_at,
        quote_amount=520,
        message="Visit charge plus tap replacement labour.",
        interested_at=reserved_at,
    )
    upsert_agreement(
        cur,
        request_id=rid,
        partner=plumber_suresh,
        version=1,
        proposer_user_id=plumber_suresh["id"],
        proposer_role="partner",
        price=520,
        scope="Replace leaking bathroom tap and test inlet connection.",
        status="accepted",
        created_at=reserved_at + timedelta(minutes=5),
        start_at=confirmed_at,
        expected_completion_date=NOW.date(),
        materials="customer",
        extra_terms="New brass tap purchased by customer.",
        accepted_by_user_id=neha["id"],
        accepted_at=confirmed_at,
    )
    ensure_events(
        cur,
        rid,
        [
            (neha["id"], "request_created", {}, created),
            (
                neha["id"],
                "offers_sent",
                {
                    "offers_sent": 1,
                    "assignment_mode": "single",
                    "service_name": "Plumber",
                    "partner_id": plumber_suresh["id"],
                },
                offer_time,
            ),
            (plumber_suresh["id"], "offer_accepted", {"amount": "520.00"}, reserved_at),
            (neha["id"], "agreement_confirmed", {"amount": "520.00"}, confirmed_at),
            (plumber_suresh["id"], "work_started", {}, started_at),
            (plumber_suresh["id"], "completion_submitted", {"note": "Tap replaced and leak tested."}, submitted_at),
        ],
    )
    ensure_notification(
        cur,
        user_id=neha["id"],
        request_id=rid,
        event_type="completion_submitted",
        title="Work completion submitted",
        body=f"Partner marked request #{rid} complete. Please review and confirm.",
        created_at=submitted_at,
    )
    ensure_messages(
        cur,
        rid,
        plumber_suresh["id"],
        [
            (neha["id"], "Please share a photo of the new tap after fitting.", started_at + timedelta(minutes=25)),
            (plumber_suresh["id"], "Done, leak is fully stopped now. Completion note added.", submitted_at),
        ],
    )

    # 11. Active instant Bike Courier job -> makes bike_farhan automatically busy.
    bike_farhan = p["bike_farhan"]
    created = NOW - 2 * HOUR
    reserved_at = NOW - timedelta(minutes=110)
    confirmed_at = NOW - timedelta(minutes=105)
    row = build_route_row(
        asha,
        bike_farhan,
        description="Send birthday gift box to C-Scheme",
        notes="Fragile cake box, please keep it upright and avoid sudden brakes.",
        pickup_address=f"{asha['address_line']}, {asha['area']}, Jaipur",
        pickup_lat=asha["lat"],
        pickup_lon=asha["lon"],
        drop_address="Shop 4, MI Road, C-Scheme, Jaipur",
        drop_lat=26.9100,
        drop_lon=75.8000,
        price=139,
        status="confirmed",
        created_at=created,
        expires_at=NOW + 2 * HOUR,
        timing_mode="now",
        pricing_mode="fixed",
        initial_price=money(139),
        current_price=money(139),
        agreed_price=money(139),
        reserved_at=reserved_at,
        confirmed_at=confirmed_at,
        pickup_code="482913",
        delivery_code="731205",
        updated_at=confirmed_at,
    )
    rid = upsert_request(cur, row)
    offer_time = created + timedelta(minutes=10)
    distance = round(haversine_km(asha["lat"], asha["lon"], bike_farhan["lat"], bike_farhan["lon"]), 2)
    upsert_offer(
        cur,
        request_id=rid,
        partner=bike_farhan,
        source="selected",
        status="accepted",
        distance_km=distance,
        expires_at=offer_time + DAY,
        created_at=offer_time,
        responded_at=reserved_at,
        quote_amount=None,
        message="On my way to pickup.",
        interested_at=reserved_at,
    )
    ensure_price_history(
        cur,
        {"id": rid},
        [(asha["id"], "customer", 139, created)],
    )
    ensure_events(
        cur,
        rid,
        [
            (asha["id"], "request_created", {}, created),
            (
                asha["id"],
                "offers_sent",
                {
                    "offers_sent": 1,
                    "assignment_mode": "single",
                    "service_name": "Bike Courier",
                    "partner_id": bike_farhan["id"],
                },
                offer_time,
            ),
            (bike_farhan["id"], "offer_accepted", {"amount": "139.00"}, reserved_at),
        ],
    )
    ensure_notification(
        cur,
        user_id=asha["id"],
        request_id=rid,
        event_type="offer_accepted",
        title="A partner accepted",
        body=f"A partner accepted request #{rid}. Review the price and confirm.",
        created_at=reserved_at,
    )
    ensure_messages(
        cur,
        rid,
        bike_farhan["id"],
        [
            (asha["id"], "Please ring the bell at Flat 402.", confirmed_at),
            (bike_farhan["id"], "Sure, reaching the gate in 10 minutes.", confirmed_at + timedelta(minutes=8)),
        ],
    )

    # 12. Cancelled request sample.
    created = NOW - 5 * DAY
    cancelled_at = NOW - 4 * DAY
    row = build_quote_row(
        arjun,
        plumber,
        title="Tap washer change",
        details="Minor tap washer replacement needed in the kitchen. Water drips slowly at night.",
        budget=300,
        status="cancelled",
        created_at=created,
        expires_at=NOW + 2 * DAY,
        cancelled_at=cancelled_at,
        cancel_reason="Plan changed. Will post a new request later.",
        updated_at=cancelled_at,
    )
    row["partner_id"] = None
    rid = upsert_request(cur, row)
    ensure_events(
        cur,
        rid,
        [
            (arjun["id"], "request_created", {}, created),
            (arjun["id"], "request_cancelled", {"reason": "Plan changed.", "role": "customer"}, cancelled_at),
        ],
    )


def upsert_problem_reports(cur, history_records, admin_id):
    if not history_records:
        return
    request_id, customer_id = history_records[0]
    ensure_problem_report(
        cur,
        request_id=request_id,
        reporter_id=customer_id,
        reason="One of the taps started dripping again after two days. Please arrange a quick follow-up.",
        created_at=NOW - DAY,
        status="open",
    )
    if len(history_records) > 1:
        request_id, customer_id = history_records[1]
        ensure_problem_report(
            cur,
            request_id=request_id,
            reporter_id=customer_id,
            reason="Partner reached late by more than an hour without informing in advance.",
            created_at=NOW - 5 * DAY,
            status="reviewed",
            admin_id=admin_id,
            admin_note="Partner was contacted and warned. Customer confirmed the work was completed properly.",
            reviewed_at=NOW - 4 * DAY,
        )


def main() -> int:
    app_env = os.getenv("APP_ENV", "development").strip().lower()
    if app_env not in ("development", "test"):
        print(f"Refusing to seed demo data for APP_ENV={app_env!r}.", file=sys.stderr)
        return 1
    required_env = ("DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_PASSWORD")
    missing = [name for name in required_env if not os.getenv(name)]
    if missing:
        print("Missing required DB environment variables.", file=sys.stderr)
        return 1

    conn = psycopg2.connect(
        host=os.getenv("DB_HOST"),
        port=os.getenv("DB_PORT"),
        dbname=os.getenv("DB_NAME"),
        user=os.getenv("DB_USER"),
        password=os.getenv("DB_PASSWORD"),
    )
    try:
        with conn:
            with conn.cursor() as cur:
                cur.execute("SELECT version FROM schema_migrations")
                versions = {row[0] for row in cur.fetchall()}
                needed = {"014_request_attachments", "015_partner_work_status"}
                if not needed.issubset(versions):
                    missing_migrations = ", ".join(sorted(needed - versions))
                    print(f"Pending migrations not applied: {missing_migrations}", file=sys.stderr)
                    return 1

                admin_id = active_admin_id(cur)
                customers = []
                for customer in CUSTOMERS:
                    created_at = NOW - timedelta(days=180)
                    data = dict(customer)
                    data["id"] = upsert_user(
                        cur,
                        name=customer["name"],
                        email=customer["email"],
                        mobile=customer["mobile"],
                        role="customer",
                        active_role="customer",
                        created_at=created_at,
                    )
                    customers.append(data)

                partners_by_key = {}
                for index, spec in enumerate(PARTNERS):
                    partners_by_key[spec["key"]] = upsert_partner(cur, admin_id, spec, index)

                # Re-apply online locations as fresh after all partners are written.
                for partner in partners_by_key.values():
                    upsert_availability_refresh(cur, partner)

                history_records = seed_history(cur, customers, partners_by_key, admin_id)
                upsert_problem_reports(cur, history_records, admin_id)
                seed_special_requests(cur, customers, partners_by_key)

                customer_ids = [customer["id"] for customer in customers]
                partner_ids = [partner["id"] for partner in partners_by_key.values()]
                cur.execute(
                    """SELECT COUNT(*) FROM delivery_requests
                       WHERE customer_id = ANY(%s)""",
                    (customer_ids,),
                )
                demo_requests = cur.fetchone()[0]
                cur.execute("SELECT COUNT(*) FROM service_reviews WHERE partner_id = ANY(%s)", (partner_ids,))
                demo_reviews = cur.fetchone()[0]
                cur.execute("SELECT COUNT(*) FROM delivery_offers o JOIN delivery_requests r ON r.id = o.request_id WHERE r.customer_id = ANY(%s)", (customer_ids,))
                demo_offers = cur.fetchone()[0]
                cur.execute("SELECT COUNT(*) FROM partner_services WHERE partner_id = ANY(%s)", (partner_ids,))
                demo_services = cur.fetchone()[0]

                print("Demo data seeded successfully.")
                print(f"Customers: {len(customers)}")
                print(f"Partners: {len(partners_by_key)} (20 approved + 1 pending + 1 rejected)")
                print(f"Services: {demo_services}")
                print(f"Requests: {demo_requests}")
                print(f"Offers: {demo_offers}")
                print(f"Reviews: {demo_reviews}")
                print("Demo customer logins (OTP in backend console):")
                for customer in customers:
                    print(f"  {customer['email']} / {customer['mobile']}")
    finally:
        conn.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
