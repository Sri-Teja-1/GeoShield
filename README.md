# GeoShield - Configurable Land-Use Monitoring System

GeoShield performs zero-shot classification of satellite imagery against class taxonomies that the user defines per request. It extends the GeoVision Labeler framework from a stateless, single-image inference pipeline into a stateful agent that retrieves prior analyses of the same location, adapts its strategy to the size of the class list, and degrades gracefully when confidence is low.

## Project Overview

### Background: GeoVision Labeler

[GeoVision Labeler](https://arxiv.org/abs/2505.24340) (GVL) is a strict zero-shot remote-sensing classification framework. Rather than training a classifier for a fixed label set, it decomposes the task across two models:

- A vision-language model (vLLM) looks at the image and produces a detailed natural-language description of what is visible - land cover, structures, vegetation, water, terrain.
- A separate text LLM reads only that description and assigns it to one of the candidate classes supplied at request time.

The decomposition is the interesting part. Visual grounding and semantic classification become independent concerns, so either model can be swapped without retraining the other. The intermediate description doubles as human-readable evidence, which makes the prediction auditable in a way an end-to-end classifier's logits are not. And because the class list only ever appears in a text prompt, arbitrary taxonomies work with no fine-tuning.

The framework also has clear limits, several of which the paper states directly:

- Each image is classified in isolation. There is no memory of previous analyses and no notion of geographic or temporal context across requests.
- Accuracy degrades as the candidate list grows. Enumerating 21 classes on UC Merced costs 11-19 percentage points, and the effect worsens at 45 classes on RESISC45. The paper proposes hierarchical clustering into coarser meta-classes as a mitigation.
- It is RGB only, and single-shot: a low-confidence answer is still returned as an answer.

### What GeoShield Adds

GeoShield keeps GVL's core and rebuilds everything around it.

Kept from GVL:

- The two-model split - vLLM describes, LLM classifies the description.
- Zero-shot operation against per-request class taxonomies, with no training step.
- Hierarchical clustering as the mitigation for large class lists.
- The description as the unit of evidence.

Added by GeoShield:

- **Agentic orchestration.** The pipeline is a LangGraph state graph with real conditional branching, parallel fan-out, and a bounded retry loop, rather than a linear script.
- **Parallel patch-level reasoning.** Large images are tiled and described concurrently, then merged by a synthesis pass that preserves spatial relationships ("buildings concentrated in the north-west, bare terrain across the remainder") instead of flattening them.
- **Retrieval-augmented temporal context.** Every classification is stored with its location and taxonomy. Later analyses of the same area retrieve those priors through a hybrid geospatial and semantic query, and the classifier sees them as reference material.
- **Confidence-gated degradation.** The classifier reports a 1-5 confidence inline. Medium confidence triggers a targeted re-examination of the image; very low confidence falls through to a local CLIP model. The system commits to the better of its attempts rather than the most recent one.
- **Two-stage classification under clustering.** When clustering is active the classifier picks a meta-class, then re-prompts within that group's members, so the answer returned is always one of the classes the user actually submitted.
- **A persistent, queryable archive.** Stored analyses are browsable on a map, filterable by confidence tier and class, and each retains the priors that informed it.

The framing shift is the point: GVL answers "what is in this image," while GeoShield answers "what is at this location, and what did it look like last time."

### Key Features

- Class taxonomies of 2 to 50 entries, defined per request, with optional per-class disambiguation hints.
- PNG, JPEG, and TIFF/GeoTIFF input up to 100 MB, including high-bit-depth and multi-band rasters.
- Automatic WGS84 coordinate extraction from geo-referenced GeoTIFFs, with a map-based picker as the fallback.
- Streaming analysis over Server-Sent Events; the report populates section by section as each stage completes.
- Geospatial archive with confidence-tier and class filters, and full per-analysis detail including the priors that informed it.
- Interpretable output throughout - the visual description, the classifier's reasoning, the retrieved priors, and the pipeline path taken are all surfaced, not just the label.

## High-Level Application Flow

```
   Browser (React + Vite)
        |
        |  multipart/form-data: image, lat/lon, class list, retrieval params
        v
   FastAPI  (CORS, rate limiting, bounded upload read)
        |
        |  builds the initial agent state, invokes the compiled graph
        v
   LangGraph agent  ---------->  Groq         (per-patch visual description)
        |                        Google AI    (synthesis and classification)
        |                        OpenAI       (description embedding)
        |                        local CLIP   (fallback path only)
        |
        +----------------------->  Qdrant     (retrieve priors, store analysis)
        +----------------------->  Object storage (image preview: local FS or R2)
        |
        |  Server-Sent Events: one stage_update per node, then a final complete
        v
   Report panel  (five sections, revealed progressively)
```

### Core Workflow

A single request proceeds as follows. Inputs are validated and hashed, and the image is normalized to 8-bit RGB, orientation-corrected, and either passed through whole or tiled into overlapping patches. The class list determines whether clustering runs. Each patch is described in parallel by the vision model, and the descriptions are synthesized into one coherent account of the scene. That description is embedded and used to retrieve prior analyses near the same coordinates with a compatible taxonomy. The classifier receives the description, the class list, and those priors, and returns a class with a confidence score and its reasoning. The confidence gate then decides whether to accept the result, re-examine the image with a targeted prompt, or fall back to CLIP. Finally the analysis is persisted (if confident enough) and formatted into the response.

## Getting Started

### Prerequisites

- Python 3.11, managed with [uv](https://docs.astral.sh/uv/)
- Node.js 20 or later, with npm
- Docker, for the local Qdrant instance
- API keys for Groq, Google AI Studio, and OpenAI

The CLIP fallback model runs locally on CPU and is downloaded from Hugging Face on first use (roughly 600 MB). No GPU is required anywhere in the stack.

### Installation

#### 1. Clone the Repository

```bash
git clone https://github.com/Sri-Teja-1/GeoShield.git
cd GeoShield
```

#### 2. Configure Environment Variables

Copy the template and fill in the three API keys:

```bash
cp .env.example .env
```

The defaults in `.env.example` cover local development. Model identifiers live in `backend/config.py` and can be overridden from `.env` if a provider retires a checkpoint.

For the frontend, create `frontend/.env.local`:

```
VITE_API_URL=http://localhost:8000
```

#### 3. Start Qdrant

```bash
docker run -d --name geoshield-qdrant \
  -p 6333:6333 -p 6334:6334 \
  -v qdrant_storage:/qdrant/storage \
  qdrant/qdrant
```

The `analyses` collection and its payload indexes are created automatically on backend startup.

#### 4. Backend Setup

```bash
cd backend
uv sync
```

#### 5. Frontend Setup

```bash
cd frontend
npm install
```

### Running the Application

Two processes, in separate terminals.

Backend, from `backend/`:

```bash
uv run uvicorn main:app --port 8000
```

Frontend, from `frontend/`:

```bash
npm run dev
```

The application is served at `http://localhost:5173` and the API at `http://localhost:8000`. Visit `/health` to confirm Qdrant connectivity and see which models the service is configured to use.

Note that Google AI Studio's free tier allows only 20 requests per day per model, and a single analysis consumes between one and four classifier calls. A free-tier key therefore supports roughly five to fifteen analyses per day; past that, classification fails and every request degrades to the CLIP fallback. Enabling billing on the Google AI Studio key is recommended for sustained use.

### Seeding Demo Data

`backend/seed.py` populates the archive from a local copy of the [SpaceNet 7](https://spacenet.ai/sn7-challenge/) multi-temporal dataset - the same imagery family GVL evaluates against. It samples random areas of interest, submits several monthly mosaics per area in chronological order, and passes each mosaic's capture month as the analysis timestamp, so the seeded archive contains genuine temporal retrieval chains.

```bash
cd backend
SPACENET_DIR="/path/to/SN7_buildings_train/train" uv run python seed.py --aois 4 --months 3
```

The script requires the API server to be running. Without the dataset it exits with a message rather than failing partway.

## Agent Design

### Pipeline Stages

The unbroken vertical line is the default path. Every conditional branch leaves
it to the left and rejoins.

```
                           START
                             |
                             v
                       +----------+
                       | validate | --> HTTP 400  (invalid input)
                       +----------+
                             |
                             v
                      +------------+
                      | preprocess | --> HTTP 400  (below 224 px)
                      +------------+
                             |
                             v
                    +----------------+
                    | decide_cluster |
                    +----------------+
                             |
     +---------+             |
     | cluster | <-----------+  10 or more classes
     +---------+             |
          |                  |
          +----------------->|
 +-------------------------->|
 |                           v
 |                 +------------------+
 |                 | describe_patches |
 |                 +------------------+
 |                           |
 |                           |  Send fan-out, 4 calls in flight
 |                           v
 |              +-----------------------+
 |              | describe_single_patch |
 |              +-----------------------+
 |                           |
 |                           v
 |                    +------------+
 |                    | synthesize |
 |                    +------------+
 |                           |
 |                           +----------->+  retry pass
 |                           |            |  (skips retrieval)
 |                           v            |
 |                      +----------+      |
 |                      | retrieve |      |
 |                      +----------+      |
 |                           |            |
 |                           |<-----------+
 |                           v
 |                      +----------+
 |                      | classify |
 |                      +----------+
 |                           |
 |  +---------------------+  |
 |  | retry_vllm_targeted | <+  confidence 2-3, not yet retried
 |  +---------------------+  |
 |            |              |
 +------------+              |
                             |
        +---------------+    |
        | clip_fallback | <--+  confidence 0-1
        +---------------+    |
                |            |
                +----------->|
                             |
                             v
                        +-------+
                        | store |
                        +-------+
                             |
                             v
                        +--------+
                        | format |
                        +--------+
                             |
                             v
                            END
```

After a retry has been used the gate tightens: confidence 3 or above stores,
anything lower falls through to CLIP. The retry is bounded at one attempt.

The nodes, in order:

- **validate** - checks the image decodes and is a supported format, that coordinates are in range, and that the class list is 2-50 entries with no duplicates. Computes a SHA-256 of the image bytes and a stable hash of the normalized class list. Failures here are fatal and surface as HTTP 400.
- **preprocess** - EXIF orientation correction, normalization to 8-bit RGB (including percentile contrast stretch for high-bit-depth rasters), and the tiling decision. Images at or below 1024px pass through whole; larger ones are tiled into 512px patches with 10% overlap. Anything below 224px is rejected.
- **decide_cluster** - pure routing on class-list length: no clustering for 2-9 classes, one level for 10-25, two for 26 and above.
- **cluster** - asks the LLM to partition the class list into coarser meta-classes, validates that the partition covers every class, and caches the result by taxonomy hash.
- **describe_patches / describe_single_patch** - fan-out via LangGraph's `Send` API, one worker per patch, capped at four concurrent vision calls. Individual patch failures are recorded and skipped rather than failing the request.
- **synthesize** - merges per-patch descriptions into a single account of the scene, labeled by grid position so spatial structure survives. Single-patch images skip the call entirely.
- **retrieve** - embeds the description and runs a hybrid Qdrant query: geospatial radius, taxonomy compatibility, confidence floor, and optional time window as filters, cosine similarity as the ranking.
- **classify** - structured-output call returning class, confidence, reasoning, alternatives, and an ambiguity reason. Runs a second refinement pass when clustering is active.
- **retry_vllm_targeted** - builds a disambiguation directive from the classifier's own stated alternatives and re-runs description with the vision model's reasoning mode enabled.
- **clip_fallback** - local CLIP image-to-text similarity against the original class labels, as the last resort.
- **store** - writes the image preview to object storage and, above the confidence floor, the analysis to Qdrant.
- **format** - assembles the user-facing response.

### Conditional Clustering and Two-Stage Classification

Asking one LLM to choose among 30 fine-grained classes dilutes the prompt and costs accuracy. GVL's answer is to cluster the taxonomy into a handful of coarse meta-classes and classify against those instead.

Applied naively, that breaks the product's contract. A user who submits twelve classes and receives back "vegetated land" - a category the model invented during clustering - did not get an answer to the question they asked.

GeoShield therefore classifies in two stages when clustering is active. The first call picks a meta-class from the generated set. The second re-prompts with the same description, restricted to that meta-class's original members, and returns one of them. Overall confidence is the lower of the two stages, since a confident grouping followed by an uncertain refinement is still an uncertain answer. The cost is one extra call, paid only when the taxonomy is large enough to need clustering, and the winning meta-class is surfaced separately so the grouping stays visible.

### Confidence Gating and Fallbacks

The classifier reports its own confidence on a 1-5 scale in the same structured call that produces the classification, along with the alternative classes it considered and why it was uncertain. Requesting those fields inline costs a few output tokens; obtaining them from a second "are you sure?" call would double latency and spend for information the first call already had.

That confidence drives a conditional edge:

- 4 or above - accept and store.
- 2 or 3, not yet retried - re-examine the image with a targeted prompt built from the alternatives and ambiguity reason the classifier itself named, then reclassify.
- 1 or below - skip further LLM work and fall through to CLIP.

After a retry the rule tightens: 3 or above stores, anything less falls to CLIP. The retry is bounded at one attempt.

Two details matter here. First, the retry prompt is specific - it tells the vision model which two classes to discriminate and what to look for - because a generic "look more carefully" instruction rarely resolves the original ambiguity. Second, the pre-retry result is snapshotted, and the pipeline commits whichever of the two attempts scored higher. Without that, a retry that lowered confidence would discard a result that was already good enough to store.

CLIP sits at the floor rather than in the retry chain deliberately. If the LLM path has already failed with rich context, more prompting is unlikely to help; CLIP's image-to-text similarity is an entirely different modality and therefore an independent signal.

### Retrieval Design

Retrieval is filter-then-rank, not pure semantic search. Metadata constraints - a geospatial radius around the query coordinates, a matching taxonomy hash, a confidence floor, and an optional time window - narrow the candidate pool first; cosine similarity over description embeddings ranks what survives. Pure semantic search would happily return a visually similar beach from another continent, which is not context.

If the query returns nothing, the filters relax progressively (time window first, then taxonomy match), and any relaxation applied is reported back so the widened search is visible rather than silent.

A retrieval system that feeds its own output back to itself needs guarding, and four mechanisms do that work:

- **A storage floor.** Only analyses at confidence 3 or above are persisted, so low-confidence guesses never become evidence. The same floor is applied again at query time as defense in depth.
- **Same-image exclusion.** Priors sharing the current image's hash are filtered out. Re-analyzing an image should not let the model's previous answer return as independent corroboration.
- **Temporal causality.** Priors must predate the analysis timestamp. This is a no-op for live imagery but essential when backfilling archival data, where a 2018 scene must not be informed by a 2020 one.
- **Idempotent writes.** Storing deduplicates on image and taxonomy hash, so repeated runs replace rather than accumulate near-identical vectors that would otherwise dominate their own retrieval neighborhood.

Retrieved priors enter the classifier prompt explicitly framed as reference material, not ground truth, and only the visual description is ever embedded. The model's own reasoning is stored for audit but deliberately kept out of the vector, so retrieval stays anchored to observed evidence rather than to prior interpretation.

### Why LangGraph?

The pipeline has genuine control flow: a branch on taxonomy size, a parallel fan-out over image patches, a three-way confidence gate, and a loop back through description on retry. Expressed as a hand-rolled script, that becomes nested conditionals and manual concurrency bookkeeping.

LangGraph provides the matching primitives directly - conditional edges that read state and return the next node, the `Send` API for dynamic fan-out, and typed state reducers so parallel workers append to shared lists without clobbering each other. Routing lives in edge functions rather than inside nodes, which keeps each node a pure state transformation and makes the topology readable in one file. The graph is compiled once at startup and reused across requests.

The graph is also inspectable, which the application exposes directly: the Architecture page renders the topology, and the streaming endpoint emits an event per node so the executing path is visible live.

## Project Structure

```
GeoShield/
├── ARCHITECTURE.md            Full system specification
├── DESIGN.md                  Frontend design system
├── backend/
│   ├── main.py                FastAPI entry point, lifespan startup
│   ├── config.py              Settings from environment
│   ├── seed.py                SpaceNet 7 archive seeding
│   ├── agent/
│   │   ├── graph.py           Topology and compilation
│   │   ├── state.py           AgentState TypedDict and reducers
│   │   ├── edges.py           Conditional edge functions
│   │   └── nodes/             One module per node
│   ├── api/
│   │   ├── routes/            analyze, history, analyses, health, imagery
│   │   ├── schemas.py         Request/response contract
│   │   └── middleware.py      CORS, rate limiting, error handling
│   ├── services/              qdrant, storage, embeddings, vllm, llm, clip, geotiff
│   └── models/types.py        Domain types
└── frontend/
    └── src/
        ├── pages/             Overview, Analysis, Archive, Architecture
        ├── components/        analysis, archive, architecture, layout, ui
        ├── hooks/             useAnalysis (SSE), useArchive
        ├── lib/api.ts         Typed API client
        └── types/api.ts       Mirrors the backend schemas
```

## Tech Stack

Frontend:

- React 18 with Vite and TypeScript
- Tailwind CSS with design tokens as CSS custom properties
- shadcn/ui primitives on Radix, copied into the project rather than imported
- react-leaflet with CartoDB dark tiles for the archive map and coordinate picker
- React Flow for the agent graph on the Architecture page

Backend:

- FastAPI on Uvicorn, async throughout
- LangGraph in-process, compiled once at startup
- Pydantic v2 for validation and serialization
- slowapi for per-IP rate limiting

Models:

- Vision-language: Qwen 3.6 27B via Groq, for patch description
- LLM: Gemini 2.5 Flash via Google AI Studio, for synthesis and structured classification
- Embeddings: OpenAI text-embedding-3-small, 1536 dimensions
- Fallback: CLIP ViT-B/32 running locally on CPU

Data:

- Qdrant for vectors and metadata, chosen for first-class geospatial filtering
- Cloudflare R2 in production and the local filesystem in development, behind one storage interface
- No relational database; Qdrant holds both the vectors and the structured payload

## API Endpoints (Summary)

Analysis:

- `POST /analyze` - multipart form; runs the pipeline and returns the complete result as JSON
- `POST /analyze/stream` - identical inputs; streams Server-Sent Events as each stage starts and completes, then a final payload

Archive:

- `GET /history` - stored analyses, newest first, with optional geo, confidence-tier, and class filters
- `GET /analyses/{analysis_id}` - full stored record including per-patch descriptions, pipeline metadata, and the priors retrieved at the time

Utility:

- `GET /health` - service status, Qdrant reachability, and the configured model identifiers
- `POST /imagery/geotiff-coords` - extracts the WGS84 center coordinate from an uploaded GeoTIFF

Both analyze endpoints accept `image`, `lat`, `lon`, and `class_list` (a JSON array or comma-separated string), plus optional `class_descriptions`, `retrieval_radius_km`, `retrieval_time_window_days`, and `timestamp`. Rate limiting applies to the analyze endpoints only.

## Troubleshooting

**`/health` reports `"qdrant": "unreachable"`**
The Qdrant container is not running. Start it with `docker start geoshield-qdrant`. The backend intentionally starts in a degraded state rather than crashing, so the API stays up and reports the problem.

**Classifications all return confidence 2 with `used_clip_fallback` set**
The Google AI Studio quota is exhausted - 20 requests per day per model on the free tier. The backend log will show `429 RESOURCE_EXHAUSTED`. Wait for the daily reset, switch models via `LLM_MODEL` in `.env` for one more day's allowance, or enable billing.

**First analysis hangs for a minute, then works**
CLIP is downloading from Hugging Face on first use. It is cached afterwards.

**`Address already in use` on port 8000 or 5173**
A previous server is still running. On Windows a terminated `uvicorn` can leave an orphaned `multiprocessing.spawn` child holding the port; find it with `Get-CimInstance Win32_Process -Filter "Name='python.exe'"` and stop that process directly.

**Uploaded GeoTIFF shows no thumbnail before analysis**
Browsers cannot decode TIFF. The file uploads and processes normally, and a JPEG preview is generated server-side and shown in the archive afterwards.

**Coordinates are not auto-filled from a GeoTIFF**
The file is not geo-referenced, or its CRS could not be resolved. Set the location manually with the coordinate picker.

## Notes

- The application is desktop-only by design and displays a notice below 1280px.
- There is no authentication in v1. The schema reserves a `user_id` field for multi-tenancy, and rate limiting is per-IP.
- Taxonomy compatibility for retrieval is exact-hash. Two class lists that differ by a single entry are treated as unrelated; partial-overlap matching is future work.
- Confidence is the classifier's self-report and is uncalibrated. It is used as a routing signal rather than a probability.
- Verification currently runs through `backend/test_pipeline.py` and `backend/test_branches.py`, which exercise the happy path and each conditional branch against live and mocked services. A unit-test suite over the pure routing logic is not yet in place.
- The system runs locally; a hosted deployment is pending. The rate limiter keys on the socket address and will need proxy-aware configuration when deployed behind a load balancer.

`ARCHITECTURE.md` holds the full system specification, including the node-by-node contract, the Qdrant payload schema, and the reasoning behind each decision. `DESIGN.md` covers the frontend design system.

## References

- [GeoVision Labeler: Zero-Shot Geospatial Classification with Vision and Language Models](https://arxiv.org/abs/2505.24340) - the framework this project extends
- [SpaceNet 7](https://spacenet.ai/sn7-challenge/) - multi-temporal satellite imagery used for demo seeding
- Map tiles by [CARTO](https://carto.com/attributions), data by [OpenStreetMap](https://www.openstreetmap.org/copyright)
