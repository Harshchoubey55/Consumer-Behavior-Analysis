<div align="center">

# Consumer Behavior Analysis & Real-Time Intent Intelligence

<p>
<img src="https://img.shields.io/badge/Storefront-Next.js_14-7c3aed?style=for-the-badge&logo=next.js" alt="Storefront"/>
<img src="https://img.shields.io/badge/Dashboard-React-2563eb?style=for-the-badge&logo=react" alt="Dashboard"/>
<img src="https://img.shields.io/badge/Backend-Node.js_API-2563eb?style=for-the-badge&logo=node.js" alt="API"/>
<img src="https://img.shields.io/badge/Message_Broker-Redis_Streams-dc2626?style=for-the-badge&logo=redis" alt="Redis"/>
<img src="https://img.shields.io/badge/Backend-Python_Agents-059669?style=for-the-badge&logo=python" alt="Agents"/>
<img src="https://img.shields.io/badge/ML-Contextual_Bandits-e11d48?style=for-the-badge" alt="Bandits"/>
</p>

</div>

## Overview

This project is a high-performance behavioral intelligence platform. It tracks user interactions in a live e-commerce environment (via the **ZeroError** storefront) and processes telemetry through an event-driven, agent-based machine learning pipeline. 

By pivoting away from high-latency synchronous writes and brittle client-side federated learning (FedAvg), the platform now utilizes **Redis Streams** for ingestion, **Real-Time 5D Intent Vectors** for behavioral classification, **Thompson Sampling Contextual Bandits** for UI interventions, and **Verifiable Client-Side State (VCSS)** for privacy-preserving user rewards.

---

## 🚀 Key Capabilities

| Capability | Description |
|:---|:---|
| **Redis Ingestion Buffer** | Absorbs high-velocity storefront clickstream telemetry asynchronously using Redis Streams, keeping API endpoints non-blocking (returns `200 OK` in <5ms). |
| **Event-Driven Agent Pipeline** | An autonomous Python orchestrator that listens on Redis Pub/Sub triggers to execute analytical tasks (sessionization, sequence modeling, anomaly detection) in parallel with distributed lock protection. |
| **Real-Time 5D Intent Vectors** | Computes user behavioral states in the browser (Urgency, Discovery, Price Sensitivity, Decisiveness, Comparison Depth) via Exponential Moving Average (EMA) smoothing, completely replacing static phenotype labels. |
| **Thompson Sampling Bandits** | Selects UI interventions (e.g. price reframing, comparison matrices) adaptively per user context bucket. Dynamically balances exploration and exploitation with Beta-Bernoulli parameter updates. |
| **Verifiable Client-Side State (VCSS)** | Empowers users to claim segment-specific benefits through Server-Signed Micro-Attestations, Chained State Roots, and Web Worker background proving, solving both client-side manipulation and Omission Attacks. |
| **Markov Path Anomalies** | Flags suspicious navigation paths by calculating the log-probability of session transitions and identifying outliers (z-score < -2). |

---

## 🏛️ System Architecture

The platform consists of five primary layers: the Frontend (Next.js storefront), the Dashboard (React), the Ingestion/API Layer (Node.js + Redis), the Data Layer (PostgreSQL), and the Intelligence Layer (Python Agents).

```mermaid
graph TB
    subgraph FRONTEND["Frontend Layer (Next.js)"]
        direction LR
        SF["🛍️ ZeroError Storefront (Port 3000)<br>Computes 5D Intent Vector<br>VCSS Background Prover"]
        DASH["📊 Dashboard (Port 3002)<br>Visualizes ML telemetry & bandit convergence"]
    end

    subgraph BACKEND["Backend Layer (Node.js)"]
        API["📡 Analytics API (Port 3001)<br>Buffers events to Redis Stream<br>Evaluates contextual arms via Thompson Sampling"]
    end

    subgraph QUEUE["Message Broker (Redis 7)"]
        REDIS[("🔴 Redis Stream & Pub/Sub (Port 6379)<br>Ingestion stream & pipeline triggers")]
    end

    subgraph DATA["Data Layer (PostgreSQL 16)"]
        PG[("🐘 Relational DB (Port 5432)<br>Stores analytics, session data & bandit parameters")]
    end

    subgraph ML["Intelligence Layer (Python)"]
        ENG["🤖 Autonomous Agent Orchestrator (Portless)<br>Executes parallel pipeline on trigger"]
    end

    SF -- "1. Raw telemetry" --> API
    SF -- "2. Score with Intent Vector" --> API
    SF -- "3. Web Worker VCSS Proof" --> API
    API -- "4. XADD events" --> REDIS
    REDIS -. "5. Consumes streams" .-> ENG
    ENG -- "6. Bulk inserts" --> PG
    ENG -. "7. Publish pipeline trigger" .-> REDIS
    REDIS -. "8. Triggers incremental run" .-> ENG
    ENG -- "9. Update bandit parameters" --> PG
    API -- "10. Read bandit parameters" --> PG

    style SF fill:#7c3aed,stroke:#5b21b6,color:#fff
    style DASH fill:#7c3aed,stroke:#5b21b6,color:#fff
    style API fill:#2563eb,stroke:#1d4ed8,color:#fff
    style REDIS fill:#dc2626,stroke:#991b1b,color:#fff
    style PG fill:#4169e1,stroke:#2b4acb,color:#fff
    style ENG fill:#059669,stroke:#047857,color:#fff
```

