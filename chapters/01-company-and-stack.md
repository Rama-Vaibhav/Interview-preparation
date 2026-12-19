# Your Company, Your Role and the Unknown Stack

> **Chapter goal:** separate what is publicly *verified* about Solar Industries India Limited's technology landscape from what is only *hypothesis*, turn that into a preparation strategy, and give you a concrete plan to discover the real stack in your first week. Research was done in December 2026 from public sources only; nothing here comes from inside the company.

## Why this chapter exists — 🔴 P1

You are joining **Solar Industries India Limited (SIIL)**, which refers to itself and its subsidiaries as the **Solar Group**, as a Full Stack Developer in Nagpur. You do not know the stack your team uses. That is normal. Internal engineering details are rarely public, and many enterprise teams run several stacks at once: a core ERP, some vendor products, some custom applications, and legacy systems nobody wants to touch.

This chapter follows three rules you should also apply in your job:

1. **Separate evidence from assumption.** Every claim below is tagged *Verified* (with a source and page), *Reported* (seen in a search result or third-party page that could not be opened to confirm), or *Hypothesis* (an inference, with the reasoning and a way to check it).
2. **Never fabricate.** Where nothing is public, this chapter says *unknown*.
3. **Prepare for the range, not the guess.** Fundamentals transfer across stacks; frameworks can be learned in weeks once you know which one you need.

## Company snapshot — 🟡 P2

| Item | What is known | Status |
|---|---|---|
| Legal name / listing | Solar Industries India Limited, Nagpur; NSE symbol `SOLARINDS`, BSE code `532725` | Verified (FY2025-26 Integrated Annual Report, PDF p. 3) |
| Core business | Manufacture and sale of industrial explosives and explosive initiating devices, in India and internationally | Verified (company profiles; annual reports) |
| Defence | Entered defence around 2010: ammunition, military explosives, rockets (e.g. Pinaka), warheads, UAVs/drones, counter-drone systems | Reported (company profiles); defence facilities and programmes are described throughout the FY2025-26 report |
| Recent facilities | Medium Calibre Ammunition Manufacturing Facility, Nagpur (inaugurated); groundbreaking of an "AI-powered Robotics & UAV Manufacturing Facility" at MIHAN, Nagpur | Verified (FY2025-26 report, PDF p. 45) |
| Scale signal | 15,727 total workforce figure and 917 new hires in FY2025-26 appear on the human-capital page | Verified (FY2025-26 report, PDF p. 30) |

Why this matters to you: an explosives and defence manufacturer is a **regulated, safety-critical, security-sensitive** business. That shapes software far more than the choice between React and Angular: traceability, audit trails, access control, data classification and reliability matter on almost every screen you build.

## Verified technology facts — 🔴 P1

All page numbers are **PDF page numbers** in the public annual reports filed on the National Stock Exchange (sources at the end of the chapter).

