# DomainChat — Multi-Domain AI Chatbot Platform

A full-stack Multi-Domain AI Chatbot Web Application with switchable domain-specialized AI assistants, pre-generation domain classification powered by the **Groq API** (with multi-key failover), **Socket.IO + NDJSON** real-time streaming, isolated per-assistant conversation histories, and an **Admin Console** for chatbot management and analytics.

---

## Key Features

* **Switchable Domain Assistants**: Users can switch between active AI assistants (**Programming**, **Healthcare**, **Finance**, **Education**, **Legal**, and custom admin-created domains) without mixing conversation histories or system prompts.
* **3-Way Domain Classification Gate**: Before generating any answer, both standard (`POST /api/messages/send`) and streaming (`POST /api/messages/stream` / Socket.IO `chat:send`) endpoints classify the user's question via Groq into:
  * `IN_DOMAIN` — Answers using the assistant's protected system prompt and chat-scoped history.
  * `OUT_OF_DOMAIN` — Returns a polite domain-specific refusal without calling the answer-generation model.
  * `AMBIGUOUS` — Prompts the user for clarification without calling the answer-generation model.
* **Prompt-Injection & Fail-Closed Protection**: Classifier outputs are strictly validated as JSON on the backend; invalid or unconfirmed outputs never fall back to unrestricted generation.
* **Real-Time Streaming (Socket.IO + NDJSON)**: Primary real-time streaming over **Socket.IO** (`chat:send`, `chat:start`, `chat:chunk`, `chat:done`, `chat:error`, `chat:stop`) with JWT handshake authentication, plus automatic HTTP **NDJSON** streaming (`POST /api/messages/stream`) fallback and `AbortController` cancellation so aborted partial responses are never saved as completed messages.
* **Admin Control Center (`/admin`)**:
  * Create, update, activate/deactivate, and soft-delete chatbots (preserving historical conversations).
  * Configure `name`, `slug`, `description`, `systemPrompt`, `allowedTopics`, `restrictedTopics`, and Groq model.
  * View platform KPIs, per-chatbot usage, classification breakdown, average response time, model usage, and user feedback ratings.
* **Responsive Next.js Frontend**: Landing page, login/registration, mobile slide-over chat history drawer, assistant selector, streaming chat UI, stop generation, copy, regenerate, rename/delete/clear chat, message helpfulness feedback, and light/dark mode.
* **Backward Compatibility**: Legacy chats without a `chatbotId` (`chatbotId: null`) remain accessible and functional.

---

## Tech Stack

* **Frontend (`frontend/`)**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, `socket.io-client`
* **Backend (`backend/`)**: Node.js, Express 5 (CommonJS), Mongoose 9, Socket.IO, JWT (`jsonwebtoken`), `bcryptjs`, Axios, Swagger UI
* **Database**: MongoDB
* **AI Runtime**: Groq API (`https://api.groq.com/openai/v1`, default model `openai/gpt-oss-20b`) with multi-key failover and dynamic accessible-model resolution

---

## Project Structure

```text
AIChatBot/
├── backend/
│   ├── config/
│   │   ├── db.js
│   │   └── swagger.js
│   ├── controllers/
│   │   ├── adminController.js
│   │   ├── authController.js
│   │   ├── chatbotController.js
│   │   ├── chatController.js
│   │   ├── feedbackController.js
│   │   ├── messageController.js
│   │   ├── modelController.js
│   │   ├── streamController.js
│   │   └── userController.js
│   ├── middleware/
│   │   ├── adminMiddleware.js
│   │   ├── authMiddleware.js
│   │   ├── errorMiddleware.js
│   │   ├── rateLimitMiddleware.js
│   │   └── validateMiddleware.js
│   ├── models/
│   │   ├── chat.js
│   │   ├── chatbot.js
│   │   ├── feedback.js
│   │   ├── message.js
│   │   ├── usageLog.js
│   │   ├── user.js
│   │   └── userSetting.js
│   ├── routes/
│   │   ├── adminRoutes.js
│   │   ├── authRoutes.js
│   │   ├── chatbotRoutes.js
│   │   ├── chatRoutes.js
│   │   ├── feedbackRoutes.js
│   │   ├── messageRoutes.js
│   │   ├── modelRoutes.js
│   │   ├── streamRoutes.js
│   │   └── userRoutes.js
│   ├── services/
│   │   ├── chatServices.js
│   │   ├── classificationService.js
│   │   ├── groqService.js
│   │   └── socketService.js
│   ├── utils/
│   │   ├── generateToken.js
│   │   └── seedChatbots.js
│   ├── package.json
│   └── server.js
└── frontend/
    ├── app/
    │   ├── admin/page.tsx
    │   ├── globals.css
    │   ├── layout.tsx
    │   └── page.tsx
    ├── components/
    │   ├── AdminDashboard.tsx
    │   ├── AuthScreen.tsx
    │   ├── ChatbotSelector.tsx
    │   ├── ChatSidebar.tsx
    │   ├── ChatWorkspace.tsx
    │   ├── LandingPage.tsx
    │   ├── MessageList.tsx
    │   └── ThemeProvider.tsx
    ├── lib/
    │   ├── api.ts
    │   ├── socket.ts
    │   └── types.ts
    └── package.json
```

