import React, { useEffect, useState } from 'react';
import {
  Lock,
  LogOut,
  MessageSquarePlus,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatSummary, Gender, User } from '../types';
import { getUserPersonaDp, subscribeDpUpdates } from '../utils/dpCache';
import { ConfirmDialog } from './ConfirmDialog';
import { PersonaAvatar } from './PersonaAvatar';

interface ChatSidebarProps {
  user: User;
  chats: ChatSummary[];
  activeChatId: string | null;
  activeView: 'chat' | 'admin';
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectChat: (chatId: string) => void;
  onNewChat: () => void;
  onDeleteChat: (chatId: string) => void;
  onChangeGender: (gender: Gender) => void;
  onOpenAdmin: () => void;
  onLogout: () => void;
}

export const ChatSidebar: React.FC<ChatSidebarProps> = ({
  user,
  chats,
  activeChatId,
  activeView,
  mobileOpen,
  onCloseMobile,
  onSelectChat,
  onNewChat,
  onDeleteChat,
  onChangeGender,
  onOpenAdmin,
  onLogout,
}) => {
  const [, setDpTick] = useState(0);
  const [confirmChat, setConfirmChat] = useState<ChatSummary | null>(null);

  useEffect(() => subscribeDpUpdates(() => setDpTick((t) => t + 1)), []);

  const tokenPct = Math.min(100, Math.round((user.tokens_used / Math.max(1, user.token_quota)) * 100));
  const imgPct = Math.min(
    100,
    Math.round((user.image_credits_used / Math.max(1, user.image_credits_quota)) * 100)
  );

  return (
    <aside
      className={`fixed inset-y-0 left-0 z-40 w-[84vw] max-w-80 md:static md:w-76 md:translate-x-0 shrink-0 bg-slate-900 border-r border-slate-800 flex flex-col h-full transition-transform duration-200 ease-out ${
        mobileOpen ? 'translate-x-0' : '-translate-x-full'
      }`}
    >
      <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 flex items-center justify-center shadow">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="text-sm font-bold text-white leading-tight">ChitChat</div>
            <div className="text-[11px] text-slate-400">LM Studio + Draw Things</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onNewChat}
            className="inline-flex items-center gap-1 px-3 py-2 md:px-2.5 md:py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white transition"
            title="Start a new chat"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            New
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 md:hidden"
            aria-label="Close menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
        <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          Conversations ({chats.length})
        </div>

        {chats.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-slate-500 bg-slate-950/50 rounded-xl border border-slate-800/60">
            No chats yet. Tap <span className="text-indigo-400 font-medium">New</span> to pick a persona!
          </div>
        ) : (
          chats.map((chat) => {
            const isSelected = activeView === 'chat' && activeChatId === chat.id;
            return (
              <div
                key={chat.id}
                onClick={() => onSelectChat(chat.id)}
                className={`group flex items-center justify-between gap-2 p-2.5 min-h-[52px] rounded-xl cursor-pointer border transition ${
                  isSelected
                    ? 'bg-indigo-600/15 border-indigo-500/50 text-white'
                    : 'bg-transparent border-transparent hover:bg-slate-800/60 text-slate-300'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <PersonaAvatar
                    name={chat.persona_name}
                    avatarUrl={getUserPersonaDp(user.id, chat.persona_id) ?? chat.persona_avatar_url}
                    avatarEmoji={chat.persona_avatar}
                    accentColor={chat.persona_color}
                    sizeClass="w-10 h-10"
                    textClass="text-lg"
                    roundedClass="rounded-xl"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold truncate">{chat.title}</span>
                      {chat.mode === 'private' ? (
                        <span title="Private Uncensored">
                          <Lock className="w-3 h-3 text-fuchsia-400 shrink-0" />
                        </span>
                      ) : (
                        <span title="Censored">
                          <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {chat.last_message || chat.persona_tagline}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmChat(chat);
                  }}
                  className="md:opacity-0 md:group-hover:opacity-100 p-1.5 rounded text-slate-500 hover:text-rose-400 transition"
                  title="Delete chat"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>

      <div className="p-3.5 border-t border-slate-800 space-y-3 bg-slate-950/60 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
        <div className="space-y-1.5">
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>Chat Tokens</span>
            <span className="font-mono text-slate-300">
              {user.tokens_used.toLocaleString()} / {user.token_quota.toLocaleString()}
            </span>
          </div>
          <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div className="h-full bg-indigo-500" style={{ width: `${tokenPct}%` }} />
          </div>

          <div className="flex justify-between text-[11px] text-slate-400 pt-1">
            <span>Image Credits</span>
            <span className="font-mono text-slate-300">
              {user.image_credits_used} / {user.image_credits_quota}
            </span>
          </div>
          <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div className="h-full bg-fuchsia-500" style={{ width: `${imgPct}%` }} />
          </div>
        </div>

        <div>
          <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
            Your Gender (Persona Filter)
          </label>
          <select
            value={user.gender}
            onChange={(e) => onChangeGender(e.target.value as Gender)}
            className="w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
          >
            <option value="woman">Woman</option>
            <option value="man">Man</option>
            <option value="trans">Trans</option>
            <option value="non_binary">Non-binary</option>
            <option value="prefer_not_to_say">Prefer not to say</option>
          </select>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
              {user.display_name}
              {user.role === 'admin' && (
                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  ADMIN
                </span>
              )}
            </div>
            <div className="text-[10px] text-slate-500 truncate">@{user.username}</div>
          </div>

          <div className="flex items-center gap-1">
            {user.role === 'admin' && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className={`p-2 rounded-lg border transition ${
                  activeView === 'admin'
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                    : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
                }`}
                title="Admin Panel"
              >
                <Settings2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onLogout}
              className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-rose-300 transition"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {confirmChat && (
        <ConfirmDialog
          title="Delete Conversation?"
          message={`Are you sure you want to delete "${confirmChat.title}" and all its messages?`}
          confirmLabel="Yes, Delete"
          cancelLabel="No"
          onConfirm={() => {
            const id = confirmChat.id;
            setConfirmChat(null);
            onDeleteChat(id);
          }}
          onCancel={() => setConfirmChat(null)}
        />
      )}
    </aside>
  );
};