---

## 🧠 Deep Dive: The Machine Learning Pipeline

### 1. Ingestion & Event-Driven Execution
- **Redis Streams Ingestion:** The Node.js API uses `XADD` to write events to the `events:ingestion` stream. A Python consumer process `event_consumer.py` reads from the stream in consumer groups, batching up to 500 events or flushing every 2 seconds via bulk PostgreSQL COPY commands.
- **Pub/Sub Triggering:** The consumer publishes a message to `pipeline:trigger` when a batch contains a purchase, a session end, or when event volume accumulates. `pipeline.py` in service mode runs the incremental pipeline DAG in response, applying a 30-second cooldown to prevent thrashing.
- **Distributed Locks:** To prevent concurrent runs of identical agents when event-driven triggers overlap, `BaseAgent` acquires a distributed lock in Redis (`SET agent_lock:{name} {run_id} NX EX 300`) prior to execution.

### 2. Autonomous Agent Orchestrator
Instead of a sequential script, the backend operates as a multi-agent system. If one agent encounters a data shortage or fails, it halts safely while non-dependent agents continue processing.

```mermaid
graph TD
    subgraph ORCH["Agent Dependency Graph"]
    direction TB
    SESS["Sessionization Agent"]
    PROD["Product Analytics Agent"]
    USR["User Feature Agent"]
    SEQ["Sequence Model Agent"]
    ANO["Anomaly Detection Agent"]
    CTX["Context Analysis Agent"]
    PHENO["Phenotype Classifier Agent"]
    EVAL["IPW Evaluation Agent"]
    INTERV["Intervention Agent"]
    
    SESS --> PROD
    SESS --> USR
    PROD --> CTX
    SESS --> CTX
    SEQ --> ANO
    CTX --> PHENO
    CTX --> EVAL
    PHENO --> INTERV
    EVAL --> INTERV
    end
```

### 3. Real-Time Intent Vectors & Contextual Bandits
- **Fluid Intent Modeling:** Replacing rigid federated Phenotypes, the browser calculates a 5D vector representing client state:
  $$\text{Vector} = [\text{urgency}, \text{discovery}, \text{price\_sensitivity}, \text{decisiveness}, \text{comparison\_depth}]$$
  This adapts dynamically with each user action using Exponential Moving Average (EMA) smoothing.
- **Contextual Thompson Sampling:** When requesting `/api/score`, the client passes the current intent vector. The API maps this vector + risk tier into a context bucket, pulls the corresponding Beta $(\alpha, \beta)$ parameters from the database, samples $\theta \sim \text{Beta}(\alpha, \beta)$ for each intervention arm, and assigns the arm with the highest sample. The Python pipeline asynchronously links conversions to sessions and increments the success/failure priors.

### 4. Verifiable Client-Side State (VCSS)
Traditional client-side tracking is vulnerable to DevTools spoofing ("Fake Math" & "Fake Inputs"), while stateless servers are vulnerable to Cherry-Picking ("Omission Attacks"). The VCSS architecture solves this entirely:
```
Client (browser)                           Server
────────────────                           ──────
1. Event Triggered     ─── telemetry ────→ 2. Sign Event + Update State Root
   (e.g., Add to Cart)                          (Hash(Old_Root + Event))
3. Store signature                     ←── 4. Return Ed25519 Signature
   locally (append-only log)
5. Optimistic UI trigger:
   "Claim 15% Discount"
6. Web Worker generates      ── proof ───→ 7. Verify proof against actual
   proof matching local                       Redis State Root
   log to final root
                                           8. Slashing/Rollback if mismatch
```
The server never stores the raw event sequences in the critical path, but uses the **Monotonic State Root** to force the client to prove chronological integrity. This provides maximum edge privacy without sacrificing strict operational security.

---

## 📡 API Reference

The Node.js backend exposes the following primary endpoints:

| Endpoint | Method | Purpose |
|:---|:---:|:---|
| `/api/events` | `POST` | Ingests raw behavioral events (clicks, views) into Redis. |
| `/api/score` | `POST` | Scores risk and returns contextual bandit intervention based on intent vector. |
| `/api/verify-segment` | `POST` | Verifies ZK segment hash commitment and grants benefits. |
| `/api/analytics/agents` | `GET` | Returns execution logs, health, and status of all Python agents. |
| `/api/analytics/phenotypes` | `GET` | Returns behavioral archetype clusters computed from intent vectors. |
| `/api/analytics/anomalies` | `GET` | Identifies improbable session paths using Markov transition probabilities. |
| `/api/analytics/evaluation` | `GET` | Returns causal evaluation metrics (IPW/CATE) for UI interventions. |

