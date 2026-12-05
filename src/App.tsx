import React, { useEffect, useState } from 'react';
import { Dices, MessageSquarePlus, Sparkles } from 'lucide-react';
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
  }

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-sm text-slate-400">
        Loading ChitChat Studio...
      </div>
    );
  }

  if (!user) {
    return <AuthView onAuthenticated={(u) => setUser(u)} />;
  }

  return (
    <div className="h-screen w-screen bg-slate-950 text-slate-100 flex overflow-hidden">
      <ChatSidebar
        user={user}
        chats={chats}
        activeChatId={activeChatId}
        activeView={activeView}
        onSelectChat={(id) => {
          setActiveChatId(id);
          setActiveView('chat');
        }}
        onNewChat={() => setPickerOpen(true)}
        onDeleteChat={handleDeleteChat}
        onChangeGender={handleChangeGender}
        onOpenAdmin={() => setActiveView('admin')}
        onLogout={handleLogout}
      />

      {activeView === 'admin' && user.role === 'admin' ? (
        <AdminPanel onBackToChat={() => setActiveView('chat')} />
      ) : activeChatId ? (
        <ChatWindow
          chatId={activeChatId}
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
        <main className="flex-1 flex items-center justify-center p-6 bg-slate-950">
          <div className="max-w-md text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 flex items-center justify-center shadow-lg">
              <Sparkles className="w-7 h-7 text-white" />
            </div>
            <h1 className="text-xl font-bold text-white">Welcome, {user.display_name}</h1>
            <p className="text-sm text-slate-400">
              Start a natural conversation with a persona matched to your profile, bind custom context, or create visuals with Draw Things.
            </p>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-fuchsia-600 text-sm font-semibold text-white shadow-lg hover:opacity-90 transition"
            >
              <MessageSquarePlus className="w-4 h-4" />
              Pick a Persona or <Dices className="w-4 h-4" /> Roll Random
            </button>
          </div>
        </main>
      )}

      {pickerOpen && (
        <PersonaPicker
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
