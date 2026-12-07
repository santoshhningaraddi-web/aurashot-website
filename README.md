# AuraShot — Smart Event Photo-Sharing & Live DSLR Delivery Platform

AuraShot is a full-stack commercial event photography platform inspired by modern event photo-delivery platforms such as PhotoDelivery.in. It connects **DSLR cameras directly to live event galleries** through a modular laptop upload agent, provides **consent-based AI face recognition** so guests can find their personal photos from a single selfie, generates **printable event QR posters**, and enables **one-tap WhatsApp sharing** and **bulk ZIP downloads**.

---

## Architecture & Folder Structure

```text
.
├── backend/                  # Node.js + Express + MongoDB + Socket.IO REST & Real-time API
│   ├── src/
│   │   ├── config/           # Environment & MongoDB connection (Atlas / local / memory-server)
│   │   ├── controllers/      # Auth, Events, Photos, Guest AI Face Match, DSLR Agent, Admin, Media
│   │   ├── middleware/       # JWT + Agent Auth, RBAC, Multer + Magic-Bytes validation, Rate Limiters
│   │   ├── models/           # User, Event, Photo, GuestFaceProfile, AgentDevice, ActivityLog
│   │   ├── routes/           # REST API routes
│   │   ├── services/
│   │   │   ├── ai/           # Client communicating with ai-service microservice
│   │   │   ├── storage/      # Modular Storage: Local HMAC-Signed Storage & Cloudinary
│   │   │   └── photoPipeline.js # EXIF extraction, Sharp thumbnailing, SHA-256 deduplication, AI trigger
│   │   ├── sockets/          # Socket.IO real-time DSLR telemetry & live gallery push
│   │   └── utils/            # JWT/HMAC tokens, Activity logger, Demo Seeder
│   └── tests/                # Vitest + Supertest end-to-end integration tests
├── ai-service/               # Isolated AI Face Recognition Microservice (128-D neural face embeddings)
│   ├── src/
│   │   ├── faceEngine.js     # Sharp tensor decoding + SSD MobileNetV1 + FaceLandmark68 + FaceRecognitionNet
│   │   └── server.js         # Internal secret-protected Express microservice
│   └── tests/                # Face engine unit tests
├── dslr-agent/               # Modular Local Laptop DSLR Upload Agent (CLI + Camera Adapters)
│   └── src/
│       ├── adapters/         # BaseCameraAdapter, TetherFolderAdapter, DigiCamControlAdapter, GPhoto2Adapter, SimulatedCameraAdapter
│       ├── utils/            # Persistent SHA-256 deduplication queue & retry logic
│       ├── agent.js          # Handshake, Socket.IO progress/heartbeat, multipart upload
│       └── index.js          # CLI entrypoint
└── frontend/                 # React 18 + Vite + Tailwind CSS + Recharts + Socket.IO Client
    └── src/
        ├── api/              # Axios client + Socket.IO helper
        ├── components/       # Navbar, Lightbox, QR Poster Modal, Live DSLR Agent Panel, ProtectedRoute
        ├── context/          # AuthContext (JWT persistence)
        └── pages/            # LandingPage, AuthPage, EventGalleryPage, PhotographerDashboard, AdminDashboard, AccountSettingsPage
```

---

## Key Features Implemented

### 1. Three Role-Based Portals
- **Admin (`/admin`)**: Platform analytics & interactive Recharts graphs (14-day DSLR vs Web delivery velocity, category breakdown), event-wise photo & storage statistics, user/photographer account provisioning & suspension, role updates, all-events & all-photos moderation, and live AI service health check.
- **Photographer (`/studio`)**: Create & manage events, upload cover images, set privacy (`public_link` or `pin_protected`) and gallery visibility (`full_gallery` or `ai_matched_only`), drag-and-drop manual batch uploads, live DSLR Agent pairing & WebSocket transfer monitor, and branded QR Poster generation (PNG/SVG/Print).
- **Guest (`/e/:slug`)**: Access via QR code or event link (+ PIN prompt if protected), Masonry & Grid layout toggle, album & camera source filters, full-screen Lightbox with EXIF telemetry, multi-select bulk ZIP download, WhatsApp sharing, and **Consent-First Private AI Selfie Matching**.

### 2. Modular DSLR Automatic Upload Workflow
Because standard web browsers cannot directly control USB PTP/MTP DSLR cameras across vendors, AuraShot ships a dedicated **Local Laptop DSLR Upload Agent (`dslr-agent/`)** with pluggable camera adapters:
1. **`tether-folder`** *(Canon EOS Utility, Nikon NX Tether, Sony Imaging Edge, Fujifilm X Acquire, Lightroom Tethered Capture)*: Watches the tether output directory with write-stabilization so partial files are never uploaded early, extracts EXIF metadata, deduplicates via SHA-256, and streams directly to the event gallery.
2. **`digicamcontrol`**: Connects to Windows **digiCamControl** local WebServer (`http://127.0.0.1:5513`) for USB camera detection while watching its session folder.
3. **`gphoto2`**: Integrates with `libgphoto2` (`gphoto2 --capture-tethered`) on Linux, macOS, and WSL2.
4. **`simulator`**: Generates realistic DSLR test frames on an interval (`--simulate`) to verify live camera-to-gallery delivery without physical hardware.

