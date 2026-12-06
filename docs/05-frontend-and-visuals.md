# Frontend Views and Image Loader

This document defines the mobile-first user interface screens, photo lightbox, and image loading card.

## 1. WhatsApp Dark Mode Layout and Core Screens

All screens, forms, inputs, cards, tabs, and modal dialogs use `100dvh` height where full-screen, WhatsApp dark colors (`#0b141a`, `#111b21`, `#202c33`, `#2a3942`, `#005c4b`, `#00a884`, `#e9edef`, `#8696a0`), and safe-area bottom padding on mobile phones.

1. **Auth View (`AuthView.tsx`)**:
   - Shows the `Chitchat - I am all ears` branding.
   - Supports Sign In and Sign Up tabs without demo login buttons.
   - Sign Up asks for display name, username, email, password, and **gender**, with a clear note that gender cannot be changed after signup (`PATCH /api/auth/profile` returns HTTP `403` on gender change).
2. **Persona Picker (`PersonaPicker.tsx`)**:
   - Opens as a full-screen contact sheet on mobile and a modal on desktop.
   - Shows India-based personas with circular portrait photos (`PersonaAvatar.tsx`), matched by gender (`man` -> women, `woman` -> men, `trans` -> men) plus custom user personas.
   - Prevents duplicate chats with the same AI (`POST /api/chats` returns the previous chat, and the picker redirects straight to it).
   - Includes a **Create** form for custom personalities, a **Show Anyone** toggle, a **Reset DP** action, and a **Random** button.
   - Lets the user choose `Safe` (`censored`) or `Private` mode before starting (disabled when persona `age < 18`; shows a temporary-deletion confirmation note before entering `Private` mode).
3. **Chat Workspace (`ChatSidebar.tsx` + `ChatWindow.tsx` + `UserSettingsModal.tsx` + `PersonaProfileDrawer.tsx`)**:
   - On mobile, shows the full-screen WhatsApp chat list (`ChatSidebar.tsx`) with search, mode filters (`All`, `Safe`, `Private`), and a floating green new-chat button.
   - Selecting a chat opens the full-screen `ChatWindow.tsx` with a mobile back arrow (`ArrowLeft`).
   - On desktop (`md:` and up), shows the classic two-pane WhatsApp Web split layout and lets the user hide and show the left sidebar.
   - Places token usage, image credit quotas, account details, and the locked gender note inside `UserSettingsModal.tsx`.
   - Opens `PersonaProfileDrawer.tsx` like WhatsApp Contact Info when the user clicks the AI DP (or name header), showing large DP, About/bio, personality traits, custom DP reset, and mode details.
   - Messages render on the dark doodle wallpaper (`.wa-wallpaper`) with bubble tails, timestamps, blue read ticks (`CheckCheck`), and one-by-one message deletion (`DELETE /api/chats/:id/messages/:messageId` with `ConfirmDialog.tsx`).
   - For under-`18` personalities, blocked text or photo requests show only a Safety Warning banner in chat (`warning` state) with no persona reply bubble.
   - Bottom composer provides a camera toggle to request a photo explicitly (without attaching recent chat context), and normal chat messages also detect photo requests automatically (with chat context) or via `[[PHOTO: ...]]`. Photo replies show one short single-line caption without repeating the prompt.
   - If the chat stays open and idle for `30` seconds with no active typing, `ChatWindow.tsx` triggers one natural idle self-reply via `POST /api/chats/:id/idle-ping`.
   - Clicking any received photo opens `ImageLightbox`.
4. **Photo Lightbox (`ImageLightbox.tsx`)**:
   - Opens full-screen when the user clicks a photo in chat.
   - Supports zoom in/out (`100%` to `400%`), click-to-zoom, mouse wheel zoom, drag-to-pan, **Use as DP**, and download.
5. **Per-User Browser DP Cache (`dpCache.ts`)**:
   - Keeps default persona avatar photos on the server.
   - Automatically saves a user's first generated photo for a persona into browser `localStorage` as that user's DP for that persona.
6. **Context Binder Drawer (`ContextBinderDrawer.tsx`)**:
   - Slides open from the top bar of any chat thread.
   - Lets the user edit **Scenario**, add/remove **Pinned Facts**, and store **Reference Notes**.
7. **Admin Panel (`AdminPanel.tsx`)**:
   - Accessible only to users with `role = 'admin'`.
   - Uses the WhatsApp Dark Mode palette (`#0b141a`, `#111b21`, `#202c33`, `#2a3942`, `#00a884`, `#005c4b`, `#e9edef`, `#8696a0`) across all tabs, cards, tables, forms, inputs, and buttons.
   - Tab 1: **AI API Configs** — create, edit, delete (with Yes/No confirmation), test, and activate multiple Chat (`lmstudio`, `generic_chat`) and Image (`drawthings`, `generic_image`) configs with size presets, separate safe/private prompt appends and negative prompts, `Allow Persona`, `Keep Face Same`, `Apply Phi 1.618 Beauty Ratio`, custom JSON params, and custom HTTP headers.
   - Tab 2: **AI Personas (`AdminPersonasTab.tsx`)** — list existing personalities, delete any personality (with Yes/No confirmation), fill the form using an optional prompt and Random Dice generator (Text Chat API + Image API), regenerate portrait photos, and save new global personalities.
   - Tab 3: **Tokens & Quotas** — inspect user token usage, adjust quotas, reset counters, and manage API access tokens.
   - Tab 4: **Users & Guardrails** — toggle user active state, switch roles, and test guardrail rules live.
8. **Delete Confirmation (`ConfirmDialog.tsx`)**:
   - Uses WhatsApp Dark Mode dialog surfaces (`#202c33`, `#2a3942`, `#e9edef`) and prompts the user with **Yes** or **No** before deleting any API config, custom persona prompt, pinned fact, single message, conversation, or API token.

## 2. Compact Image Loading Card (`ImageLoadingCard.tsx`)

While waiting for a photo, the chat stream shows a compact WhatsApp-style incoming bubble (`ImageLoadingCard`):
1. Polls `GET /api/chats/image-progress` every `450ms`.
2. If the backend returns a `previewDataUrl` with `isGrpc: true`, shows only a centered semi-transparent circular progress ring over the blurred live preview.
3. If the backend returns a `previewDataUrl` with `isGrpc: false` (HTTP), shows the blurred live preview with the progress bar and percentage pinned to the top of the image.
4. If live preview is not supported or not ready, shows a minimal compact WhatsApp bubble (`#202c33`, `#00a884`) with a single circular progress ring synced to `GET /api/chats/image-progress`, `Sending photo...`, percentage, and thin progress track, with no exposed prompt.
