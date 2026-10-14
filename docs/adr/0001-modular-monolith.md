# ADR-0001: Modular monolith on ECS/Fargate
Status: accepted. One Spring Boot service, package-per-domain, explicit interfaces and events between
domains. Split only when a domain needs independent scaling, fault isolation or ownership.
Consequence: single deployable, single DB; seams kept clean for later extraction (realtime, push).
