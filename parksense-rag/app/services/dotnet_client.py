"""Calls the .NET core API with the CALLER'S OWN token, so tenant isolation is enforced by the core service too."""
import asyncio
import json
import re

import httpx

from app.config import get_settings
from app.errors import ServiceError

_BILL_ID = re.compile(r"^BILL-\d{1,18}$")
_CLIENT: httpx.AsyncClient | None = None


def _http() -> httpx.AsyncClient:
    global _CLIENT
    if _CLIENT is None or _CLIENT.is_closed:
        _CLIENT = httpx.AsyncClient(timeout=20)
    return _CLIENT


async def _get(token: str, path: str) -> dict:
    try:
        r = await _http().get(get_settings().dotnet_base_url.rstrip("/") + path, headers={"Authorization": f"Bearer {token}"})
    except httpx.HTTPError:
        raise ServiceError(502, "Core parking service is unreachable.")
    if r.status_code == 404:
        raise ServiceError(404, "Not found.")
    if r.status_code in (401, 403):
        raise ServiceError(r.status_code, "Core service rejected the request.")
    if r.status_code != 200:
        raise ServiceError(502, "Core parking service returned an error.")
    return r.json()


async def _post(token: str, path: str, body: dict) -> dict | list:
    try:
        r = await _http().post(get_settings().dotnet_base_url.rstrip("/") + path, headers={"Authorization": f"Bearer {token}"}, json=body)
    except httpx.HTTPError:
        raise ServiceError(502, "Core parking service is unreachable.")
    if r.status_code != 200:
        raise ServiceError(502, "Core parking service returned an error.")
    return r.json()


async def get_agency(token: str) -> dict:
    return await _get(token, "/api/agency/me")


async def get_live_agency_context(token: str) -> dict:
    """Fetches live agency config, occupancy, revenue, parked vehicles, and reserved bookings from .NET."""
    agency, overview, active, bookings = await asyncio.gather(
        _get(token, "/api/agency/me"),
        _get(token, "/api/agency/overview"),
        _get(token, "/api/agency/vehicles/active"),
        _get(token, "/api/agency/bookings"),
    )
    occ = overview.get("occupancy", {})
    live_slots = {}
    for k in ("car", "bike", "heavy"):
        item = occ.get(k, {})
        total = int(item.get("total", 0))
        occupied = int(item.get("occupied", 0))
        live_slots[k] = {"total": total, "occupied": occupied, "free": max(0, total - occupied)}
    return {
        "agency": {
            "id": agency.get("id"),
            "name": agency.get("name"),
            "ownerName": agency.get("ownerName"),
            "phone": agency.get("phone"),
            "city": agency.get("city"),
            "address": agency.get("address"),
            "rates": agency.get("rates"),
            "overtimeLimitHrs": agency.get("overtimeLimitHrs"),
            "overtimeCharge": agency.get("overtimeCharge"),
        },
        "live_slots": live_slots,
        "active_vehicles_count": overview.get("activeVehicles", 0),
        "revenue_today": overview.get("revenueToday", 0),
        "revenue_total": overview.get("revenueTotal", 0),
        "unpaid_bills": overview.get("unpaidBills", 0),
        "top_vehicles": overview.get("topVehicles", []),
        "parked_vehicles": [
            {"vehicleNo": t.get("vehicleNo"), "kind": t.get("kind"), "slotNo": t.get("slotNo"), "ownerName": t.get("ownerName"), "entryAt": t.get("entryAt")}
            for t in (active or [])[:30]
        ],
        "reserved_bookings": [
            {"vehicleNo": b.get("vehicleNo"), "kind": b.get("kind"), "slotNo": b.get("slotNo"), "ownerName": b.get("ownerName"), "expiresAt": b.get("expiresAt")}
            for b in (bookings or [])[:30]
        ],
    }