| # | Fact | Evidence (quoted or paraphrased) | Source |
|---|---|---|---|
| V1 | **SAP S/4HANA** is the core ERP, customised for the company | "the Company leverages a customized … SAP S/4HANA designed to meet the scale and complexity of its operations" | FY2025-26 AR, p. 56 |
| V2 | The ERP runs on the **SAP HANA** application and **HANA database** | Statutory auditors note the audit-trail feature "is not enabled for certain changes made using privileged/administrative access rights to the SAP HANA application and the underlying HANA database" | FY2025-26 AR, p. 242; FY2023-24 AR, p. 220 |
| V3 | SAP is used **group-wide** for financial monitoring | "the Solar Group leverages the SAP ERP software system" | FY2023-24 AR, p. 47 |
| V4 | Operational data lives in SAP beyond finance | Waste-management data: "All data is maintained in SAP" | FY2025-26 AR, p. 40 |
| V5 | **SAP IBP** (Integrated Business Planning) implemented for production planning | "implementation of SAP IBP which helps to automate and integrate production planning" | FY2023-24 AR, pp. 10–11 |
| V6 | **RPA** in back-office processes | "installed an RPA system for managing documentation and invoicing" | FY2023-24 AR, p. 11 |
| V7 | **HRMS** digitises attendance and leave; payroll uses outsourced global payroll platforms; **Microsoft Teams** hosts e-learning | HR section | FY2023-24 AR, p. 25 |
| V8 | A **CRM** system handles customer complaints with status tracking | "Customers can register their complaints through the CRM system and monitor the status of resolution" | FY2025-26 AR, p. 163 |
| V9 | IT leadership: a **CIO** owns IT strategy and digital transformation; a **CISO** leads cybersecurity | "The CIO oversees the Company's overall IT strategy, drives digital transformation initiatives …" | FY2025-26 AR, p. 47 |
| V10 | Security operations: **AI-enabled SOC**, **EDR**, **Zero Trust network principles**, data classification | Cybersecurity framework section | FY2025-26 AR, p. 47 |
| V11 | Security certification effort: pursuing **ISO 27001 / NIST** alignment; security operations across cloud, network, applications, email and endpoints | Information-security section | FY2023-24 AR, p. 38 |
| V12 | **IIoT and smart factory** programme: IIoT-based plant monitoring, multi-level real-time alerts, real-time tracking, automation to minimise human–explosive interaction, "progress towards smart factory concept with end-to-end visibility" | Manufacturing and safety sections | FY2025-26 AR, pp. 25, 30, 42, 80 |
| V13 | IIoT data is collected centrally | "IIOT based technology … to fetch all critical process data on common server/ cloud server for analysis" | FY2023-24 AR, p. 67 |
| V14 | An in-house **digitisation and automation research team** | "250+ projects by digitisation and automation research team in last five years" | FY2025-26 AR, p. 26 |
| V15 | Finance automation | "System based reports and automated accounting" | FY2025-26 AR, p. 60 |
| V16 | IT spending is rising fast | Information technology expenses ₹19.32 Cr (FY26) vs ₹11.05 Cr (FY25) standalone; ₹26.36 Cr vs ₹14.61 Cr consolidated | FY2025-26 AR, pp. 219, 304 |
| V17 | Auditors examine **audit trails (edit logs)** in accounting software | Auditor's report on the audit-trail feature of accounting software | FY2025-26 AR, p. 170 |
| V18 | A defence software team uses mainstream engineering tooling | Job post "Lead – Ground Systems Software Engineering" (Hyderabad, posted Nov 2026): Python, C/C++, Java; REST APIs, microservices, Docker, Kubernetes, CI/CD; Git, GitLab/GitHub, Jira, Jenkins, Linux; TCP/IP, UDP, Qt, WebSocket, RS-232/422/485; command & control, telemetry, C4ISR | Job aggregator page (opened and read) |
| V19 | SAP functional hiring exists in-house | "SAP MM Consultant – Solar Industries India Ltd.", reference "SIIl / IT / SAP – MM", posted December 2017 | Job aggregator page (opened and read) |

### Reported but not directly verified

These appeared in search results, but the pages refused automated access, so treat them as likely, not certain.

| # | Claim | Why it is plausible |
|---|---|---|
| R1 | SAP customer stories describe a move to **SAP Ariba** and **SAP Business Network** for procurement (PwC India), integrated with S/4HANA, and the **SAP IBP** implementation (Deloitte India) | IBP is independently confirmed by V5; supplier-integration digitalisation is mentioned in the FY2023-24 report (p. 27) |
| R2 | A recruiter profile listed a **Full Stack Developer** role in Nagpur (1–5 years), dated October 2021, with no stack details | Consistent with an internal custom-application team |
| R3 | Listings for **SAP SD** and **SAP Basis** consultants (the Basis listing asks for SQL database knowledge), and a **Cyber Security Analyst** in Nagpur (7+ years) | Consistent with V1–V3 and V9–V11 |

## What is not publicly known — 🔴 P1

Be explicit about the gaps. None of these could be found in any public source:

