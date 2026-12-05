# ChitChat Reference Documentation

This folder holds the reference documents for future AI developers and human maintainers.
All documents in this folder follow the **ASD-STE100** (Simplified Technical English) specification.

## Document Index

1. [terminology.md](./terminology.md) - Approved technical nouns, technical verbs, and word rules.
2. [00-project-plan.md](./00-project-plan.md) - Project plan, feature requirements, and task checklist.
3. [01-architecture.md](./01-architecture.md) - System architecture, folder layout, and request flow.
4. [02-database-schema.md](./02-database-schema.md) - PostgreSQL tables, columns, and seed scripts.
5. [03-api-integrations.md](./03-api-integrations.md) - Chat and Image API configuration specifications (`lmstudio`, `generic_chat`, `drawthings`, `generic_image`).
6. [04-guardrails-and-personas.md](./04-guardrails-and-personas.md) - Guardrail rules, gender-based playful replies, and persona catalog.
7. [05-frontend-and-visuals.md](./05-frontend-and-visuals.md) - WhatsApp Dark Mode screens, forms, image loader, and Admin Panel.
8. [06-runbook-and-testing.md](./06-runbook-and-testing.md) - Setup steps, run commands, safe container rebuilds, and test instructions.

## ASD-STE100 Rules for Contributors

Follow these rules when you add or change documents in `docs/`:

1. Write procedural sentences with 20 words or fewer.
2. Write descriptive sentences with 25 words or fewer.
3. Use active voice and imperative mood for instructions.
4. Put one instruction in each sentence.
5. Put conditional clauses (`If ...`) at the start of the sentence.
6. Use one approved word for one meaning.
7. Do not use long noun strings; link nouns with prepositions (`of`, `for`, `in`, `to`).
8. Do not use banned synonyms (`utilize`, `commence`, `modify`, `verify`, `display`, `terminate`).
9. Avoid present participles (`-ing` words) unless they are part of an approved technical term.