async def answer_agency_query(question: str, live: dict, hits: list) -> str:
    """Generates a direct, live-grounded answer using Gemini + live .NET state + retrieved RAG chunks."""
    slots = live.get("live_slots", {})
    fallback = (
        f"Live slots — Car: {slots.get('car', {}).get('free', 0)}/{slots.get('car', {}).get('total', 0)} free, "
        f"Two-wheeler: {slots.get('bike', {}).get('free', 0)}/{slots.get('bike', {}).get('total', 0)} free, "
        f"Heavy: {slots.get('heavy', {}).get('free', 0)}/{slots.get('heavy', {}).get('total', 0)} free. "
        f"Today's revenue: ₹{live.get('revenue_today', 0)}, Unpaid bills: {live.get('unpaid_bills', 0)}."
    )
    s = get_settings()
    if not s.gemini_api_key:
        return fallback
    excerpts = "\n\n".join(f"[{h.title} > {h.heading}]\n{h.content}" for h in hits) or "No policy excerpts matched."
    prompt = (
        "You are the ParkSense assistant for this parking agency. Answer the user's question directly, concisely, and accurately.\n"
        "Rules:\n"
        "- For any live counts (free slots, occupied slots, parked vehicles, bookings, revenue, unpaid bills, rates), ALWAYS use LIVE_DATA.\n"
        "- For rules, policies, or SOPs, use POLICY_DOCUMENTS.\n"
        "- Match the user's language (if they ask in Hinglish/Hindi, reply clearly in Hinglish; if English, reply in English).\n"
        "- Keep the answer short (1-4 lines) and do NOT invent any numbers.\n\n"
        f"USER_QUESTION: {question}\n\n"
        f"LIVE_DATA:\n{json.dumps(live, default=str)}\n\n"
        f"POLICY_DOCUMENTS:\n{excerpts}"
    )
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{s.llm_model}:generateContent"
    try:
        r = await _http().post(
            url,
            headers={"x-goog-api-key": s.gemini_api_key},
            json={
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"maxOutputTokens": 250},
            },
        )
        r.raise_for_status()
        text = r.json()["candidates"][0]["content"]["parts"][0]["text"].strip()
        return text or fallback
    except Exception:
        return fallback


USER_GUIDE_DOC = """
# ParkSense User Portal Guide (Navigation & Actions)
- **Agencies tab (`action: "agencies"`)**: Browse nearby parking agencies, compare hourly rates (Car, Two-wheeler, Heavy), check live free slots, and reserve a parking slot.
- **Bookings tab (`action: "bookings"`)**:
  1. **Reservations**: View active Confirmed reservations (with Cancel button) and live parked duration (`Parked · Xm`) once the agency accepts your vehicle.
  2. **You owe & Bills**: View total unpaid amount (`You owe ₹...`) and all bills. To pay an unpaid bill digitally, open the **Bookings** tab, scroll to **Bills**, and click the **Pay** button next to the Pending bill.
- **Info tab (`action: "info"`)**: View and edit your Full Name, Mobile Number, Age, Driving License Number, Password, and add/manage registered vehicles (Two-wheeler, Four-wheeler, Heavy Commercial). Note: Name, phone, driving license, and at least one vehicle are required before booking.
"""


async def get_live_user_context(token: str, city: str | None, latitude: float | None, longitude: float | None) -> dict:
    """Fetches live user profile, bills, bookings, and nearby parking agencies with rates from .NET."""
    search_body: dict = {}
    if city:
        search_body["city"] = city
    if latitude is not None and longitude is not None:
        search_body["latitude"] = latitude
        search_body["longitude"] = longitude

    profile, bills, bookings, agencies = await asyncio.gather(
        _get(token, "/api/user/me"),
        _get(token, "/api/user/bills"),
        _get(token, "/api/user/bookings"),
        _post(token, "/api/search/parking", search_body),
    )
    unpaid = [b for b in (bills or []) if b.get("status") != "Completed"]
    total_owed = sum(float(b.get("total", 0) or 0) for b in unpaid)
    nearby = []
    for a in (agencies or [])[:10]:
        v = a.get("vehicles", {})
        nearby.append({
            "name": a.get("name"),
            "city": a.get("city"),
            "address": a.get("address"),
            "distanceKm": a.get("distanceKm"),
            "car": v.get("car"),
            "bike": v.get("bike"),
            "heavy": v.get("heavy"),
            "overtimeLimitHrs": a.get("overtimeLimitHrs"),
            "overtimeCharge": a.get("overtimeCharge"),
        })
    return {
        "user": {
            "name": profile.get("name"),
            "phone": profile.get("phone"),
            "drivingLicenseNo": profile.get("drivingLicenseNo"),
            "vehicles": profile.get("vehicles") or profile.get("vehicleNos"),
        },
        "bills_summary": {
            "unpaid_count": len(unpaid),
            "total_owed": total_owed,
            "unpaid_bills": [
                {"id": b.get("id"), "agencyName": b.get("agencyName"), "vehicleNo": b.get("vehicleNo"), "total": b.get("total"), "status": b.get("status")}
                for b in unpaid[:10]
            ],
        },
        "active_bookings": [
            {"agencyName": b.get("agencyName"), "vehicleNo": b.get("vehicleNo"), "slotNo": b.get("slotNo"), "status": b.get("status"), "entryAt": b.get("entryAt"), "expiresAt": b.get("expiresAt")}
            for b in (bookings or []) if b.get("status") in ("Confirmed", "Arrived")
        ][:10],
        "nearby_agencies": nearby,
    }