- The **frontend framework** used for custom applications (React, Angular, SAPUI5/Fiori, or something else).
- The **backend language and framework** (Node.js, Java/Spring, .NET, Python, ABAP).
- The **database** used by custom applications (HANA, SQL Server, PostgreSQL, MySQL, Oracle).
- **Where custom apps run**: on-premises servers, a private cloud, AWS, Azure, SAP BTP.
- **Identity and SSO** provider for internal apps.
- **Source control, CI/CD and ticketing** at corporate IT (the defence posting mentions Git, Jira and Jenkins, but that is a different team and city).
- **Team size, process** (Scrum, Kanban, waterfall), and how work is assigned.

## Hypotheses, with reasoning and how to check them — 🔴 P1

| # | Hypothesis | Reasoning | Confidence | How to verify in week 1 |
|---|---|---|---|---|
| H1 | Much full-stack work **integrates with SAP S/4HANA**: reading master data (materials, vendors, plants) and transactional data (purchase orders, production orders), and posting documents back | SAP is the verified system of record (V1–V4); custom portals and dashboards in SAP shops almost always read from or write to it | High | Ask: "Which systems do our apps read from and write to? Do we call S/4HANA OData APIs directly or through middleware?" |
| H2 | SAP-side extension technologies may be in use: **SAP Fiori/SAPUI5** (a JavaScript UI framework), **SAP BTP** with **CAP** (Node.js or Java), or ABAP RESTful services | Common pattern for S/4HANA customers extending the ERP | Medium | Look for `manifest.json` + `ui5.yaml` (UI5), `cds` files (CAP), or ask whether the team has BTP access |
| H3 | **Microsoft identity** (Microsoft 365 / Entra ID) is used for sign-in, enabling SSO for internal apps via OpenID Connect | Microsoft Teams is in use (V7); Teams implies Microsoft 365 accounts | Medium | Ask: "How do users log in to internal apps? Is there SSO?" |
| H4 | You may build **real-time dashboards** over IIoT and production data (machine status, alerts, shift reports) | Verified IIoT programme with real-time alerts and central data collection (V12–V14) | Medium–High | Ask which team owns IIoT data and where it is stored (historian, time-series DB, SQL) |
| H5 | The environment is **security-first**: restricted network access, VPN, strict code review, data classification, and possibly restrictions on cloud services and AI tools | CISO, SOC, EDR, Zero Trust, ISO 27001 effort (V9–V11); defence sector | High | Read the information-security policy; ask what tools and AI assistants are approved |
| H6 | **Hybrid deployment**: plant-floor systems on-premises (latency, availability, safety, air-gapping) and some workloads in the cloud | "common server/ cloud server" wording (V13); typical for manufacturing | Medium | Ask for the deployment diagram of one existing app |
| H7 | The **defence software** unit (Hyderabad) uses a different stack (C++/Qt/Python/Java, Docker, Kubernetes) from **corporate IT** (SAP-centric) | V18 is a ground-systems role; V1–V5 describe corporate IT | Medium | Ask which business unit your team serves |
| H8 | **Audit trails and approvals** will be explicit requirements in your features | Regulated industry; auditors examine edit logs (V17); Indian company law requires accounting software to keep an audit trail | High | Ask how existing apps implement audit logs and approval workflows |

> **Professional note:** in your first conversations, do not lead with "Are we using React or Angular?" Lead with the *problem space*: "Which business processes does our team own, and which systems do our apps talk to?" The stack question answers itself once you know the systems.

## The likely system landscape — 🟡 P2

The diagram below combines **verified** systems (green boxes, named in the annual reports) with **hypothetical** components (amber dashed boxes marked "?"). Use it as a mental model to check against reality, not as a fact.

