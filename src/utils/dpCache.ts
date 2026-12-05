const DP_EVENT = 'chitchat-dp-updated';

function storageKey(userId: string): string {
  return `chitchat_user_dp_${userId}`;
}

function readDpMap(userId: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeDpMap(userId: string, map: Record<string, string>): void {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(map));
    window.dispatchEvent(new CustomEvent(DP_EVENT));
  } catch {
    // Ignore browser storage quota errors gracefully.
  }
}

/** Resize an image data URL to a compact square-ish JPEG thumbnail for browser storage. */
async function createCompactDpDataUrl(sourceUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const maxSide = 320;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(sourceUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      } catch {
        resolve(sourceUrl);
      }
    };
    img.onerror = () => resolve(sourceUrl);
    img.src = sourceUrl;
  });
}

/** Read a user-specific persona DP from browser cache if present. */
export function getUserPersonaDp(userId: string, personaId: string): string | undefined {
  if (!userId || !personaId) return undefined;
  return readDpMap(userId)[personaId];
}

/** Save the first generated image as the user's DP for this persona if none exists yet. */
export async function saveFirstPersonaDpIfMissing(
  userId: string,
  personaId: string,
  imageDataUrl: string
): Promise<boolean> {
  if (!userId || !personaId || !imageDataUrl) return false;
  const current = readDpMap(userId);
  if (current[personaId]) {
    return false;
  }
  const compact = await createCompactDpDataUrl(imageDataUrl);
  const latest = readDpMap(userId);
  if (latest[personaId]) return false;
  latest[personaId] = compact;
  writeDpMap(userId, latest);
  return true;
}

/** Set or replace the user's cached DP for a persona. */
export async function setUserPersonaDp(
  userId: string,
  personaId: string,
  imageDataUrl: string
): Promise<void> {
  if (!userId || !personaId || !imageDataUrl) return;
  const compact = await createCompactDpDataUrl(imageDataUrl);
  const current = readDpMap(userId);
  current[personaId] = compact;
  writeDpMap(userId, current);
}

/** Remove the user's custom DP so the default persona avatar shows again. */
export function resetUserPersonaDp(userId: string, personaId: string): void {
  if (!userId || !personaId) return;
  const current = readDpMap(userId);
  if (personaId in current) {
    delete current[personaId];
    writeDpMap(userId, current);
  }
}

/** Subscribe to browser DP updates across components. */
export function subscribeDpUpdates(listener: () => void): () => void {
  window.addEventListener(DP_EVENT, listener);
  return () => window.removeEventListener(DP_EVENT, listener);
}
