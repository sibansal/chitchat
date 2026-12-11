# Frontend Views and Image Loader

This document defines the multi-theme user interface (`WhatsApp Dark` and `Liquid Glass`), mobile-first screens, photo lightbox, and image loading card.

## 1. Multi-Theme UI System (`WhatsApp Dark` & `Liquid Glass`)

ChitChat renders every screen, sidebar, modal, drawer, chat bubble, and Admin Panel surface using one of two selectable themes driven by `html[data-theme]` in `src/index.css`:

1. **`whatsapp` (WhatsApp Dark Mode)**: Dark slate surfaces (`#0b141a`, `#111b21`, `#202c33`, `#2a3942`), WhatsApp green accents (`#005c4b`, `#00a884`), subtle doodle wallpaper (`.wa-wallpaper`), and corner bubble tails.
2. **`apple_liquid` (`Liquid Glass`)**: Spatial obsidian canvas with ambient light refractions, Apple HIG neutral frosted glass materials (`backdrop-filter: blur(...) saturate(...)`), specular hairline borders, continuous rounded bubbles with corner tails removed, and Apple HIG dark system colors (`#0a84ff`, `#64d2ff`, `#ffd60a`, `#ffffff`).
3. **Admin Default Theme on App Open**: Admins select `default_theme` (`whatsapp` or `apple_liquid`) in `AdminPanel.tsx` (`PUT /api/admin/settings`). `GET /api/auth/theme` applies this default on app open without showing a theme badge on the sign-in card.
4. **Per-User Theme Customization**: Users select `App Default`, `WhatsApp Dark`, or `Liquid Glass` inside `UserSettingsModal.tsx` (`PATCH /api/auth/profile` with `preferred_theme`).
5. **Custom App Branding**: Admins configure `app_name`, `app_tagline`, `app_logo_url`, and `app_favicon_url` via URL or image upload in `AdminPanel.tsx`. `App.tsx`, `AuthView.tsx`, `ChatSidebar.tsx`, `document.title`, and `<link rel="icon">` update immediately.

## 2. Layout and Core Screens

All screens, forms, inputs, cards, tabs, and modal dialogs use `100dvh` height where full-screen, theme-matched surface colors, and safe-area bottom padding on mobile phones.

1. **Auth View (`AuthView.tsx`)**:
   - Shows the configured app branding (`app_name`, `app_tagline`, and custom `app_logo_url` or default icon).
   - Supports Sign In and Sign Up tabs without demo login buttons.
   - Sign Up asks for display name, username, email, **age** (`13` to `120`), password, and **gender**, with a clear note that age and gender cannot be changed after signup (`PATCH /api/auth/profile` returns HTTP `403` on age or gender change).
2. **Persona Picker (`PersonaPicker.tsx`)**:
   - Opens as a full-screen contact sheet on mobile and a modal on desktop.
   - Shows India-based personas with circular portrait photos (`PersonaAvatar.tsx`), matched by gender (`man` -> women, `woman` -> men, `trans` -> men) plus custom user personas.
   - Prevents duplicate chats with the same AI (`POST /api/chats` returns the previous chat, and the picker redirects straight to it).
   - Includes a **Create** form for custom personalities, a **Show Anyone** toggle, a **Reset DP** action, and a **Random** button.
   - Shows `R-Rated (18+)` badges to adult users (`18+`) and hides all R-rated personalities from under-`18` users (also omitted from **Random** pick and chat lists for `<18` accounts).
   - Hides all `Private` and `18+` mode buttons from under-`18` users; lets `18+` users choose `Safe` (`censored`) or `Private` mode before starting (disabled when persona `age < 18`; shows a temporary-deletion confirmation note before entering `Private` mode).