```mermaid
flowchart TB
    U["People<br/>office users · plant users · suppliers and customers"]
    APP["Custom web apps ?<br/>portals · workflows · dashboards"]
    API["Backend services / APIs ?"]
    INT["Integration layer ?<br/>middleware or direct OData"]
    S4["SAP S/4HANA on HANA<br/>system of record"]
    IBP["SAP IBP<br/>planning"]
    HR["HRMS"]
    CRM["CRM<br/>complaints"]
    IIOT["IIoT monitoring<br/>plant data, alerts"]
    U --> APP --> API
    IIOT --> API
    API --> INT --> S4
    S4 <--> IBP
    API --> HR
    API --> CRM
    classDef verified fill:#EAF6F0,stroke:#2E7D4F
    classDef hypo fill:#FFF6E5,stroke:#C98A12,stroke-dasharray: 4 3
    class S4,IBP,HR,CRM,IIOT verified
    class APP,API,INT hypo
```

What a full-stack developer typically builds in this landscape:

1. **Portals**: supplier, dealer or customer portals that expose a safe subset of ERP data (order status, dispatch tracking, document upload).
2. **Workflow applications**: requests and approvals that SAP does not model well (capex approvals, permits, change requests), usually with multi-level approval, comments, attachments and audit history.
3. **Dashboards and reports**: production, quality, maintenance and safety metrics, often combining SAP data with IIoT data.
4. **Integrations**: moving data between SAP, HRMS, CRM, IIoT platforms and third parties reliably (idempotently, with retries and reconciliation).
5. **Shop-floor apps**: tablet- or kiosk-friendly screens for operators (data entry, checklists, scanning).

Chapters 45 and 46 teach these application types in depth, and Projects 2–5 (Chapters 49–52) simulate them.

## A primer on SAP for full-stack developers — 🔴 P1

Because SAP S/4HANA is the one verified core system, you need *integration literacy*: enough to talk to SAP consultants and build reliable software around the ERP. You do **not** need to become an SAP consultant or an ABAP developer.

### The vocabulary

| Term | Meaning for you |
|---|---|
| **S/4HANA** | SAP's current ERP suite. It records finance, procurement, inventory, sales, production, quality and maintenance transactions. |
| **HANA** | SAP's in-memory, column-oriented database underneath S/4HANA. Custom apps should **not** write to it directly. |
| **Modules / lines of business** | FI/CO (finance and controlling), MM (materials management: purchasing, inventory), SD (sales and distribution), PP (production planning), QM (quality management), PM (plant maintenance), HCM (human capital, often replaced by a separate HRMS) |
| **Master data** | Long-lived reference records: material, vendor (business partner), customer, plant, storage location, cost centre |
| **Transactional data** | Documents created by business events: purchase requisition, purchase order, goods receipt, invoice, production order, delivery |
| **OData service** | SAP's main REST-style API style (OData V2 and V4), exposed through SAP Gateway. You query entities with `$filter`, `$select`, `$expand`, `$top` and `$skip`. |
| **BAPI / RFC** | Older function-call interfaces into SAP business logic. Usually called through middleware or SAP connectors (JCo for Java, NCo for .NET). |
| **IDoc** | SAP's asynchronous document-exchange format for EDI-style integration. |
| **SAP BTP** | SAP Business Technology Platform: SAP's cloud platform for extensions, integration (Integration Suite) and apps (CAP, Fiori). |
| **CAP** | Cloud Application Programming Model: SAP's framework for building services in **Node.js** or **Java** with CDS models. |
| **Fiori / SAPUI5** | SAP's UX design system and its JavaScript UI framework (OpenUI5 is the open-source core). |
| **Transport** | SAP's mechanism for moving configuration and code from development to quality to production systems. |

### The golden rules of integrating with an ERP

1. **The ERP owns its data.** Read through published APIs (OData services, CDS views exposed as APIs). Write through business APIs (OData, BAPIs) that run SAP's validations, **never** by inserting into HANA tables.
2. **Respect the document flow.** A goods receipt references a purchase order; an invoice references both. Your app must keep those references, or finance will not reconcile.
3. **Design for failure and duplicates.** SAP calls can time out, and a timeout does not mean failure. Use idempotency (a unique external reference per request), check-before-retry, and reconciliation jobs (Chapter 46).
4. **Cache master data, not transactions.** Materials and vendors change rarely and can be cached with a TTL; stock and order status must be read live or synchronised carefully.
5. **Mind authorisations.** SAP has its own authorisation model. Integration users should have the minimum roles needed, and your app must enforce its own access rules too.