async def answer_user_query(question: str, live: dict, hits: list) -> tuple[str, str | None, str | None]:
    """Generates a user-specific answer (nearest price comparison, bills, navigation redirect) using Gemini."""
    bills_sum = live.get("bills_summary", {})
    nearby = live.get("nearby_agencies", [])
    q_low = question.lower()
    if any(w in q_low for w in ("bill", "pay", "owe", "payment", "paise")):
        fallback_action, fallback_label = "bookings", "Go to Bookings & Pay"
        fallback_ans = f"You currently owe ₹{bills_sum.get('total_owed', 0)} across {bills_sum.get('unpaid_count', 0)} unpaid bill(s). Open Bookings → Bills and click Pay."
    elif any(w in q_low for w in ("license", "dl", "vehicle", "profile", "info")):
        fallback_action, fallback_label = "info", "Open Info"
        fallback_ans = "You can update your Driving License, phone, or vehicles in the Info tab."
    else:
        fallback_action, fallback_label = "agencies", "View Agencies"
        if nearby:
            top = ", ".join(f"{a['name']} (Car ₹{(a.get('car') or {}).get('hourlyRate', 0)}/hr, {(a.get('car') or {}).get('available', 0)} free)" for a in nearby[:3])
            fallback_ans = f"Nearest parking options: {top}."
        else:
            fallback_ans = "Select your city to compare nearby parking agencies and hourly rates."

    s = get_settings()
    if not s.gemini_api_key:
        return fallback_ans, fallback_action, fallback_label

    excerpts = "\n\n".join(f"[{h.agency_id} · {h.title}]\n{h.content}" for h in hits) or "No public policy excerpts matched."
    prompt = (
        "You are the ParkSense assistant for a driver/user. Answer their question directly using LIVE_USER_DATA, USER_GUIDE, and PUBLIC_POLICIES.\n"
        "Rules:\n"
        "- If they ask about nearest/cheapest parking or prices, compare the agencies in LIVE_USER_DATA.nearby_agencies (mention exact ₹/hr rates, free slots, distance if present) and set action='agencies'.\n"
        "- If they ask about their bill, amount owed, how/where to pay, or reservations, use LIVE_USER_DATA.bills_summary / active_bookings, explain how to pay (Bookings tab → Bills → Pay), and set action='bookings' with action_label='Go to Bookings & Pay'.\n"
        "- If they ask about updating license, phone, or adding a vehicle, explain it and set action='info' with action_label='Open Info'.\n"
        "- Match the user's language (Hinglish/Hindi or English), keep it concise (1-4 lines), and never invent numbers.\n"
        'Return ONLY valid JSON: {"answer": "...", "action": "agencies"|"bookings"|"info"|null, "action_label": "..."|null}\n\n'
        f"USER_QUESTION: {question}\n\n"
        f"USER_GUIDE:\n{USER_GUIDE_DOC}\n\n"
        f"LIVE_USER_DATA:\n{json.dumps(live, default=str)}\n\n"
        f"PUBLIC_POLICIES:\n{excerpts}"
    )
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{s.llm_model}:generateContent"
    try:
        r = await _http().post(
            url,
            headers={"x-goog-api-key": s.gemini_api_key},
            json={
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"responseMimeType": "application/json", "maxOutputTokens": 250},
            },
        )
        r.raise_for_status()
        raw = r.json()["candidates"][0]["content"]["parts"][0]["text"].strip()
        parsed = json.loads(raw)
        ans = str(parsed.get("answer") or "").strip() or fallback_ans
        act = parsed.get("action")
        if act not in ("agencies", "bookings", "info"):
            act = fallback_action
        lbl = str(parsed.get("action_label") or "").strip() or (fallback_label if act else None)
        return ans, act, lbl
    except Exception:
        return fallback_ans, fallback_action, fallback_label


