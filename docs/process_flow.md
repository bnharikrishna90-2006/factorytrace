# FactoryTrace — End-to-End Process Flow

From failed device test event to human-approved, closed root-cause ticket.

```mermaid
flowchart TD
    A["Device Tested at Station (ATE)"] --> B["Simulator / Producer (Kafka KRaft, key=serial_no)"]
    B --> C["Consumer: Schema Validation & HMAC-SHA256 Operator Hash"]
    C -- "Malformed / Invalid" --> D["Dead-Letter Topic (factory.test-results.dlq)"]
    C -- "Valid Event" --> E["Archive Raw Batch to SeaweedFS / S3 (HMAC-safe)"]
    E --> F["Idempotent UPSERT to PostgreSQL (PK = event_id)"]
    F --> G["Commit Kafka Offset (Only After Persist)"]
    G --> H["Metrics & Alerts (Grafana + Web Studio)"]
    H -- "Failure Rate Spike > Threshold" --> I["Open Ticket (status = OPEN)"]
    I --> J["AI RCA Agent (Untrusted Ticket Isolation)"]
    J --> K["MCP Server (Read-Only DB Role + Audit Log)"]
    K --> L["Gather Evidence: Device History, Failure Rate, Batch Matrix, Tickets"]
    L --> M["Rank Hypotheses + Save Draft via save_rca_draft"]
    M --> N{"Human Review (RBAC: Engineer / Analyst)"}
    N -- "Reject + Feedback" --> J
    N -- "Approve" --> O["Dual Comms: Factory Manager Note + Engineer Brief"]
    O --> P["Mitigation Executed & Ticket Closed (Audit Logged)"]
```

## Crash-Safety Invariant

```mermaid
sequenceDiagram
    participant K as Kafka KRaft
    participant C as Consumer
    participant S as SeaweedFS / S3
    participant DB as PostgreSQL
    K->>C: Poll batch (offsets 100..199)
    C->>C: Validate & HMAC-hash operator_ref
    C->>S: Write raw JSONL batch (HMAC-only)
    S-->>C: 200 OK (etag confirmed)
    C->>DB: INSERT ... ON CONFLICT (event_id) DO NOTHING
    DB-->>C: Transaction committed
    Note over C,K: Crash before next line replays safely — event_id prevents duplicates
    C->>K: Manual commit offset = 200
```