### What an OData call looks like

Below is a typical read of purchase orders from an S/4HANA OData V2 service, and the CSRF-token handshake SAP Gateway requires before any modifying request. The service and entity names here are **illustrative**; real names come from your system's service catalogue.

```http
GET /sap/opu/odata/sap/API_PURCHASEORDER_PROCESS_SRV/A_PurchaseOrder?$filter=Supplier eq '17300001'&$select=PurchaseOrder,PurchaseOrderDate,Supplier&$top=20&$format=json
Authorization: Basic …            (or OAuth / SAML / principal propagation via middleware)
Accept: application/json
```

```ts
// Writing to SAP Gateway: fetch a CSRF token first, then send it with the POST.
// Base URL, service and payload are illustrative — take real ones from your API catalogue.
async function createInSap(baseUrl: string, auth: string, body: unknown) {
  // 1) GET with "X-CSRF-Token: Fetch" returns a token and a session cookie
  const head = await fetch(`${baseUrl}/`, {
    headers: { Authorization: auth, "X-CSRF-Token": "Fetch" },
  });
  const token = head.headers.get("x-csrf-token");
  const cookie = head.headers.get("set-cookie") ?? "";
  if (!token) throw new Error("SAP did not return a CSRF token");

  // 2) The modifying request must carry the same token AND the same session cookie
  const res = await fetch(`${baseUrl}/A_PurchaseOrder`, {
    method: "POST",
    headers: {
      Authorization: auth,
      "X-CSRF-Token": token,
      Cookie: cookie,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`SAP returned ${res.status}: ${await res.text()}`);
  return res.json();
}
```

> **In the enterprise:** in many SAP landscapes custom apps never call S/4HANA directly. They go through an **integration layer** (SAP Integration Suite, an API gateway, or a company integration service) that handles authentication, mapping, retries and monitoring. Ask which pattern your company uses before writing any client code.

## Industry context: software in regulated manufacturing — 🟡 P2

This section describes the **industry**, not Solar's internal systems.

- **Traceability.** Regulated products need lot or batch traceability: which raw-material lots, machines, operators and quality checks produced a batch, and where it was shipped. Databases must preserve history (append-only movement ledgers, no destructive updates).
- **Licensing and compliance.** In India, explosives manufacture, storage and transport are licensed and regulated (the Petroleum and Explosives Safety Organisation, PESO, is the regulator). Software that records stock, movements and dispatches must be accurate and auditable.
- **Safety-first operations.** Automation that minimises human exposure (V12) means software is close to safety: alerts must be reliable, dashboards must show stale data as stale, and nothing on the plant floor may depend on a fragile internet connection.
- **Security and confidentiality.** Defence work brings data classification, need-to-know access, and strict separation of environments. Expect code reviews with a security lens and restricted internet or AI usage.
- **Audit and approvals.** Financial and operational changes need maker–checker approvals and tamper-evident audit trails (Chapter 46).

## What this means for your preparation — 🔴 P1

| Area | Why it matters here | Where in this handbook |
|---|---|---|
| JavaScript and TypeScript | Universal: React, Angular, Node.js, UI5 and CAP are all JavaScript/TypeScript | Chapters 4–6 |
| SQL and data modelling | Every enterprise app is data-heavy; HANA and every relational database speak SQL | Chapters 21–24 |
| REST and OData-style APIs, integration patterns | SAP integration is the most likely recurring task (H1) | Chapters 25, 27, 46 |
| Authentication, RBAC, audit trails | Security-first, regulated environment (H5, H8) | Chapters 26, 38, 46 |
| Workflows, reporting, dashboards | The typical custom-app types in an ERP shop | Chapters 45, 46, Projects 2–5 |
| One frontend framework deeply (React), one more well enough (Angular) | Frontend framework unknown | Chapters 11–13 |
| One backend deeply (Node/TypeScript), Java and C# well enough to read | Backend unknown; Java appears in the defence posting | Chapters 15–19, 7 |
| Testing, debugging, Git, Docker, CI/CD | Needed in any team | Chapters 28–35 |
| Real-time data and IIoT literacy | IIoT programme (V12–V14) | Chapters 41, 46, Project 4 |