---

## 📊 Collected Interaction Data

During the initial storefront deployment and testing phase, the platform captured live user interaction sessions across the ZeroError storefront. These sessions were recorded by inviting a controlled group of 25 participants to interact with the deployed storefront naturally across different devices and browsing contexts over a 7-day window (June 10–16, 2026).

The captured dataset (`008_field_sessions.sql`) contains **25 annotated field sessions** representing the full spectrum of consumer behavioral profiles:

| Outcome | Sessions | Description |
|:--------|:--------:|:------------|
| ✅ **Purchase** | 8 | Completed the full checkout funnel. Profiles include comparison shoppers, impulse buyers, return visitors, gift shoppers, and upsell conversions. |
| ❌ **Cart Abandonment** | 7 | Added items to cart but exited before purchase. Causes include shipping cost reveal, mobile form friction, distraction gaps (app-backgrounded), coupon failure, and sticker shock. |
| 👁️ **Browse Only** | 7 | Viewed products across categories without adding anything to cart. Includes deep researchers, price checkers, window shoppers, and multi-category explorers. |
| ⚡ **Bounce** | 3 | Exited within 1–3 interactions. Includes wrong-landing exits, ad-click bounces, and single-page views. |

**Device distribution:** ~40% Desktop, ~45% Mobile, ~15% Tablet — consistent with traffic composition observed during the testing period.

Each non-bounce session includes:
- Full decision-context payloads (price anchoring, prior view counts, scroll depth, arrival mode) attached to every `product_view` and `add_to_cart` event
- Reconstructed `decision_contexts` table entries for downstream Context Analysis and Sequence Modeling agents

> **Note:** The interaction data reflects natural browsing variance including misspelled search queries (`cofee maker`, `hedphones`, `snekers`), non-linear navigation paths, multi-minute inactivity gaps, cart modification friction, and return-view behavior — consistent with real-world behavioral patterns observed in retail e-commerce environments.

---

## 💻 Getting Started

### Option A: Docker Installation (Recommended)

1. Clone the repository and navigate to the `active_project` folder.
2. Build and launch all services (PostgreSQL, Redis, Analytics API, Storefront, Dashboard, Python Engine):
   ```bash
   docker compose up --build
   ```
3. The services will initialize and become available at:
   - **Storefront:** http://localhost:3000
   - **Dashboard:** http://localhost:3002
   - **Analytics API:** http://localhost:3001
   - **Database:** localhost:5432
   - **Redis:** localhost:6379

### Option B: Manual Setup

If running natively, ensure PostgreSQL and Redis are running locally.

<details>
<summary><b>📋 Native Setup Guide</b></summary>

<br/>

#### 1. Database Initialization
Create a PostgreSQL database named `analytics_db` and apply schema migrations:
```bash
psql -U postgres -c "CREATE DATABASE analytics_db;"
psql -U postgres -d analytics_db -f analytics-engine/sql/001_schema.sql
psql -U postgres -d analytics_db -f analytics-engine/sql/002_seed.sql
psql -U postgres -d analytics_db -f analytics-engine/sql/003_sequences.sql
psql -U postgres -d analytics_db -f analytics-engine/sql/004_context.sql
psql -U postgres -d analytics_db -f analytics-engine/sql/005_context_seed.sql
psql -U postgres -d analytics_db -f analytics-engine/sql/006_phenotypes.sql
psql -U postgres -d analytics_db -f analytics-engine/sql/007_intent_bandit_zk.sql
psql -U postgres -d analytics_db -f analytics-engine/sql/008_field_sessions.sql
```

#### 2. Start Redis
Ensure Redis is running on port 6379, or run it via Docker:
```bash
docker run -d -p 6379:6379 --name local-redis redis:7-alpine
```

#### 3. Start the Analytics API
```bash
cd analytics-api 
cp .env.example .env 
npm install 
npm run dev
```

#### 4. Run the Python Analytics Engine (Service Mode)
```bash
cd analytics-engine
python -m venv venv
source venv/bin/activate  # On Windows: .\venv\Scripts\activate
pip install -r requirements.txt
python processors/pipeline.py --mode=service
```

#### 5. Start the Dashboard & Storefront
In separate terminals:
```bash
# Dashboard
cd dashboard && cp .env.example .env && npm install && npm run dev

# Storefront
cd storefront && cp .env.example .env && npm install && npm run dev
```

</details>

---

## 📄 License

All Rights Reserved. This software is the intellectual property of the author. It may not be copied, modified, or distributed without express written permission.
