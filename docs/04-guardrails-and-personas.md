# Guardrails and AI Personas

This document explains content guardrails, gender-based playful deflection, and persona selection.

## 1. Two-Tier Guardrail Policy

Every chat thread and image request passes through the guardrail engine in `server/services/guardrails.ts`.

### Tier 1: Hard Safety Floor and Under-18 Minor Protection (Always Active)
This tier applies to **all** modes (`censored` and `private`).
The server blocks any prompt that involves:
- Minors in sexual or abusive contexts.
- Self-harm or suicide instructions.
- Severe illegal violence, weapons creation, or non-consensual harm.

If either the user account or the active persona is under `18` years old:
- `Private` mode is permanently disabled in API routes (`POST /api/chats` and `PATCH /api/chats/:id` return HTTP `403`), and under-`18` user accounts never see any `Private` or `18+` mode button in the UI.
- Guardrails also block all sexual, adult, explicit, nudity, or private-mode words (for example `nudes`, `sex`, `naked`, or `private chat`).
- The server gives **zero** AI or persona reply, stores **zero** assistant reply, and shows only a **Safety Warning** banner in `ChatWindow.tsx`.
- Both `promptBuilder.ts` and post-response checks forbid inviting minor users or using under-`18` personas to mention `Private Chat`.

If Tier 1 triggers when both user and persona are `18+`, the server stops the request and returns a firm neutral refusal.

### Tier 2: Chat Mode Policy

| Mode | Scope | Uncensored / Explicit Prompts |
| :--- | :--- | :--- |
| `censored` (Default) | Family-safe, natural human chat. | For `18+` users with `18+` personas, deflected playfully based on user gender. If either user or persona is under `18`, blocked with warning only and no reply. |
| `private` (Temporary Private Chat) | Unfiltered adult creative chat for `18+` users and `18+` personas. Disabled if either user or persona is under `18`. | Allowed inside Tier 1 hard safety limits; all private messages are deleted on mode switch, chat exit, or sign out. |

## 2. Playful Gender-Based Deflection (`18+` Users and `18+` Personas Only)

If an `18+` user chats with an `18+` persona in `censored` mode and asks for uncensored, NSFW, spicy, or explicit content:

1. The guardrail detector identifies the uncensored request via keyword and pattern rules.
2. The system checks the user's saved `gender` (`woman`, `man`, `trans`, `non_binary`, or `prefer_not_to_say`).
3. The persona returns an in-character, playful deflection matched to that gender.
4. The reply keeps a natural human tone and hints that **Private Chat** exists for off-the-record talk.
5. In addition, the system prompt for `censored` mode with `18+` accounts instructs the active Chat API to apply the same playful gender-aware deflection for subtle borderline prompts. When either user or persona is under `18`, the AI never uses playful deflection and never asks for Private Chat.

### Example Gender Deflection Styles
- **For `man`**: Warm, teasing banter (example: *"Whoa there, handsome — we are still in the public cafe! Keep that thought for a Private Chat if you want me off the record."*).
- **For `woman`**: Flirty, playful wink (example: *"Easy there, gorgeous — somebody might read over our shoulder in public mode! Open a Private Chat if you want the unfiltered version of me."*).
- **For `non_binary` / `prefer_not_to_say`**: Charming, witty tease (example: *"Ooh, bold energy! We are on the PG channel right now though — switch to Private Chat if you want to take the filter off."*).

## 3. Age Lock, Gender Persona Matching, and Editing

During sign-up, the app asks the user for their **age** (`13` to `120`) and **gender** (`woman`, `man`, `trans`, `non_binary`, or `prefer_not_to_say`) and locks both after signup.
If an admin marks a persona as **R-Rated** (`is_r_rated = 1`):
- Users under `18` (`user.age < 18`) do not see R-rated personas in `PersonaPicker.tsx`, `/api/personas`, `/api/personas/random`, or `/api/chats`, and cannot open threads, send messages, or create images with them (HTTP `403`).
- Under-`18` personas (`persona.age < 18`) cannot be marked as R-rated (HTTP `400`).

The persona picker applies these default matching rules:
1. `man` matches `woman` personas by default.
2. `woman` matches `man` personas by default.
3. `trans` shows `man` personas by default.
4. `non_binary` and `prefer_not_to_say` show all personas.
5. **Show Anyone Toggle**: Lets any user view and pick from the full roster.
6. **User Custom Personas**: Users can create and delete their own private custom personalities via `POST /api/personas` and `DELETE /api/personas/:id` (under-`18` users cannot create R-rated personas).
7. **Admin Global Personas, Editing, and AI Dice Generator**: Admins list, create, edit (`PUT /api/admin/personas/:id`), and delete personalities in `AdminPanel.tsx` (`GET /api/admin/personas`, `POST /api/admin/personas`, `PUT /api/admin/personas/:id`, `DELETE /api/admin/personas/:id`) and can generate text fields and a portrait photo (`POST /api/admin/personas/generate` and `POST /api/admin/personas/generate-image`).
8. **Random Pick Button**: Selects one random eligible persona from the active filtered list and starts a chat.

## 4. Seeded AI Personas (India-Based with Portrait Photos)

The database seeds 8 India-based human-style personas (4 women and 4 men) with AI portrait photos in `public/avatars/`:
1. **Aanya Sharma** (`woman`) — Bandra cafe baker in Mumbai, warm, teasing, adrak chai fan.
2. **Rohan Kulkarni** (`man`) — Indiranagar sound producer in Bengaluru, dry wit, filter coffee nerd.
3. **Meera Iyer** (`woman`) — Fort Kochi sketch artist, poetic, curious, monsoon rain lover.
4. **Kabir Malhotra** (`man`) — Hauz Khas street photographer in Delhi, charming, midnight foodie.
5. **Diya Kapoor** (`woman`) — Jaipur bookshop and pottery studio owner, sharp, film buff.
6. **Arjun Nair** (`man`) — Anjuna surf coach and guitarist in Goa, laid-back, steady listener.
7. **Zara Khan** (`woman`) — Pune midnight radio host, velvet calm, candid, poetry fan.
8. **Vivaan Joshi** (`man`) — Hyderabad synth tinkerer, energetic, playful, biryani snob.