## Your first-week discovery checklist — 🔴 P1

Use these questions to replace hypotheses with facts. Record the answers in your learning tracker (Chapter 2).

**About the work**

1. Which business processes and departments does our team serve?
2. What are the three applications I will work on first, and who uses them?
3. Where do requirements come from (tickets, business analysts, SAP consultants, plant users)?

**About the stack** (confirm by reading code, not just by asking)

4. Open the main repositories. Look at `package.json` (Node/React/Angular), `pom.xml` or `build.gradle` (Java), `*.csproj` (.NET), `requirements.txt` or `pyproject.toml` (Python), `manifest.json` + `ui5.yaml` (UI5), `*.cds` (CAP).
5. Look at CI configuration: `.github/workflows/`, `.gitlab-ci.yml`, `Jenkinsfile`, or Azure Pipelines YAML.
6. Look at deployment artefacts: `Dockerfile`, Kubernetes manifests, IIS configuration, systemd units, deployment runbooks.
7. Ask for an architecture diagram of one production app, including how it authenticates users and how it talks to SAP.

**About the rules**

8. What is the code review and branching policy? Who approves production releases?
9. Which tools are approved (IDEs, AI assistants, cloud services, open-source libraries)? Is there a security review step?
10. How are production incidents reported and handled, and who is on call?

> **Common mistake:** assuming the newest or most popular technology must be in use. Enterprise systems live for a decade or more; you may meet ASP.NET WebForms, AngularJS, jQuery or stored-procedure-heavy SQL. Your job is to understand them, keep them running, and improve them safely (Chapters 30 and 53).

## Revision notes

- **Verified:** SAP S/4HANA on HANA is the core ERP group-wide; SAP IBP for planning; RPA, HRMS and CRM exist; a CIO/CISO-led security programme with SOC, EDR and Zero Trust; an IIoT and smart-factory programme; rising IT spend; a defence software team uses Git, Jira, Jenkins, Docker and Kubernetes.
- **Unknown:** the custom-application stack, hosting, identity provider and CI/CD for your team.
- **Strategy:** master JavaScript/TypeScript, SQL, HTTP/REST and integration patterns, security and audit; go deep on one frontend and one backend; be able to read Java and C#; learn SAP integration vocabulary.
- **First week:** confirm the stack by reading repositories and CI files, and learn the business processes before the frameworks.

## Exercises

1. **[Concept, Easy]** Classify each statement as Verified, Reported or Hypothesis, and justify: (a) "The company uses SAP S/4HANA." (b) "Internal apps use Angular." (c) "Procurement uses SAP Ariba." (d) "Developers may not use cloud AI tools without approval."
2. **[Concept, Medium]** Explain to a non-SAP colleague why a custom app should never `INSERT` directly into HANA tables behind S/4HANA, even if it has database credentials. Give three concrete failure scenarios.
3. **[Design, Medium]** Draw a system-landscape diagram for a hypothetical **supplier portal** that lets vendors see their purchase orders and upload delivery documents. Show where authentication happens, where data comes from, and which component talks to SAP.
4. **[Build, Medium]** Write a TypeScript function `buildODataQuery(entity, { filter, select, top, skip, orderby })` that returns a correctly encoded OData V2 query URL. Test it with filters containing spaces and quotes.
5. **[Design, Hard]** A plant manager wants a dashboard showing "machines down right now" and "today's output by shift". List the data sources you would need, the freshness requirement of each, and how you would show stale data honestly.
6. **[Professional, Easy]** Write the five questions you would ask your manager on day one, ordered by importance, and explain the order.

