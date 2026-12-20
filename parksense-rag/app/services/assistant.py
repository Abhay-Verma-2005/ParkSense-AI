"""Calls the .NET core API with the caller's own JWT and builds live-grounded Gemini answers."""
import asyncio
import json
import re

import httpx
from fastapi import HTTPException

from app.config import get_settings
from app.services.gemini import generate_text, http_client

USER_GUIDE_DOC = """
ParkSense User Portal Guide (Navigation & Actions)
- Agencies tab (action: "agencies"): Browse nearby parking agencies, compare hourly rates (Car, Two-wheeler, Heavy), check live free slots, and reserve a parking slot.
- Bookings tab (action: "bookings"):
  1. Reservations: View active Confirmed reservations (with Cancel button) and live parked duration once the agency accepts your vehicle.
  2. You owe & Bills: View total unpaid amount and all bills. To pay an unpaid bill digitally, open the Bookings tab, scroll to Bills, and click Pay next to the Pending bill.
- Info tab (action: "info"): View and edit Full Name, Mobile Number, Age, Driving License Number, Password, and add/manage registered vehicles.
"""


async def _get(token: str, path: str) -> dict | list:
    try:
        r = await http_client().get(get_settings().dotnet_base_url.rstrip("/") + path, headers={"Authorization": f"Bearer {token}"})
    except httpx.HTTPError:
        raise HTTPException(502, "Core parking service is unreachable.")
    if r.status_code == 404:
        raise HTTPException(404, "Not found.")
    if r.status_code in (401, 403):
        raise HTTPException(r.status_code, "Core service rejected the request.")
    if r.status_code != 200:
        raise HTTPException(502, "Core parking service returned an error.")
    return r.json()


async def _post(token: str, path: str, body: dict) -> dict | list:
    try:
        r = await http_client().post(get_settings().dotnet_base_url.rstrip("/") + path, headers={"Authorization": f"Bearer {token}"}, json=body)
    except httpx.HTTPError:
        raise HTTPException(502, "Core parking service is unreachable.")
    if r.status_code != 200:
        raise HTTPException(502, "Core parking service returned an error.")
    return r.json()


async def get_agency(token: str) -> dict:
    return await _get(token, "/api/agency/me")  # type: ignore[return-value]


async def get_live_agency_context(token: str) -> dict:
    agency, overview, active, bookings = await asyncio.gather(
        _get(token, "/api/agency/me"),
        _get(token, "/api/agency/overview"),
        _get(token, "/api/agency/vehicles/active"),
        _get(token, "/api/agency/bookings"),
    )
    occ = overview.get("occupancy", {})  # type: ignore[union-attr]
    live_slots = {
        k: {
            "total": int(occ.get(k, {}).get("total", 0)),
            "occupied": int(occ.get(k, {}).get("occupied", 0)),
            "free": max(0, int(occ.get(k, {}).get("total", 0)) - int(occ.get(k, {}).get("occupied", 0))),
        }
        for k in ("car", "bike", "heavy")
    }
    return {
        "agency": {k: agency.get(k) for k in ("id", "name", "ownerName", "phone", "city", "address", "rates", "overtimeLimitHrs", "overtimeCharge")},  # type: ignore[union-attr]
        "live_slots": live_slots,
        "active_vehicles_count": overview.get("activeVehicles", 0),  # type: ignore[union-attr]
        "revenue_today": overview.get("revenueToday", 0),  # type: ignore[union-attr]
        "revenue_total": overview.get("revenueTotal", 0),  # type: ignore[union-attr]
        "unpaid_bills": overview.get("unpaidBills", 0),  # type: ignore[union-attr]
        "top_vehicles": overview.get("topVehicles", []),  # type: ignore[union-attr]
        "parked_vehicles": [
            {k: t.get(k) for k in ("vehicleNo", "kind", "slotNo", "ownerName", "entryAt")}
            for t in (active or [])[:30]
        ],
        "reserved_bookings": [
            {k: b.get(k) for k in ("vehicleNo", "kind", "slotNo", "ownerName", "expiresAt")}
            for b in (bookings or [])[:30]
        ],
    }


async def answer_agency_query(question: str, live: dict, hits: list) -> str:
    slots = live.get("live_slots", {})
    fallback = (
        f"Live slots — Car: {slots.get('car', {}).get('free', 0)}/{slots.get('car', {}).get('total', 0)} free, "
        f"Two-wheeler: {slots.get('bike', {}).get('free', 0)}/{slots.get('bike', {}).get('total', 0)} free, "
        f"Heavy: {slots.get('heavy', {}).get('free', 0)}/{slots.get('heavy', {}).get('total', 0)} free. "
        f"Today's revenue: ₹{live.get('revenue_today', 0)}, Unpaid bills: {live.get('unpaid_bills', 0)}."
    )
    excerpts = "\n\n".join(f"[{h.title} > {h.heading}]\n{h.content}" for h in hits) or "No policy excerpts matched."
    prompt = (
        "You are the ParkSense assistant for this parking agency. Answer directly, concisely, and accurately.\n"
        "- For any live counts (free/occupied slots, parked vehicles, bookings, revenue, unpaid bills, rates), ALWAYS use LIVE_DATA.\n"
        "- For rules, policies, or SOPs, use POLICY_DOCUMENTS.\n"
        "- Match the user's language (Hinglish/Hindi or English) in 1-4 short lines. Never invent numbers.\n\n"
        f"USER_QUESTION: {question}\n\nLIVE_DATA:\n{json.dumps(live, default=str)}\n\nPOLICY_DOCUMENTS:\n{excerpts}"
    )
    return (await generate_text(prompt, max_tokens=250)) or fallback


