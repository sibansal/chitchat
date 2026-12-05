# Frontend Views and Image Loader

This document defines the mobile-first user interface screens, photo lightbox, and image loading card.

## 1. Mobile-First Layout and Core Screens

All screens use `100dvh` height, touch-friendly controls, and safe-area bottom padding on mobile phones.

1. **Auth View (`AuthView.tsx`)**:
   - Shows the `Chitchat - I am all ears` branding.
   - Supports Sign In and Sign Up tabs without demo login buttons.
   - Sign Up asks for display name, username, email, password, and **gender**.
2. **Persona Picker (`PersonaPicker.tsx`)**:
   - Opens as a full-screen sheet on mobile and a modal on desktop.
   - Shows India-based personas with portrait photos (`PersonaAvatar.tsx`), matched by gender (`man` -> women, `woman` -> men, `trans` -> men) plus custom user personas.
   - Includes a **Create** form for custom personalities, a **Show Anyone** toggle, a **Reset DP** action, and a **Random Pick** button.
   - Lets the user choose `Censored` or `Private` mode before starting.
3. **Chat Workspace (`ChatSidebar.tsx` + `ChatWindow.tsx`)**:
   - On mobile, `ChatSidebar` opens as a slide-over drawer from the header menu button.
   - On desktop (`md:` and up), `ChatSidebar` stays pinned on the left.
   - Composer offers a natural **Message** or **Ask for Photo** flow with no exposed AI settings or technical prompts.
   - Clicking any received photo opens `ImageLightbox`.
4. **Photo Lightbox (`ImageLightbox.tsx`)**:
   - Opens full-screen when the user clicks a photo in chat.
   - Supports zoom in/out (`100%` to `400%`), click-to-zoom, mouse wheel zoom, drag-to-pan, **Use as DP**, and download.
5. **Per-User Browser DP Cache (`dpCache.ts`)**:
   - Keeps default persona avatar photos on the server.
   - Automatically saves a user's first generated photo for a persona into browser `localStorage` as that user's DP for that persona.
5. **Context Binder Drawer (`ContextBinderDrawer.tsx`)**:
   - Slides open from the top bar of any chat thread.
   - Lets the user edit **Scenario**, add/remove **Pinned Facts**, and store **Reference Notes**.
6. **Admin Panel (`AdminPanel.tsx`)**:
   - Accessible only to users with `role = 'admin'`.
   - Tab 1: **AI API Configs** — create, edit, delete (with Yes/No confirmation), test, and activate multiple Chat (`lmstudio`, `generic_chat`) and Image (`drawthings`, `generic_image`) configs with size presets, separate safe/private prompt appends and negative prompts, `Allow Persona`, `Keep Face Same`, `Apply Phi 1.618 Beauty Ratio`, custom JSON params, and custom HTTP headers.
   - Tab 2: **Tokens & Quotas** — inspect user token usage, adjust quotas, reset counters, and manage API access tokens.
   - Tab 3: **Users & Guardrails** — toggle user active state, switch roles, and test guardrail rules live.
7. **Delete Confirmation (`ConfirmDialog.tsx`)**:
   - Prompts the user with **Yes** or **No** before deleting any API config, custom persona prompt, pinned fact, conversation, or API token.

## 2. Simple Image Loading Card (`ImageLoadingCard.tsx`)

While waiting for a photo, the chat stream shows `ImageLoadingCard`:
1. Polls `GET /api/chats/image-progress` every `750ms`.
2. If the backend returns a `previewDataUrl` from Draw Things, shows the real-time preview with CSS blur that decreases as progress rises.
3. If live preview is not supported or not ready, shows `/loading-image.gif`.
4. Overlays a simple progress bar and percentage (`0%` to `98%`) with natural `Sending photo...` text and no exposed prompt.