## Sources

Opened and read:

- Solar Industries India Ltd, *Integrated Annual Report 2025-26* (NSE filing): <https://nsearchives.nseindia.com/corporate/SOLARINDS_20072026212105_Integrated_AR_SIIL_2025-26_sd.pdf>
- Solar Industries India Ltd, *Annual Report 2023-24* (NSE filing): <https://nsearchives.nseindia.com/annual_reports/AR_24197_SOLARINDS_2023_2024_26062024185125.pdf>
- SAP MM Consultant – Solar Industries India Ltd. (job aggregator, 2017): <https://www.eqmagpro.com/sap-mm-consultant-solar-industries-india-ltd/>
- Lead – Ground Systems Software Engineering, Solar Industries India Limited (job aggregator, 2026): <https://freehire.me/jobs/lead-ground-systems-software-engineering-solar-industries-india-limited-npfk3fap>

Seen in search results but not opened (refused automated access):

- SAP customer stories (Ariba/Business Network; IBP): <https://www.sap.com/asset/dynamic/2025/09/de757a85-227f-0010-bca6-c68f7e60039b.html>, <https://www.sap.com/asset/dynamic/2026/03/0807e34e-447f-0010-bca6-c68f7e60039b.html>
- Recruiter profile listing a Full Stack Developer role: <https://www.naukri.com/recruiters/solarindustriesindialtd-3991492>
- Cyber Security Analyst (Nagpur) listing: <https://freehire.me/jobs/cyber-security-analyst-nagpur-solar-industries-india-y3sduvkx>
- SAP SD and Basis consultant listings: <https://learner.henryharvin.com/job/details/10040>, <https://www.eqmagpro.com/?p=76389>

<!-- SOLUTIONS -->

### Exercise 1 — Verified, reported or hypothesis?

- **(a) Verified.** The FY2025-26 annual report states that the company uses a customised SAP S/4HANA (p. 56), and the auditors' audit-trail note names the SAP HANA application and database (p. 242).
- **(b) Hypothesis, and an unsupported one.** No public source names the frontend framework. Writing "internal apps use Angular" in a plan would be fabrication. The correct statement is "frontend framework unknown; Angular, React and SAPUI5 are all plausible."
- **(c) Reported.** It appears in SAP customer-story search results that could not be opened. It is plausible because supplier-integration digitalisation is mentioned in the FY2023-24 report (p. 27), but it should not be quoted as fact without reading the source.
- **(d) Hypothesis with strong support.** The security programme (CISO, SOC, EDR, Zero Trust, ISO 27001 work) and the defence business make restrictions likely, but the actual policy must be read, not assumed.

### Exercise 2 — Why never write directly to HANA tables

A model explanation: "S/4HANA is not just tables. Every business transaction runs validation, number assignment, authorisation checks, follow-on postings and change logging in application code. Writing to the tables skips all of that." Three concrete failure scenarios:

1. **Broken accounting.** Inserting a goods-receipt row without the matching material and accounting documents leaves stock and the general ledger out of balance. Month-end closing fails and auditors flag it.
2. **No audit trail.** Direct table writes bypass SAP change documents. In a regulated company that must keep an edit log for accounting data, that is a compliance breach.
3. **Upgrade and support breakage.** Table structures are internal and can change between releases; SAP support and the system integrator may refuse to support a system with unsupported writes. Cached values and number ranges can also become inconsistent, creating duplicate document numbers.

The right approach is to call released APIs (OData, BAPIs) through the agreed integration layer, under a technical user with minimal authorisations.

### Exercise 3 — Supplier portal landscape (model answer)