async def get_live_user_context(token: str, city: str | None, latitude: float | None, longitude: float | None) -> dict:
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
    return {
        "user": {
            "name": profile.get("name"),  # type: ignore[union-attr]
            "phone": profile.get("phone"),  # type: ignore[union-attr]
            "drivingLicenseNo": profile.get("drivingLicenseNo"),  # type: ignore[union-attr]
            "vehicles": profile.get("vehicles") or profile.get("vehicleNos"),  # type: ignore[union-attr]
        },
        "bills_summary": {
            "unpaid_count": len(unpaid),
            "total_owed": sum(float(b.get("total", 0) or 0) for b in unpaid),
            "unpaid_bills": [
                {k: b.get(k) for k in ("id", "agencyName", "vehicleNo", "total", "status")}
                for b in unpaid[:10]
            ],
        },
        "active_bookings": [
            {k: b.get(k) for k in ("agencyName", "vehicleNo", "slotNo", "status", "entryAt", "expiresAt")}
            for b in (bookings or []) if b.get("status") in ("Confirmed", "Arrived")
        ][:10],
        "nearby_agencies": [
            {
                "name": a.get("name"), "city": a.get("city"), "address": a.get("address"),
                "distanceKm": a.get("distanceKm"),
                "car": a.get("vehicles", {}).get("car"),
                "bike": a.get("vehicles", {}).get("bike"),
                "heavy": a.get("vehicles", {}).get("heavy"),
                "overtimeLimitHrs": a.get("overtimeLimitHrs"), "overtimeCharge": a.get("overtimeCharge"),
            }
            for a in (agencies or [])[:10]
        ],
    }


async def answer_user_query(question: str, live: dict, hits: list) -> tuple[str, str | None, str | None]:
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

    excerpts = "\n\n".join(f"[{h.agency_id} · {h.title}]\n{h.content}" for h in hits) or "No public policy excerpts matched."
    prompt = (
        "You are the ParkSense assistant for a driver/user. Answer directly using LIVE_USER_DATA, USER_GUIDE, and PUBLIC_POLICIES.\n"
        "- For nearest/cheapest parking or prices, compare LIVE_USER_DATA.nearby_agencies (₹/hr rates, free slots, distance) and set action='agencies'.\n"
        "- For bills, amount owed, or how/where to pay, use LIVE_USER_DATA.bills_summary, explain Bookings → Bills → Pay, and set action='bookings', action_label='Go to Bookings & Pay'.\n"
        "- For updating license, phone, or vehicles, explain Info tab and set action='info', action_label='Open Info'.\n"
        "- Match the user's language (Hinglish/Hindi or English), keep it 1-4 lines, never invent numbers.\n"
        'Return ONLY valid JSON: {"answer": "...", "action": "agencies"|"bookings"|"info"|null, "action_label": "..."|null}\n\n'
        f"USER_QUESTION: {question}\n\nUSER_GUIDE:\n{USER_GUIDE_DOC}\n\nLIVE_USER_DATA:\n{json.dumps(live, default=str)}\n\nPUBLIC_POLICIES:\n{excerpts}"
    )
    raw = await generate_text(prompt, max_tokens=250, json_mode=True)
    if not raw:
        return fallback_ans, fallback_action, fallback_label
    try:
        parsed = json.loads(raw)
        ans = str(parsed.get("answer") or "").strip() or fallback_ans
        act = parsed.get("action")
        if act not in ("agencies", "bookings", "info"):
            act = fallback_action
        lbl = str(parsed.get("action_label") or "").strip() or (fallback_label if act else None)
        return ans, act, lbl
    except Exception:
        return fallback_ans, fallback_action, fallback_label


def pricing_document(a: dict) -> str:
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
    fallback = pricing_document(a)
    prompt = (
        "Write a clear, professional parking facility and policy document in PLAIN TEXT ONLY. "
        "Do NOT use Markdown syntax (no #, no ##, no **, no *, no backticks, no ---). "
        "Put each section heading on its own line (e.g., Agency & Location Details, Parking Capacity & Hourly Rates, "
        "Billing & Overtime Rules, Payment & Operations Policy) and write clean lines underneath. "
        "Use ₹ for rupees. Use ONLY the verified agency data below; do not invent any numbers or amenities.\n\n"
        f"Verified agency data:\n{fallback}"
    )
    text = await generate_text(prompt, max_tokens=600)
    if not text:
        return fallback
    text = re.sub(r"^\s{0,3}#{1,6}\s*", "", text, flags=re.MULTILINE).replace("**", "").replace("__", "").replace("`", "")
    return text if len(text) >= 40 else fallback
