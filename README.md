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

By pivoting away from high-latency synchronous writes and brittle client-side federated learning (FedAvg), the platform now utilizes **Redis Streams** for ingestion, **Real-Time 5D Intent Vectors** for behavioral classification, **Thompson Sampling Contextual Bandits** for UI interventions, and **Zero-Knowledge (ZK) Segment commitments** for privacy-preserving user rewards.

---

## 🚀 Key Capabilities

| Capability                      | Description                                                                                                                                                                                                          |
| :------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Redis Ingestion Buffer**      | Absorbs high-velocity storefront clickstream telemetry asynchronously using Redis Streams, keeping API endpoints non-blocking (returns `200 OK` in <5ms).                                                            |
| **Event-Driven Agent Pipeline** | An autonomous Python orchestrator that listens on Redis Pub/Sub triggers to execute analytical tasks (sessionization, sequence modeling, anomaly detection) in parallel with distributed lock protection.            |
| **Real-Time 5D Intent Vectors** | Computes user behavioral states in the browser (Urgency, Discovery, Price Sensitivity, Decisiveness, Comparison Depth) via Exponential Moving Average (EMA) smoothing, completely replacing static phenotype labels. |
| **Thompson Sampling Bandits**   | Selects UI interventions (e.g. price reframing, comparison matrices) adaptively per user context bucket. Dynamically balances exploration and exploitation with Beta-Bernoulli parameter updates.                    |
| **ZK Behavioral Segmentation**  | Empowers users to claim segment-specific benefits (discount codes, free shipping) by providing cryptographic SHA-256 hash commitments of local browsing history without revealing raw counters to the server.        |
| **Markov Path Anomalies**       | Flags suspicious navigation paths by calculating the log-probability of session transitions and identifying outliers (z-score < -2).                                                                                 |

---

## 🏛️ System Architecture

The platform consists of five primary layers: the Frontend (Next.js storefront), the Dashboard (React), the Ingestion/API Layer (Node.js + Redis), the Data Layer (PostgreSQL), and the Intelligence Layer (Python Agents).

```mermaid
graph TB
    subgraph FRONTEND["Frontend Layer (Next.js)"]
        direction LR
        SF["🛍️ ZeroError Storefront (Port 3000)<br>Computes 5D Intent Vector<br>Generates ZK hash commitments"]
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
    SF -- "3. Verify ZK Segment" --> API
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

### 4. Zero-Knowledge Segments

Users prove qualification for segments (like `power_browser` or `high_value` spender) using SHA-256 hash commitments.

```
Client (browser)                           Server
────────────────                           ──────
1. Track counters locally
   (views, spend, categories)
2. Check: totalViews >= 20
   AND categories >= 5?  ──── YES ────→
3. hash = SHA-256(counters + nonce          4. Validate hash format
   + segment_id)                            5. Check replay protection
4. POST /api/verify-segment                 6. Record verification
   { proof_hash, nonce, segment_id }        7. Grant benefit
                                    ←───── { benefit: "UNLOCK_CURATED_PICKS" }
```

The server never sees the underlying counts, ensuring full data privacy.

---

## 📡 API Reference

The Node.js backend exposes the following primary endpoints:

| Endpoint                    | Method | Purpose                                                                        |
| :-------------------------- | :----: | :----------------------------------------------------------------------------- |
| `/api/events`               | `POST` | Ingests raw behavioral events (clicks, views) into Redis.                      |
| `/api/score`                | `POST` | Scores risk and returns contextual bandit intervention based on intent vector. |
| `/api/verify-segment`       | `POST` | Verifies ZK segment hash commitment and grants benefits.                       |
| `/api/analytics/agents`     | `GET`  | Returns execution logs, health, and status of all Python agents.               |
| `/api/analytics/phenotypes` | `GET`  | Returns behavioral archetype clusters computed from intent vectors.            |
| `/api/analytics/anomalies`  | `GET`  | Identifies improbable session paths using Markov transition probabilities.     |
| `/api/analytics/evaluation` | `GET`  | Returns causal evaluation metrics (IPW/CATE) for UI interventions.             |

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