async def get_bill_facts(token: str, bill_id: str) -> dict:
    """Verified billing facts straight from the billing system. Owner name / txn id are deliberately dropped."""
    if not _BILL_ID.match(bill_id):
        raise ServiceError(422, "Invalid bill id.")
    b = await _get(token, f"/api/agency/bills/{bill_id}")
    ot = ""
    if b["overtimeHours"]:
        ot = f" + overtime {b['overtimeHours']} h = ₹{b['overtime']}"
    return {
        "bill_id": b["id"], "vehicle_no": b["vehicleNo"], "vehicle_type": b["kind"],
        "entry_time_utc": b["entryAt"], "exit_time_utc": b["exitAt"],
        "actual_hours": b["actualHours"], "billed_hours": b["billedHours"], "hourly_rate": b["rate"],
        "base_charge": b["base"], "overtime_hours": b["overtimeHours"], "overtime_charge": b["overtime"],
        "total": b["total"], "payment_status": b["status"],
        "calculation": f"{b['billedHours']} billed h × ₹{b['rate']} = ₹{b['base']}{ot}; total ₹{b['total']}",
    }


def pricing_document(a: dict) -> str:
    """Structured agency facility, location, capacity, pricing & billing document in clean plain text."""
    names = {"car": "Car (Four-wheeler)", "bike": "Two-wheeler (Bike/Scooter)", "heavy": "Heavy Commercial (Bus/Truck)"}
    rates = "\n".join(f"{idx}. {names[k]}: ₹{a['rates'][k]} per hour ({a['slots'][k]} total slots)" for idx, k in enumerate(("car", "bike", "heavy"), 1))
    limit, charge = a["overtimeLimitHrs"], a["overtimeCharge"]
    overtime = (f"Overtime surcharge: After {limit} hours, an extra ₹{charge} per hour is added on top of the standard hourly rate."
                if limit > 0 else "Overtime surcharge: None.")
    address = ", ".join(p for p in (a.get("address"), a.get("city")) if p) or "Not specified"
    return f"""{a['name']} - Parking Facility & Policy

Agency & Location Details
Agency Name: {a['name']}
Agency ID: {a.get('id', '')}
Owner: {a.get('ownerName') or 'Not specified'}
Contact Phone: {a.get('phone') or 'Not specified'}
Address: {address}

Parking Capacity & Hourly Rates
{rates}

Billing & Overtime Rules
Duration is measured from vehicle entry to exit in hours (rounded to 2 decimal places).
Minimum billable duration is 1 hour.
Base charge = billed hours x hourly rate for the vehicle category.
{overtime}
Total payable = base charge + overtime charge.

Payment & Operations Policy
Accepted payment methods: Digital (UPI/Online) and Cash (recorded by agency staff).
Bill statuses: Pending until paid, Paid once payment is received, Rejected if payment fails (can be retried).
"""