---

## Prerequisites

1. **Node.js** (v20+ recommended)
2. **MongoDB** (local MongoDB or MongoDB Atlas with your IP whitelisted)
3. **Groq API Key(s)** from [Groq Console](https://console.groq.com/keys)

---

## Environment Configuration

### 1. Backend (`backend/.env`)

```env
DATABASR_URL=mongodb+srv://<username>:<password>@<cluster-url>/
PORT=5000
API_URL=http://localhost:5000
JWT_SECRET=<your-strong-jwt-secret>
JWT_EXPIRES_IN=7d
NODE_ENV=development

# Groq AI Configuration
GROQ_API_KEY=<your-primary-groq-api-key>
GROQ_API_KEYS=<optional-comma-separated-backup-groq-keys>
GROQ_MODEL=openai/gpt-oss-20b

# Admin Bootstrap
ADMIN_SETUP_KEY=<your-admin-setup-key>
```

### 2. Frontend (`frontend/.env.local`)

```env
NEXT_PUBLIC_API_URL=http://localhost:5000
```

---

## Installation & Running Locally

### 1. Start the Backend

```bash
cd backend
npm install
npm run dev
```

* API runs at `http://localhost:5000`
* Swagger docs run at `http://localhost:5000/api-docs`
* To seed the 5 default chatbots manually (requires at least one user in MongoDB):

```bash
npm run seed
```

> Default chatbots are also seeded automatically on startup or after first user registration if no chatbots exist yet.

### 2. Start the Frontend

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

### 3. Creating an Admin Account (No Manual DB Edit Needed)

You can create or promote an admin account in any of three ways:
1. **First User**: On an empty database, the very first user to register automatically receives `role: "admin"`.
2. **Admin Setup Key**: Set `ADMIN_SETUP_KEY` in `backend/.env` (or Render Environment Variables), click **"Have an admin setup key?"** on the Register screen, and enter the key.
3. **Environment Bootstrap**: Set `ADMIN_EMAIL` (and `ADMIN_PASSWORD` if creating a new account) in `backend/.env` so the server automatically promotes or creates that admin on startup.

Once signed in as an admin, open `/admin` → **Users** to promote or demote any other user directly from the UI.

---

## API Overview

| Area | Method & Endpoint | Description |
|---|---|---|
| **Auth** | `POST /api/auth/register` | Register a new user (min 8-char password) |
| | `POST /api/auth/login` | Login and receive JWT |
| | `GET /api/auth/me` | Get authenticated user profile & `selectedChatbotId` |
| **User Chatbots** | `GET /api/chatbots` | List active, non-deleted chatbots (`systemPrompt` omitted) |
| | `GET /api/chatbots/:id` | Get active chatbot details |
| | `PUT /api/chatbots/select/:id` | Switch active assistant for the logged-in user |
| **Admin Chatbots** | `POST /api/admin/chatbots` | Create a new chatbot (Admin only) |
| | `GET /api/admin/chatbots` | List all chatbots (Admin only) |
| | `GET /api/admin/chatbots/:id` | Get full chatbot config (Admin only) |
| | `PUT /api/admin/chatbots/:id` | Update chatbot fields (Admin only) |
| | `PATCH /api/admin/chatbots/:id/status` | Activate or deactivate a chatbot (Admin only) |
| | `DELETE /api/admin/chatbots/:id` | Soft delete a chatbot (Admin only) |
| **Admin Analytics** | `GET /api/admin/analytics` | Platform overview, domain/model usage, latency & ratings |
| | `GET /api/admin/users` | User list and conversation counts |
| **Chats** | `POST /api/chats` | Create a chat bound to an active `chatbotId` |
| | `GET /api/chats?chatbotId=<id\|legacy>` | List user chats (optionally filtered by domain or `legacy`) |
| | `GET /api/chats/:chatId` | Get chat details and messages |
| | `PATCH /api/chats/:chatId` | Rename a chat |
| | `DELETE /api/chats/:chatId` | Delete a chat and its messages |
| | `DELETE /api/chats/:chatId/messages` | Clear messages in a chat |
| **Messages & Stream** | `POST /api/messages/send` | Classify question and return AI response |
| | `POST /api/messages/stream` | Classify question and stream NDJSON response |
| | `POST /api/messages/regenerate` | Regenerate the latest assistant response |
| | `GET /api/messages/:chatId` | Paginated message history |
| **Feedback & Models** | `POST /api/feedback` | Rate an assistant message (`positive` / `negative`) |
| | `GET /api/feedback/chat/:chatId` | Fetch user feedback for a chat |
| | `GET /api/models` | List accessible Groq chat models |
| | `GET / PUT /api/users/settings` | Read or update user settings |
