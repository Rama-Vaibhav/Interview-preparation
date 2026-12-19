# About This Handbook

> **Note:** this is a personal study edition. It was prepared from public sources and general industry knowledge. It is not affiliated with, endorsed by, or based on internal information from Solar Industries India Limited or any other company. Company-specific statements appear only in Chapter 1, where each is labelled as verified (with its public source), reported, or hypothesis.

## Who this book is for

This handbook is for an engineer who is about to start, or has just started, as a **Full Stack Developer in an enterprise or industrial organisation** and does not yet know the team's technology stack. It assumes you already have a computer science foundation: data structures and algorithms, operating systems, computer networks, database theory and computer architecture. It also assumes you have written code in C++, Python, SQL and JavaScript, and have seen React, MongoDB and AWS.

The book does **not** assume that academic knowledge is the same as professional skill. Knowing what a B-tree is differs from diagnosing a slow query in production at 2 a.m. Knowing TCP differs from explaining why a browser blocks a request with a CORS error. The aim is to turn what you know into what a team can rely on you to do.

## How the book is organised

| Part | What it covers |
|---|---|
| **0 · Orientation** | The company and the unknown stack (verified facts and hypotheses), a skills self-assessment, the minimum job-ready skill set, and a 26-week roadmap at 15 hours a week |
| **A · Programming foundations** | JavaScript in depth, asynchronous JavaScript, TypeScript, Java/C#/Python for enterprise work, and DSA for working engineers |
| **B · Frontend engineering** | HTML and accessibility, CSS and frameworks, React (fundamentals to architecture), Angular, and browser engineering |
| **C · Backend engineering** | Node.js, Express, NestJS, Spring Boot, ASP.NET Core, and backend architecture |
| **D · Data** | SQL internals, a SQL workbook, MongoDB/Redis/caching, and production database engineering |
| **E · APIs and integration** | HTTP and API design, authentication and authorisation, API testing and integration engineering |
| **F · Engineering practices** | Git and team workflows, testing, debugging and code quality, requirements and domain modelling |
| **G · DevOps and production** | Linux, Docker, Kubernetes, CI/CD, cloud platforms, production engineering and observability |
| **H · Security** | Application security engineering, from OWASP to Zero Trust |
| **I · Design and scale** | Object-oriented design and patterns, concurrency, messaging, system design, distributed systems, and a full case study |
| **J · Enterprise and industrial software** | ERP, MES, WMS, SCM, QMS and maintenance systems; workflows, audit trails, integration with legacy systems, IIoT and reporting |
| **K · AI integration** | LLM APIs, embeddings, retrieval-augmented generation and vector databases |
| **L · Projects** | Five guided projects, built step by step: employee management, inventory, workflow, production monitoring, and an enterprise capstone |
| **M · Professional practice** | From Jira ticket to production, and a guide to adapting quickly to whatever stack your team uses |
| **Appendices** | Solutions to every exercise, a self-assessment question bank, mock technical discussions, a rapid revision sheet, and the learning tracker with checklists |

## How to use it

1. **Follow the roadmap in Chapter 3**, not the page order. The book is ordered by subject; the roadmap orders it by priority for a new full stack developer.
2. **Study in the 70:20:10 ratio.** About 70% of your time goes to writing and running code, building, and debugging. About 20% goes to reading and understanding concepts. About 10% goes to revision and self-testing.
3. **Run every code example** rather than reading it. Change it, break it, and explain what happened.
4. **Do the exercises before opening the solutions** in Appendix A. A wrong attempt followed by the solution teaches more than reading the solution first.
5. **Track honestly.** A topic is complete only when you have demonstrated it: you solved its exercises without help, built something with it, or explained it clearly to someone else. Reading a chapter does not complete it. The tracker is in Appendix E.

## Conventions

**Priority badges** appear on section headings:

- <span class="pri p1">P1</span> **Essential.** Needed in the first months of almost any full stack role. Learn it deeply.
- <span class="pri p2">P2</span> **Important.** Commonly needed; learn it well enough to use it with documentation open.
- <span class="pri p3">P3</span> **Good to know.** Learn when the work requires it.

**Callout boxes** mark specific kinds of content:

> **Analogy:** a familiar comparison that makes an abstract idea concrete.

> **In the enterprise:** how the idea shows up in real company systems, especially in manufacturing and regulated industries.

> **Common mistake:** an error that beginners and experienced developers both make, with the fix.

> **Professional note:** what a senior engineer, reviewer or team lead expects from you.

> **Production failure:** a realistic incident, how it is diagnosed, and how it is prevented.

> **When not to use:** the limits of a technique, and where it adds complexity without benefit.

> **Security:** a security consequence of the topic.

**Recurring sections.** *Explain it* gives a model explanation in plain spoken words. *Discussion questions* are questions a senior colleague or interviewer would ask next. *Revision notes* summarise the chapter for quick review.

**Exercise labels** combine a type and a level. Types are **Concept** (explain or reason), **Build** (write code), **Debug** (find and fix a defect), **Design** (model or architect a solution) and **Professional** (communication, process and judgement). Levels are **Easy**, **Medium** and **Hard**. Solutions for every exercise are in Appendix A, grouped by chapter.

**Code.** Examples are written in the language the topic needs: mostly TypeScript and JavaScript, with Java, C#, Python, SQL, YAML and shell where appropriate. Snippets focus on the idea being taught and leave out unrelated boilerplate such as imports when they are obvious. When a snippet is deliberately wrong, it is labelled as such.

**Versions.** Tools change quickly. Version-specific statements describe the state of each tool at the end of 2026 and say so when it matters. Always confirm details against the official documentation for the version your team uses.

## Verified facts and hypotheses

The book follows one rule throughout, and you should follow it at work too: **separate what you know from what you assume.** When a statement about a specific company, product or version could be wrong, the text says how certain it is and how to check it. Never present a guess about a production system as a fact. Say "I believe X; let me confirm by checking Y" instead.
