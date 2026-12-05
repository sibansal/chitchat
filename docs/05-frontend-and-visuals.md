# Frontend Views and Interactive Visuals

This document defines the user interface screens and the interactive image loader.

## 1. Core Screens

1. **Auth View (`AuthView.tsx`)**:
   - Supports Sign In and Sign Up tabs.
   - Sign Up asks for display name, username, email, password, and **gender**.
2. **Persona Picker (`PersonaPicker.tsx`)**:
   - Shows personas matched to the user's gender first.
   - Includes a **Show All** toggle and a **Random Persona** button.
   - Lets the user choose `Censored Chat` or `Private Chat (Uncensored)` before starting.
3. **Chat Workspace (`ChatSidebar.tsx` + `ChatWindow.tsx`)**:
   - Left sidebar lists threads with mode badges (`Safe` vs `Private Uncensored`), persona selector, gender profile switcher, and token usage meter.
   - Center area shows natural human-style chat bubbles, typing animation, and an image prompt bar (`/imagine <prompt>` or image button).
4. **Context Binder Drawer (`ContextBinderDrawer.tsx`)**:
   - Slides open from the top bar of any chat thread.
   - Lets the user edit **Scenario**, add/remove **Pinned Facts**, and store **Reference Notes**.
5. **Admin Panel (`AdminPanel.tsx`)**:
   - Accessible only to users with `role = 'admin'`.
   - Tab 1: **AI API Settings** — edit LM Studio and Draw Things URLs, keys, models, and run live connection tests.
   - Tab 2: **Token Management** — inspect user token usage, adjust user chat/image quotas, reset counters, and manage API access tokens.
   - Tab 3: **Users and Guardrails** — toggle user active state, switch roles, and test guardrail detection live.

## 2. Interactive Image Load Visuals (`InteractiveImageLoader.tsx`)

While Draw Things renders an image, the user sees an interactive HTML5 Canvas instead of a static spinner.

### Interactive Features
1. **Latent Stardust Field**: 120 glowing particles drift in a dark frame.
2. **Pointer Ripple and Paint**: Moving the cursor pulls or scatters particles; clicking emits a light burst.
3. **Visual Style Switcher**: Users can click buttons to switch modes during load time:
   - `Constellation` (connected glowing nodes)
   - `Liquid Prism` (orb waves and color trails)
   - `Neural Grid` (pulsing matrix cells)
4. **Interactive Prompt Sparks**: Floating clickable pills show playful status lines (example: `Mixing colors`, `Focusing lens`, `Dreaming details`) and give tactile feedback.
5. **Fake-to-Real Progress Bar**: Smooth asymptotic progress advances while waiting and snaps to `100%` with a reveal transition when Draw Things finishes.
