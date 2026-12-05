import React, { useEffect, useState } from 'react';
import { Dices, Menu, MessageSquarePlus, Sparkles } from 'lucide-react';
import { authApi, chatsApi, getStoredToken, setStoredToken } from './api/client';
import { AdminPanel } from './components/AdminPanel';
import { AuthView } from './components/AuthView';
import { ChatSidebar } from './components/ChatSidebar';
import { ChatWindow } from './components/ChatWindow';
import { PersonaPicker } from './components/PersonaPicker';
import type { ChatSummary, Gender, User } from './types';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<'chat' | 'admin'>('chat');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    authApi
      .me()
      .then((res) => setUser(res.user))
      .catch(() => setStoredToken(null))
      .finally(() => setAuthChecking(false));
  }, []);

  async function refreshChats(selectFirst = false) {
    const res = await chatsApi.list();
    setChats(res.chats);
    if (selectFirst && res.chats.length > 0 && !activeChatId) {
      setActiveChatId(res.chats[0].id);
    }
  }

  useEffect(() => {
    if (user) {
      refreshChats(true).catch(() => {});
    }
  }, [user?.id]);

  async function handleChangeGender(nextGender: Gender) {
    if (!user) return;
    const res = await authApi.updateProfile({ gender: nextGender });
    setUser(res.user);
  }

  async function handleDeleteChat(chatId: string) {
    await chatsApi.remove(chatId);
    setChats((prev) => {
      const next = prev.filter((c) => c.id !== chatId);
      if (activeChatId === chatId) {
        setActiveChatId(next[0]?.id ?? null);
      }
      return next;
    });
  }

  function handleLogout() {
    setStoredToken(null);
    setUser(null);
    setChats([]);
    setActiveChatId(null);
    setActiveView('chat');
    setMobileSidebarOpen(false);
  }

  if (authChecking) {
    return (
      <div className="min-h-[100dvh] bg-slate-950 flex items-center justify-center text-sm text-slate-400">
        Loading ChitChat Studio...
      </div>
    );
  }

  if (!user) {
    return <AuthView onAuthenticated={(u) => setUser(u)} />;
  }

  return (
    <div className="h-[100dvh] w-full bg-slate-950 text-slate-100 flex overflow-hidden relative">
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/75 backdrop-blur-xs md:hidden"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      <ChatSidebar
        user={user}
        chats={chats}
        activeChatId={activeChatId}
        activeView={activeView}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onSelectChat={(id) => {
          setActiveChatId(id);
          setActiveView('chat');
          setMobileSidebarOpen(false);
        }}
        onNewChat={() => {
          setMobileSidebarOpen(false);
          setPickerOpen(true);
        }}
        onDeleteChat={handleDeleteChat}
        onChangeGender={handleChangeGender}
        onOpenAdmin={() => {
          setActiveView('admin');
          setMobileSidebarOpen(false);
        }}
        onLogout={handleLogout}
      />

      {activeView === 'admin' && user.role === 'admin' ? (
        <AdminPanel
          onBackToChat={() => setActiveView('chat')}
          onOpenMobileMenu={() => setMobileSidebarOpen(true)}
        />
      ) : activeChatId ? (
        <ChatWindow
          chatId={activeChatId}
          userId={user.id}
          onOpenMobileMenu={() => setMobileSidebarOpen(true)}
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
                      imageCreditsUsed !== undefined ? imageCreditsUsed : prev.image_credits_used,
                  }
                : prev
            );
          }}
        />
      ) : (
        <main className="flex-1 flex flex-col bg-slate-950 min-w-0">
          <div className="md:hidden px-4 py-3 border-b border-slate-800 bg-slate-900/80 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="p-2 rounded-xl bg-slate-800 text-slate-200"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-bold text-white">ChitChat</span>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 text-xs font-semibold text-white"
            >
              New
            </button>
          </div>

          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-md text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 flex items-center justify-center shadow-lg">
                <Sparkles className="w-7 h-7 text-white" />
              </div>
              <h1 className="text-xl font-bold text-white">Namaste, {user.display_name}</h1>
              <p className="text-sm text-slate-400">
                Start a real, human-like chat with an Indian persona matched to your profile, bind custom context, or create visuals with Draw Things.
              </p>
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-fuchsia-600 text-sm font-semibold text-white shadow-lg hover:opacity-90 transition"
              >
                <MessageSquarePlus className="w-4 h-4" />
                Pick a Persona or <Dices className="w-4 h-4" /> Roll Random
              </button>
            </div>
          </div>
        </main>
      )}

      {pickerOpen && (
        <PersonaPicker
          userId={user.id}
          userGender={user.gender}
          onClose={() => setPickerOpen(false)}
          onChatCreated={async (created) => {
            setPickerOpen(false);
            await refreshChats(false);
            setActiveChatId(created.id);
            setActiveView('chat');
          }}
        />
      )}
    </div>
  );
}

export default App;