async def generate_ai_policy_document(a: dict) -> str:
    """Uses Gemini (if configured) to write a clean plain-text policy & facility document from verified agency facts."""
    fallback = pricing_document(a)
    s = get_settings()
    if not s.gemini_api_key:
        return fallback
    prompt = (
        "Write a clear, professional parking facility and policy document in PLAIN TEXT ONLY. "
        "Do NOT use Markdown syntax (no #, no ##, no **, no *, no backticks, no ---). "
        "Put each section heading on its own line (e.g., Agency & Location Details, Parking Capacity & Hourly Rates, "
        "Billing & Overtime Rules, Payment & Operations Policy) and write clean, readable lines underneath. "
        "Use ₹ for rupees. Use ONLY the verified agency data below; do not invent any numbers or amenities.\n\n"
        f"Verified agency data:\n{fallback}"
    )
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{s.llm_model}:generateContent"
    try:
        r = await _http().post(
            url,
            headers={"x-goog-api-key": s.gemini_api_key},
            json={
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"maxOutputTokens": 600},
            },
        )
        r.raise_for_status()
        text = r.json()["candidates"][0]["content"]["parts"][0]["text"].strip()
        text = re.sub(r"^\s{0,3}#{1,6}\s*", "", text, flags=re.MULTILINE)
        text = text.replace("**", "").replace("__", "").replace("`", "")
        return text if len(text) >= 40 else fallback
    except Exception:
        return fallback


USER_GUIDE_DOC = """
# ParkSense User Portal Guide (Navigation & Actions)
- **Agencies tab (`action: "agencies"`)**: Browse nearby parking agencies, compare hourly rates (Car, Two-wheeler, Heavy), check live free slots, and reserve a parking slot.
- **Bookings tab (`action: "bookings"`)**:
  1. **Reservations**: View active Confirmed reservations (with Cancel button) and live parked duration (`Parked · Xm`) once the agency accepts your vehicle.
  2. **You owe & Bills**: View total unpaid amount (`You owe ₹...`) and all bills. To pay an unpaid bill digitally, open the **Bookings** tab, scroll to **Bills**, and click the **Pay** button next to the Pending bill.
- **Info tab (`action: "info"`)**: View and edit your Full Name, Mobile Number, Age, Driving License Number, Password, and add/manage registered vehicles (Two-wheeler, Four-wheeler, Heavy Commercial). Note: Name, phone, driving license, and at least one vehicle are required before booking.
"""


async def get_live_user_context(token: str, city: str | None, latitude: float | None, longitude: float | None) -> dict:
    """Fetches live user profile, bills, bookings, and nearby parking agencies with rates from .NET."""
    search_body: dict = {}
    if city:
        search_body["city"] = city
    if latitude is not None and longitude is not None:
        search_body["latitude"] = latitude
        search_body["longitude"] = longitude

    profile, bills, bookings, agencies = await asyncio.gather(
        _get(token, "/api/user/me"),
        _get(token, "/api/user/bills"),
        _get(token, "/api/user/bookings"),
        _post(token, "/api/search/parking", search_body),
    )
    unpaid = [b for b in (bills or []) if b.get("status") != "Completed"]
    total_owed = sum(float(b.get("total", 0) or 0) for b in unpaid)
    nearby = []
    for a in (agencies or [])[:10]:
        v = a.get("vehicles", {})
        nearby.append({
            "name": a.get("name"),
            "city": a.get("city"),
            "address": a.get("address"),
            "distanceKm": a.get("distanceKm"),
            "car": v.get("car"),
            "bike": v.get("bike"),
            "heavy": v.get("heavy"),
            "overtimeLimitHrs": a.get("overtimeLimitHrs"),
            "overtimeCharge": a.get("overtimeCharge"),
        })
    return {
        "user": {
            "name": profile.get("name"),
            "phone": profile.get("phone"),
            "drivingLicenseNo": profile.get("drivingLicenseNo"),
            "vehicles": profile.get("vehicles") or profile.get("vehicleNos"),
        },
        "bills_summary": {
            "unpaid_count": len(unpaid),
            "total_owed": total_owed,
            "unpaid_bills": [
                {"id": b.get("id"), "agencyName": b.get("agencyName"), "vehicleNo": b.get("vehicleNo"), "total": b.get("total"), "status": b.get("status")}
                for b in unpaid[:10]
            ],
        },
        "active_bookings": [
            {"agencyName": b.get("agencyName"), "vehicleNo": b.get("vehicleNo"), "slotNo": b.get("slotNo"), "status": b.get("status"), "entryAt": b.get("entryAt"), "expiresAt": b.get("expiresAt")}
            for b in (bookings or []) if b.get("status") in ("Confirmed", "Arrived")
        ][:10],
        "nearby_agencies": nearby,
    }


