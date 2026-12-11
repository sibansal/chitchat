import React, { useEffect, useState } from 'react';
import { Lock, MessageSquarePlus, PanelLeftOpen } from 'lucide-react';
import { authApi, chatsApi, getStoredToken, setStoredToken } from './api/client';
import { AdminPanel } from './components/AdminPanel';
import { AuthView } from './components/AuthView';
import { ChatSidebar } from './components/ChatSidebar';
import { ChatWindow } from './components/ChatWindow';
import { PersonaPicker } from './components/PersonaPicker';
import { UserSettingsModal } from './components/UserSettingsModal';
import type { AppBranding, AppTheme, ChatSummary, User } from './types';

const THEME_CACHE_KEY = 'chitchat_theme';
const BRANDING_CACHE_KEY = 'chitchat_branding';

const DEFAULT_BRANDING: AppBranding = {
  app_name: 'Chitchat',
  app_tagline: 'I am all ears',
  app_logo_url: '',
  app_favicon_url: '',
};

function readCachedTheme(): AppTheme {
  if (typeof window === 'undefined') return 'whatsapp';
  const stored = window.localStorage.getItem(THEME_CACHE_KEY);
  return stored === 'apple_liquid' ? 'apple_liquid' : 'whatsapp';
}

function readCachedBranding(): AppBranding {
  if (typeof window === 'undefined') return DEFAULT_BRANDING;
  try {
    const raw = window.localStorage.getItem(BRANDING_CACHE_KEY);
    if (!raw) return DEFAULT_BRANDING;
    const parsed = JSON.parse(raw) as Partial<AppBranding>;
    return {
      app_name: parsed.app_name?.trim() || 'Chitchat',
      app_tagline: parsed.app_tagline ?? 'I am all ears',
      app_logo_url: parsed.app_logo_url ?? '',
      app_favicon_url: parsed.app_favicon_url ?? '',
    };
  } catch {
    return DEFAULT_BRANDING;
  }
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [defaultTheme, setDefaultTheme] = useState<AppTheme>(readCachedTheme);
  const [branding, setBranding] = useState<AppBranding>(readCachedBranding);
  const [authChecking, setAuthChecking] = useState(true);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<'chat' | 'admin'>('chat');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [userSettingsOpen, setUserSettingsOpen] = useState(false);
  const [desktopSidebarHidden, setDesktopSidebarHidden] = useState(false);

  const effectiveTheme: AppTheme = user?.preferred_theme ?? defaultTheme;

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = effectiveTheme;
    }
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(THEME_CACHE_KEY, effectiveTheme);
    }
  }, [effectiveTheme]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      const cleanName = branding.app_name.trim() || 'Chitchat';
      const cleanTag = branding.app_tagline.trim();
      document.title = cleanTag ? `${cleanName} - ${cleanTag}` : cleanName;

      let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (branding.app_favicon_url.trim()) {
        if (!link) {
          link = document.createElement('link');
          link.rel = 'icon';
          document.head.appendChild(link);
        }
        link.href = branding.app_favicon_url.trim();
      } else if (link) {
        link.remove();
      }
    }
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(BRANDING_CACHE_KEY, JSON.stringify(branding));
      } catch {
        // Ignore storage quota errors for large custom assets.
      }
    }
  }, [branding]);

  useEffect(() => {
    authApi
      .getTheme()
      .then((res) => {
        if (res.defaultTheme === 'whatsapp' || res.defaultTheme === 'apple_liquid') {
          setDefaultTheme(res.defaultTheme);
        }
        if (res.branding) {
          setBranding(res.branding);
        }
      })
      .catch(() => {});

    const token = getStoredToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    authApi
      .me()
      .then((res) => {
        setUser(res.user);
        if (res.defaultTheme) setDefaultTheme(res.defaultTheme);
        if (res.branding) setBranding(res.branding);
      })
      .catch(() => setStoredToken(null))
      .finally(() => setAuthChecking(false));
  }, []);

  async function refreshChats(selectFirstOnDesktop = false) {
    const res = await chatsApi.list();
    setChats(res.chats);
    if (
      selectFirstOnDesktop &&
      typeof window !== 'undefined' &&
      window.innerWidth >= 768 &&
      res.chats.length > 0 &&
      !activeChatId
    ) {
      setActiveChatId(res.chats[0].id);
    }
  }

  useEffect(() => {
    if (user) {
      refreshChats(true).catch(() => {});
    }
  }, [user?.id]);

  async function handleDeleteChat(chatId: string) {
    await chatsApi.remove(chatId);
    setChats((prev) => {
      const next = prev.filter((c) => c.id !== chatId);
      if (activeChatId === chatId) {
        setActiveChatId(
          typeof window !== 'undefined' && window.innerWidth >= 768 ? (next[0]?.id ?? null) : null
        );
      }
      return next;
    });
  }

  function handleLogout() {
    void authApi.logout().catch(() => {});
    setStoredToken(null);
    setUser(null);
    setChats([]);
    setActiveChatId(null);
    setActiveView('chat');
  }

  if (authChecking) {
    return (
      <div className="min-h-[100dvh] bg-[#0b141a] flex items-center justify-center text-sm text-[#8696a0]">
        Loading {branding.app_name}...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthView
        branding={branding}
        onAuthenticated={(u, nextDefaultTheme, nextBranding) => {
          setUser(u);
          if (nextDefaultTheme) setDefaultTheme(nextDefaultTheme);
          if (nextBranding) setBranding(nextBranding);
        }}
      />
    );
  }

  // On mobile (< md), show full-screen Chats list when no chat or admin is open.
  const showMobileList = activeView === 'chat' && !activeChatId;

  return (
    <div className="h-[100dvh] w-full bg-[#0b141a] text-[#e9edef] flex overflow-hidden">
      <div
        className={`${showMobileList ? 'flex w-full' : 'hidden'} ${
          desktopSidebarHidden ? 'md:hidden' : 'md:flex'
        } md:w-84 lg:w-96 shrink-0 h-full`}
      >
        <ChatSidebar
          user={user}
          branding={branding}
          chats={chats}
          activeChatId={activeChatId}
          activeView={activeView}
          onSelectChat={(id) => {
            setActiveChatId(id);
            setActiveView('chat');
          }}
          onNewChat={() => setPickerOpen(true)}
          onDeleteChat={handleDeleteChat}
          onHideSidebarDesktop={() => setDesktopSidebarHidden(true)}
          onOpenUserSettings={() => setUserSettingsOpen(true)}
          onOpenAdmin={() => setActiveView('admin')}
          onLogout={handleLogout}
        />
      </div>

      <div
        className={`${
          showMobileList ? 'hidden' : 'flex'
        } md:flex flex-1 h-full min-w-0 flex-col`}
      >
        {activeView === 'admin' && user.role === 'admin' ? (
          <AdminPanel
            defaultTheme={defaultTheme}
            branding={branding}
            onDefaultThemeChanged={(nextTheme) => setDefaultTheme(nextTheme)}
            onBrandingChanged={(nextBranding) => setBranding(nextBranding)}
            onBackToChat={() => {
              void refreshChats(false);
              setActiveView('chat');
            }}
            onOpenMobileMenu={() => setActiveView('chat')}
            desktopSidebarHidden={desktopSidebarHidden}
            onShowSidebarDesktop={() => setDesktopSidebarHidden(false)}
          />
        ) : activeChatId ? (
          <ChatWindow
            chatId={activeChatId}
            userId={user.id}
            userAge={user.age ?? 18}
            onBackMobile={() => setActiveChatId(null)}
            desktopSidebarHidden={desktopSidebarHidden}
            onShowSidebarDesktop={() => setDesktopSidebarHidden(false)}
            onChatUpdated={(updated) => {
              setChats((prev) =>
                prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c))
              );
            }}
            onQuotaUpdated={(tokensUsed, imageCreditsUsed) => {
              setUser((prev) =>
                prev
                  ? {
                      ...prev,
                      tokens_used: tokensUsed >= 0 ? tokensUsed : prev.tokens_used,
                      image_credits_used:
                        imageCreditsUsed !== undefined
                          ? imageCreditsUsed
                          : prev.image_credits_used,
                    }
                  : prev
              );
            }}
          />
        ) : (
          <main className="flex-1 flex flex-col items-center justify-center p-8 bg-[#222e35] border-b-[6px] border-[#00a884] text-center relative">
            {desktopSidebarHidden && (
              <button
                type="button"
                onClick={() => setDesktopSidebarHidden(false)}
                className="hidden md:inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#202c33] border border-[#2a3942] text-xs font-medium text-[#e9edef] hover:bg-[#2a3942] absolute top-4 left-4 transition"
                title="Show sidebar"
                aria-label="Show sidebar"
              >
                <PanelLeftOpen className="w-4 h-4 text-[#00a884]" />
                Show Sidebar
              </button>
            )}
            <div className="max-w-md space-y-5">
              <div className="w-20 h-20 mx-auto rounded-full bg-[#2a3942] border border-[#3b4a54] flex items-center justify-center shadow-lg overflow-hidden">
                {branding.app_logo_url ? (
                  <img
                    src={branding.app_logo_url}
                    alt={branding.app_name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <MessageSquarePlus className="w-9 h-9 text-[#00a884]" />
                )}
              </div>
              <div>
                <h1 className="text-2xl font-light text-[#e9edef]">{branding.app_name}</h1>
                <p className="text-sm text-[#8696a0] mt-2 leading-relaxed">
                  {branding.app_tagline ? `${branding.app_tagline}. ` : ''}
                  Select a conversation on the left or start a new chat with a persona matched to your profile.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#00a884] hover:bg-[#029070] text-sm font-semibold text-[#111b21] transition shadow"
              >
                <MessageSquarePlus className="w-4 h-4" />
                Start New Chat
              </button>
              <div className="pt-4 flex items-center justify-center gap-1.5 text-xs text-[#667781]">
                <Lock className="w-3.5 h-3.5" />
                Private chats & safety guardrails active
              </div>
            </div>
          </main>
        )}
      </div>

      {pickerOpen && (
        <PersonaPicker
          userId={user.id}
          userGender={user.gender}
          userAge={user.age ?? 18}
          existingChats={chats}
          onClose={() => setPickerOpen(false)}
          onChatCreated={async (created) => {
            setPickerOpen(false);
            await refreshChats(false);
            setActiveChatId(created.id);
            setActiveView('chat');
          }}
        />
      )}

      {userSettingsOpen && (
        <UserSettingsModal
          user={user}
          defaultTheme={defaultTheme}
          onUserUpdated={(updatedUser) => setUser(updatedUser)}
          onClose={() => setUserSettingsOpen(false)}
          onLogout={() => {
            setUserSettingsOpen(false);
            handleLogout();
          }}
        />
      )}
    </div>
  );
}

export default App;