3. **Chat Workspace (`ChatSidebar.tsx` + `ChatWindow.tsx` + `UserSettingsModal.tsx` + `PersonaProfileDrawer.tsx`)**:
   - On mobile, shows the full-screen WhatsApp chat list (`ChatSidebar.tsx`) with search, mode filters (`All`, `Safe`, and `Private` for `18+` users), and a floating green new-chat button.
   - Selecting a chat opens the full-screen `ChatWindow.tsx` with a mobile back arrow (`ArrowLeft`).
   - On desktop (`md:` and up), shows the classic two-pane WhatsApp Web split layout and lets the user hide and show the left sidebar.
   - Places token usage, image credit quotas, account details, theme customization (`App Default`, `WhatsApp Dark`, `Liquid Glass`), and the locked age and gender notice inside `UserSettingsModal.tsx`.
   - Opens `PersonaProfileDrawer.tsx` like WhatsApp Contact Info when the user clicks the AI DP (or name header), showing large DP, About/bio, personality traits, custom DP reset, and mode details.
   - Messages render on the dark doodle wallpaper (`.wa-wallpaper`) with bubble tails, timestamps, blue read ticks (`CheckCheck`), and one-by-one message deletion (`DELETE /api/chats/:id/messages/:messageId` with `ConfirmDialog.tsx`).
   - For under-`18` user accounts, the header hides `Private` and `18+` controls completely and keeps the thread in `Safe` mode. When either user or personality is under `18`, blocked text or photo requests show only a Safety Warning banner in chat (`warning` state) with no persona reply bubble.
   - Bottom composer provides a camera toggle to request a photo explicitly (without attaching recent chat context), and normal chat messages also detect photo requests automatically (with chat context) or via `[[PHOTO: ...]]`. Photo replies show one short single-line caption without repeating the prompt.
   - If Interactive Mode is off and the chat stays open and idle for `30` seconds with no active typing, `ChatWindow.tsx` triggers one natural idle self-reply via `POST /api/chats/:id/idle-ping`.
   - Any chat thread offers an **Interactive** header toggle (`PATCH /api/chats/:id` with `interactive_mode`). When enabled, `ChatWindow.tsx` skips auto replies during normal typing, triggers `5` second topic-driven conversation turns (5s to 25s), sends a `"still there?"` check-in after `30` seconds without user reply, sends `typing_too_long` nudges only after typing exceeds `15` seconds, and pauses on conversation stoppers (`by`, `bye`, `good night`, `ttyl`) until the user messages again.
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
   - Adapts across all tabs, cards, tables, forms, inputs, and buttons for both `WhatsApp Dark` and `Liquid Glass` themes.
   - Tab 1: **AI API Configs, Default Theme & App Branding** — set the global default theme on app open (`WhatsApp Dark` or `Liquid Glass`), customize app name, tagline, logo, and favicon, and create, edit, delete (with Yes/No confirmation), test, and activate multiple Chat and Image API configs with size presets, separate safe/private prompt appends and negative prompts, `Allow Persona`, `Keep Face Same`, `Apply Phi 1.618 Beauty Ratio`, custom JSON params, and custom HTTP headers.
   - Tab 2: **AI Personas (`AdminPersonasTab.tsx`)** — list existing personalities, click any card or edit button to update an existing personality (`PUT /api/admin/personas/:id`, including R-rated status), delete any personality (with Yes/No confirmation), fill the form using an optional prompt and Random Dice generator (Text Chat API + Image API), regenerate portrait photos, and save global personalities.
   - Tab 3: **Tokens & Quotas** — inspect user token usage, adjust quotas, reset counters, and manage API access tokens.
   - Tab 4: **Users & Guardrails** — toggle user active state, switch roles, and test guardrail rules live.
8. **Delete Confirmation (`ConfirmDialog.tsx`)**:
   - Uses themed dialog surfaces (`WhatsApp Dark` or `Liquid Glass`) and prompts the user with **Yes** or **No** before deleting any API config, custom persona prompt, pinned fact, single message, conversation, or API token.

## 3. Compact Image Loading Card (`ImageLoadingCard.tsx`)

While waiting for a photo, the chat stream shows a compact WhatsApp-style incoming bubble (`ImageLoadingCard`):
1. Polls `GET /api/chats/image-progress` every `450ms`.
2. If the backend returns a `previewDataUrl` with `isGrpc: true`, shows only a centered semi-transparent circular progress ring over the blurred live preview.
3. If the backend returns a `previewDataUrl` with `isGrpc: false` (HTTP), shows the blurred live preview with the progress bar and percentage pinned to the top of the image.
4. If live preview is not supported or not ready, shows a minimal compact WhatsApp bubble (`#202c33`, `#00a884`) with a single circular progress ring synced to `GET /api/chats/image-progress`, `Sending photo...`, percentage, and thin progress track, with no exposed prompt.
