# ParkSense

<div align="center">
  <img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=700&size=32&pause=1000&color=00C896&center=true&vCenter=true&width=700&lines=%F0%9F%85%BF%EF%B8%8F+ParkSense;Sense+your+parking.;Smart+Parking+Companion+%F0%9F%9A%97" alt="ParkSense" />
</div>

<br>

<table>
<tr>

<td width="55%" valign="top">

## Overview

With the idea of making your **smartphone a smart parking companion**, I built **ParkSense - Sense your parking.**

From **live slot discovery** and **instant booking** to **automated billing**, its **RAG-powered AI** combines real-time parking data with agency policy documents to answer queries, compare nearby rates, and guide users directly.

The platform serves the public site, a **user portal** and an **agency dashboard**, all backed by a .NET core API and a separate Python AI service.

</td>

<td width="45%" align="center">

<img src="assets/overview.svg" width="100%" alt="ParkSense overview" />

</td>

</tr>
</table>

---

# 🚀 Special Engineering & Architecture

<div align="center">
  <img src="assets/architecture.svg" width="100%" alt="ParkSense architecture" />
</div>

<details>
<summary>Mermaid version</summary>

```mermaid
flowchart LR
    U["User / Agency"] --> FE["Angular Frontend :4200"]
    FE -->|"REST /api"| API["ASP.NET Core Backend :5050"]
    API -->|"EF Core"| DB[("PostgreSQL: parksense")]
    FE -->|"AI /v1"| RAG["Python FastAPI RAG :8000"]
    RAG -->|"chunks + embeddings"| VDB[("PostgreSQL + pgvector")]
    RAG -->|"live data + caller JWT"| API
    RAG --> LLM["Gemini AI"]
```

</details>

### 1. Angular Frontend
Serves the public site, user portal and agency dashboard. It calls the **.NET API** for core app features and **Python** for AI search and the assistant.

### 2. .NET 8 Backend
Handles login, agencies, parking availability, reservations, vehicle entry/exit and bills. **PostgreSQL** stores all this operational data via EF Core.

### 3. Python RAG Service
Ingests agency documents, searches them with **pgvector**, and generates answers with **Gemini AI**. For live parking or account context, it calls the .NET API using the **caller's JWT**.

---

# 🎯 Features

| Feature | Description |
|----------|-------------|
| Live Slot Discovery | Real-time parking availability |
| Instant Booking | Reserve a parking slot in a few taps |
| Vehicle Entry / Exit | Track vehicles in and out of parking |
| Automated Billing | Bills generated automatically |
| AI Assistant (RAG) | Answers from agency policy documents combined with live data |
| Rate Comparison | Compare nearby parking rates |
| Agency Dashboard | Dedicated dashboard for parking agencies |

---

# 🛠 Tech Stack

<div align="center">

<img src="https://skillicons.dev/icons?i=angular,ts,dotnet,cs,python,fastapi,postgres&theme=dark" />

<br><br>

| Layer | Technology |
|-------|------------|
| Frontend | Angular |
| Backend | .NET 8, ASP.NET Core, EF Core |
| AI Service | Python, FastAPI |
| Database | PostgreSQL |
| Vector Search | pgvector |
| LLM | Gemini AI |
| Authentication | JWT |

</div>

---

# 💻 Getting Started (Local Development)

Default local ports: frontend `4200`, backend `5050`, Python `8000`.

```bash
git clone https://github.com/Abhay-Verma-2005/ParkSense.git
cd ParkSense
```

### 1. Start the Backend
```bash
cd backend
dotnet run
# Runs on http://localhost:5050
```

### 2. Start the RAG Service
```bash
cd rag-service
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
# Runs on http://localhost:8000
```

### 3. Start the Frontend
```bash
cd frontend
npm install
ng serve
# Runs on http://localhost:4200
```

---

# 👨‍💻 About Developer

### Abhay Verma
- B.Tech CSE Final Year
- GLA University, Mathura

This project is designed and developed by **Abhay Verma** with a focus on smart parking, RAG-powered AI and real-world parking management workflows.

`#ParkSense` `#RAG` `#GenAI` `#Angular` `#DotNet` `#PostgreSQL` `#SmartParking`

---

# 📄 License

© 2026 ParkSense. All Rights Reserved.
