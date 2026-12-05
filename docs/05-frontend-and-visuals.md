# Frontend Views and Image Loader

This document defines the mobile-first user interface screens and the simple image loading card.

## 1. Mobile-First Layout and Core Screens

All screens use `100dvh` height, touch-friendly controls, and safe-area bottom padding on mobile phones.

1. **Auth View (`AuthView.tsx`)**:
   - Supports Sign In and Sign Up tabs.
   - Sign Up asks for display name, username, email, password, and **gender**.
2. **Persona Picker (`PersonaPicker.tsx`)**:
   - Opens as a full-screen sheet on mobile and a modal on desktop.
   - Shows India-based personas with portrait photos (`PersonaAvatar.tsx`), matched to user gender first.
   - Includes a **Show All** toggle and a **Random Pick** button.
   - Lets the user choose `Censored` or `Private` mode before starting.
3. **Chat Workspace (`ChatSidebar.tsx` + `ChatWindow.tsx`)**:
   - On mobile, `ChatSidebar` opens as a slide-over drawer from the header menu button.
   - On desktop (`md:` and up), `ChatSidebar` stays pinned on the left.
   - Composer lets the user switch between `Chat` and `Image` modes, pick any stored Chat or Image API config, pick image size, and toggle **Persona** enrichment for images.
4. **Context Binder Drawer (`ContextBinderDrawer.tsx`)**:
   - Slides open from the top bar of any chat thread.
   - Lets the user edit **Scenario**, add/remove **Pinned Facts**, and store **Reference Notes**.
5. **Admin Panel (`AdminPanel.tsx`)**:
   - Accessible only to users with `role = 'admin'`.
   - Tab 1: **AI API Configs** — create, edit, delete, test, and activate multiple Chat (`lmstudio`, `generic_chat`) and Image (`drawthings`, `generic_image`) configurations with size presets, custom JSON params, custom HTTP headers, and the persona image option.
   - Tab 2: **Tokens & Quotas** — inspect user token usage, adjust quotas, reset counters, and manage API access tokens.
   - Tab 3: **Users & Guardrails** — toggle user active state, switch roles, and test guardrail rules live.

## 2. Simple Image Loading Card (`ImageLoadingCard.tsx`)

While an image API generates an image, the chat stream shows `ImageLoadingCard`:
1. Polls `GET /api/chats/image-progress` every `750ms`.
2. If the backend returns a `previewDataUrl` from Draw Things, shows the real-time preview with CSS blur that decreases as progress rises.
3. If live preview is not supported or not ready, shows `/loading-image.gif`.
4. Overlays a simple progress bar and percentage (`0%` to `98%`) above the prompt label.