async def answer_user_query(question: str, live: dict, hits: list) -> tuple[str, str | None, str | None]:
    """Generates a user-specific answer (nearest price comparison, bills, navigation redirect) using Gemini."""
    bills_sum = live.get("bills_summary", {})
    nearby = live.get("nearby_agencies", [])
    q_low = question.lower()
    if any(w in q_low for w in ("bill", "pay", "owe", "payment", "paise")):
        fallback_action, fallback_label = "bookings", "Go to Bookings & Pay"
        fallback_ans = f"You currently owe ₹{bills_sum.get('total_owed', 0)} across {bills_sum.get('unpaid_count', 0)} unpaid bill(s). Open Bookings → Bills and click Pay."
    elif any(w in q_low for w in ("license", "dl", "vehicle", "profile", "info")):
        fallback_action, fallback_label = "info", "Open Info"
        fallback_ans = "You can update your Driving License, phone, or vehicles in the Info tab."
    else:
        fallback_action, fallback_label = "agencies", "View Agencies"
        if nearby:
            top = ", ".join(f"{a['name']} (Car ₹{(a.get('car') or {}).get('hourlyRate', 0)}/hr, {(a.get('car') or {}).get('available', 0)} free)" for a in nearby[:3])
            fallback_ans = f"Nearest parking options: {top}."
        else:
            fallback_ans = "Select your city to compare nearby parking agencies and hourly rates."

    s = get_settings()
    if not s.gemini_api_key:
        return fallback_ans, fallback_action, fallback_label

    excerpts = "\n\n".join(f"[{h.agency_id} · {h.title}]\n{h.content}" for h in hits) or "No public policy excerpts matched."
    prompt = (
        "You are the ParkSense assistant for a driver/user. Answer their question directly using LIVE_USER_DATA, USER_GUIDE, and PUBLIC_POLICIES.\n"
        "Rules:\n"
        "- If they ask about nearest/cheapest parking or prices, compare the agencies in LIVE_USER_DATA.nearby_agencies (mention exact ₹/hr rates, free slots, distance if present) and set action='agencies'.\n"
        "- If they ask about their bill, amount owed, how/where to pay, or reservations, use LIVE_USER_DATA.bills_summary / active_bookings, explain how to pay (Bookings tab → Bills → Pay), and set action='bookings' with action_label='Go to Bookings & Pay'.\n"
        "- If they ask about updating license, phone, or adding a vehicle, explain it and set action='info' with action_label='Open Info'.\n"
        "- Match the user's language (Hinglish/Hindi or English), keep it concise (1-4 lines), and never invent numbers.\n"
        'Return ONLY valid JSON: {"answer": "...", "action": "agencies"|"bookings"|"info"|null, "action_label": "..."|null}\n\n'
        f"USER_QUESTION: {question}\n\n"
        f"USER_GUIDE:\n{USER_GUIDE_DOC}\n\n"
        f"LIVE_USER_DATA:\n{json.dumps(live, default=str)}\n\n"
        f"PUBLIC_POLICIES:\n{excerpts}"
    )
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{s.llm_model}:generateContent"
    try:
        r = await _http().post(
            url,
            headers={"x-goog-api-key": s.gemini_api_key},
            json={
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"responseMimeType": "application/json", "maxOutputTokens": 250},
            },
        )
        r.raise_for_status()
        raw = r.json()["candidates"][0]["content"]["parts"][0]["text"].strip()
        parsed = json.loads(raw)
        ans = str(parsed.get("answer") or "").strip() or fallback_ans
        act = parsed.get("action")
        if act not in ("agencies", "bookings", "info"):
            act = fallback_action
        lbl = str(parsed.get("action_label") or "").strip() or (fallback_label if act else None)
        return ans, act, lbl
    except Exception:
        return fallback_ans, fallback_action, fallback_label