### 3. Privacy-First AI Face Recognition (`ai-service/`)
- Runs as a separate microservice secured by `x-ai-secret`.
- Extracts 128-D neural face embeddings (`@vladmandic/face-api` + `@tensorflow/tfjs` + `sharp`).
- Requires **explicit guest consent** before processing a selfie.
- Stores `GuestFaceProfile` isolated strictly per `(eventId, userId)` — one guest can never query or view another guest's selfie, embedding, or private gallery.
- Includes one-click **Delete My Face Data** (permanent erasure of selfie image + vector profile).

### 4. Security & Storage
- Passwords hashed with `bcryptjs` (12 salt rounds); JWT authentication; rate limiting on auth, uploads, and AI matching.
- Uploaded files verified via MIME type **and** binary magic-byte inspection (`JPEG`, `PNG`, `WEBP`).
- **Storage Adapters**:
  - **Local Signed Storage (`STORAGE_PROVIDER=local`)**: Stores files in a non-public private directory (`backend/storage/private`) and serves assets strictly via **HMAC-SHA256 expiring signed URLs** (`/api/media/access`).
  - **Cloudinary (`STORAGE_PROVIDER=cloudinary`)**: Authenticated signed delivery URLs when Cloudinary credentials are configured.

---

## Local Setup Instructions

### Prerequisites
- **Node.js v20+** (tested on Node v24)
- **MongoDB** (local `mongod` or MongoDB Atlas URI — or set `USE_MEMORY_DB=true` in `backend/.env` for instant zero-config local evaluation with auto-seeded demo data!)

### 1. Install Dependencies
```bash
npm run install:all
```

### 2. Configure Environment Variables
Copy the `.env.example` files in each package:
```bash
cp backend/.env.example backend/.env
cp ai-service/.env.example ai-service/.env
cp frontend/.env.example frontend/.env
```
- In `backend/.env`:
  - Set `MONGODB_URI` to your MongoDB Atlas or local MongoDB connection string, **OR** set `USE_MEMORY_DB=true` for an instant in-memory MongoDB with pre-seeded demo users, events, and photos.
  - Set `JWT_SECRET` and `MEDIA_SIGNING_SECRET` to strong random secrets in production.
  - Optional Cloudinary: set `STORAGE_PROVIDER=cloudinary` along with `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`.

### 3. Seed Demo Data (when using persistent MongoDB)
```bash
npm --prefix backend run seed
```
Demo accounts created automatically:
| Role | Email | Password |
| :--- | :--- | :--- |
| **Admin** | `admin@aurashot.in` | `Admin@1234` |
| **Photographer** | `photographer@aurashot.in` | `Photo@1234` |
| **Guest** | `guest@aurashot.in` | `Guest@1234` |

### 4. Start All Services (3 terminals)
1. **AI Face Recognition Service** (`http://localhost:5001`):
   ```bash
   npm run dev:ai
   ```
2. **Backend API & Socket.IO Server** (`http://localhost:5000`):
   ```bash
   npm run dev:backend
   ```
   *(Or for zero-setup in-memory MongoDB: `npm --prefix backend run dev:memory`)*
3. **Frontend React App** (`http://localhost:5173`):
   ```bash
   npm run dev:frontend
   ```

### 5. Connect the Local DSLR Upload Agent
1. Sign in as a **Photographer** at `http://localhost:5173/studio`.
2. Open an event and select the **DSLR Live Agent** tab.
3. Pair a station (e.g., `tether-folder`, `digicamcontrol`, `gphoto2`, or `simulator`) and copy the generated CLI command or download the JSON config.
4. Run inside `dslr-agent/`:
   ```bash
   # Using tethered folder (Canon EOS Utility / Nikon NX Tether / Sony Imaging Edge)
   node src/index.js --url http://localhost:5000 --token YOUR_AGENT_TOKEN --adapter tether-folder --watch ./tether-inbox

   # Or test immediately with the built-in DSLR simulator:
   node src/index.js --url http://localhost:5000 --token YOUR_AGENT_TOKEN --simulate --interval 6000
   ```

---

## Running Automated Tests

```bash
# Backend API, Security, QR, ZIP, DSLR Agent & Privacy Integration Tests
npm --prefix backend test

# AI Face Recognition Engine Unit Tests
npm --prefix ai-service test

# Frontend Production Bundle Build Check
npm --prefix frontend run build
```