```mermaid
flowchart LR
    V["Vendor user<br/>(browser)"] -->|"HTTPS"| WAF["Reverse proxy / WAF"]
    WAF --> SPA["Portal frontend (SPA)"]
    SPA -->|"OIDC login"| IDP["Identity provider<br/>(external users realm)"]
    SPA -->|"REST + access token"| BFF["Portal backend API"]
    BFF -->|"authorise: vendor can see only own POs"| BFF
    BFF -->|"read POs (OData) / post documents"| INT["Integration layer"]
    INT --> S4["SAP S/4HANA"]
    BFF --> DB["Portal database<br/>(uploads metadata, audit log)"]
    BFF --> OBJ["Object storage<br/>(virus-scanned uploads)"]
```

Key points a reviewer looks for: authentication of external users is separate from employee SSO; the backend (not the browser) talks to SAP; every query is filtered by the vendor's own supplier number taken from the token, never from a request parameter; uploads are scanned and stored outside the ERP with references; every action is audit-logged.

### Exercise 4 — OData query builder

```ts
type ODataOptions = { filter?: string; select?: string[]; top?: number; skip?: number; orderby?: string };

export function buildODataQuery(base: string, entity: string, o: ODataOptions = {}): string {
  const params: string[] = [];
  const add = (k: string, v: string) => params.push(`${k}=${encodeURIComponent(v)}`);
  if (o.filter) add('$filter', o.filter);
  if (o.select?.length) add('$select', o.select.join(','));
  if (o.orderby) add('$orderby', o.orderby);
  if (o.top !== undefined) add('$top', String(o.top));
  if (o.skip !== undefined) add('$skip', String(o.skip));
  add('$format', 'json');
  return `${base.replace(/\/$/, '')}/${entity}?${params.join('&')}`;
}

// String literals inside filters must escape single quotes by doubling them:
export const odataString = (s: string) => `'${s.replace(/'/g, "''")}'`;

// buildODataQuery('/sap/opu/odata/sap/API_X', 'A_Supplier', { filter: `SupplierName eq ${odataString("O'Brien & Sons")}`, top: 5 })
// -> /sap/opu/odata/sap/API_X/A_Supplier?$filter=SupplierName%20eq%20'O''Brien%20%26%20Sons'&$top=5&$format=json
```

Two details matter. First, only the values are URL-encoded (spaces become `%20`, `&` becomes `%26`); the `$filter=` names stay readable. Second, an OData string literal escapes a single quote by doubling it (`''`). Doing that for every user-supplied value also prevents filter injection, the OData equivalent of SQL injection.

### Exercise 5 — "Machines down now" and "output by shift"

| Data | Likely source | Freshness needed | Honest display |
|---|---|---|---|
| Machine state (running/stopped/fault) | IIoT gateway or historian via MQTT/OPC UA, or a status table fed by it | Seconds | Show "last update 12 s ago"; grey out a machine whose data is older than a threshold (for example 60 s) and label it "No data", never "Running" |
| Downtime reason codes | Operator entry in a shop-floor app, or PLC fault codes | Minutes | Show "unclassified" until an operator assigns a reason |
| Output counts per shift | PLC counters aggregated by the ingestion service; confirmed quantities in SAP production orders | Minutes for live counts; SAP confirmations may lag by hours | Label live counts "provisional" and SAP-confirmed totals "confirmed" |
| Shift calendar | MES, HR or plant configuration | Daily | Show which shift definition is in use |

The principle is to never let missing data look like good news: show the data's age, use a distinct "stale" state, and separate provisional from confirmed numbers.

### Exercise 6 — First questions for the manager (one good ordering)

1. "Which business processes and users does our team serve, and what does success look like for my first three months?" This defines everything else.
2. "Which applications will I work on first, and can someone walk me through their architecture?" This identifies the stack from real systems.
3. "How does work reach us, and what is the path from ticket to production (reviews, testing, approvals)?" This tells you how to deliver safely.
4. "What are the security and data-handling rules I must follow (tools, AI assistants, data classification, access)?" Breaking these is costly in a regulated company.
5. "Who should I go to for SAP, infrastructure and domain questions?" You need these people to unblock yourself.

The ordering moves from purpose, to systems, to process, to constraints, to people. Each answer makes the next question more precise.
