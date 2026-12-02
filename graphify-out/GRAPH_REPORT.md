# Graph Report - Handwerkertermine  (2026-12-02)

## Corpus Check
- 106 files · ~56,099 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: .example 1, (none) 1, .css 1)

## Summary
- 680 nodes · 2305 edges · 17 communities (12 shown, 5 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 33 edges (avg confidence: 0.93)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `074cc58b`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- app/actions.ts
- context.ts
- stories/README.md
- requests.ts
- slots.ts
- helpers.ts
- compilerOptions
- package.json
- anfrage/page.tsx
- anfrage-karte.tsx
- phone.ts
- mail.ts
- loop-log.md
- layout.tsx
- AGENTS.md
- .claude/CLAUDE.md
- Projektregeln

## God Nodes (most connected - your core abstractions)
1. `Ctx` - 50 edges
2. `UserError` - 49 edges
3. `dayKey()` - 31 edges
4. `currentUser()` - 30 edges
5. `createRequest()` - 30 edges
6. `drizzle-orm` - 29 edges
7. `User` - 27 edges
8. `parseLocal()` - 27 edges
9. `users` - 27 edges
10. `ctx` - 23 edges

## Surprising Connections (you probably didn't know these)
- `Ausgangslage` --references--> `listRequests()`  [INFERRED]
  stories/04-handwerker-alltag-uebersicht.md → src/requests.ts
- `Ausgangslage` --references--> `notifyOther()`  [INFERRED]
  stories/05-alltagsdetails-und-robustheit.md → src/requests.ts
- `Regeln für die Arbeit mit Claude` --references--> `folgen()`  [INFERRED]
  stories/06-offene-klaerungen.md → e2e/helpers.ts
- `Storno & Kalender` --references--> `confirmation()`  [INFERRED]
  README.md → src/requests.ts
- `Noch nicht umgesetzt` --references--> `notifyExpiredAppeals()`  [INFERRED]
  README.md → src/requests.ts

## Import Cycles
- None detected.

## Communities (17 total, 5 thin omitted)

### Community 0 - "app/actions.ts"
Cohesion: 0.06
Nodes (73): csp, securityHeaders, next, activeUser(), Email, endAllSessions(), findByEmail(), Flash (+65 more)

### Community 1 - "context.ts"
Cohesion: 0.05
Nodes (83): drizzle-orm, vitest, mitEinspruch(), scoreAt(), t0, escape(), findCraftsmen(), fold() (+75 more)

### Community 2 - "stories/README.md"
Cohesion: 0.05
Nodes (34): Akzeptanzkriterien, Ausgangslage, Betroffene Bereiche, Story 01: Einstieg, Login & direkter Kontakt, User Story, Akzeptanzkriterien, Ausgangslage, Betroffene Bereiche (+26 more)

### Community 3 - "requests.ts"
Cohesion: 0.08
Nodes (53): sign(), assertBookable(), reasonFor(), RATINGS, UserError, validId(), blocker(), Fall (+45 more)

### Community 4 - "slots.ts"
Cohesion: 0.06
Nodes (76): blockAction(), deleteEntryAction(), entryAction(), field(), kal(), tagOf(), addMonths(), dynamic (+68 more)

### Community 5 - "helpers.ts"
Cohesion: 0.07
Nodes (34): Projekt-Lehren, errors, errors, browserErrors, browserErrors, errors, andereZeiten(), anfrageFormular() (+26 more)

### Community 6 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 7 - "package.json"
Cohesion: 0.06
Nodes (40): dependencies, drizzle-orm@^0.45.4, @libsql/client@^0.18.0, next@^16.4.6, nodemailer@^10.6.1, react@^19.3.1, react-dom@^19.3.1, zod@^4.6.7 (+32 more)

### Community 8 - "anfrage/page.tsx"
Cohesion: 0.11
Nodes (38): openFlash(), Anfrage(), dynamic, Antwort(), dynamic, metadata, ImagePicker(), shrinkAll() (+30 more)

### Community 9 - "anfrage-karte.tsx"
Cohesion: 0.06
Nodes (51): Auf dem Handy testen (GitHub Codespaces), Aufbau, Dringlichkeits-Scoring, Handwerkertermine, Noch nicht umgesetzt, Rabatte & Aufschläge (ohne Auftragspreise), Storno & Kalender, AnfrageKarte() (+43 more)

### Community 10 - "phone.ts"
Cohesion: 0.19
Nodes (16): activeCustomer(), codeHash(), confirmPhone(), forbidden(), hmac(), otherActive(), Pending, Phone (+8 more)

### Community 11 - "mail.ts"
Cohesion: 0.17
Nodes (13): dynamic, Postfach(), devMailbox, devMailboxEnabled, devPostfachEnabled, g, Mail, Send (+5 more)

## Knowledge Gaps
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Ctx` connect `context.ts` to `app/actions.ts`, `requests.ts`, `slots.ts`, `anfrage/page.tsx`, `anfrage-karte.tsx`, `phone.ts`, `Projektregeln`?**
  _High betweenness centrality (0.044) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `Ctx` (e.g. with `Projektregeln` and `Aufbau`) actually correct?**
  _`Ctx` has 2 INFERRED edges - model-reasoned connections that need verification._
- **Should `app/actions.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.0593505039193729 - nodes in this community are weakly interconnected._
- **Why does `drizzle-orm` connect `context.ts` to `app/actions.ts`, `requests.ts`, `slots.ts`, `package.json`, `anfrage-karte.tsx`, `phone.ts`?**
  _High betweenness centrality (0.042) - this node is a cross-community bridge._
- **Should `context.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.052645608423297345 - nodes in this community are weakly interconnected._
- **Should `stories/README.md` be split into smaller, more focused modules?**
  _Cohesion score 0.05365853658536585 - nodes in this community are weakly interconnected._
- **Should `requests.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.07704918032786885 - nodes in this community are weakly interconnected._