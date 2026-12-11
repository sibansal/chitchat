import React, { useEffect, useMemo, useState } from 'react';
import {
  Lock,
  LogOut,
  MessageSquarePlus,
  PanelLeftClose,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  Zap,
} from 'lucide-react';
import type { AppBranding, ChatSummary, User } from '../types';
import { getUserPersonaDp, subscribeDpUpdates } from '../utils/dpCache';
import { ConfirmDialog } from './ConfirmDialog';
import { PersonaAvatar } from './PersonaAvatar';

interface ChatSidebarProps {
  user: User;
  branding: AppBranding;
  chats: ChatSummary[];
  activeChatId: string | null;
  activeView: 'chat' | 'admin';
  onSelectChat: (chatId: string) => void;
  onNewChat: () => void;
  onDeleteChat: (chatId: string) => void;
  onHideSidebarDesktop: () => void;
  onOpenUserSettings: () => void;
  onOpenAdmin: () => void;
  onLogout: () => void;
}

function formatListTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const ChatSidebar: React.FC<ChatSidebarProps> = ({
  user,
  branding,
  chats,
  activeChatId,
  activeView,
  onSelectChat,
  onNewChat,
  onDeleteChat,
  onHideSidebarDesktop,
  onOpenUserSettings,
  onOpenAdmin,
  onLogout,
}) => {
  const [, setDpTick] = useState(0);
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'censored' | 'private'>('all');
  const [confirmChat, setConfirmChat] = useState<ChatSummary | null>(null);

  useEffect(() => subscribeDpUpdates(() => setDpTick((t) => t + 1)), []);

  const filteredChats = useMemo(() => {
    const q = search.trim().toLowerCase();
    return chats.filter((c) => {
      if (filterMode !== 'all' && c.mode !== filterMode) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.persona_name.toLowerCase().includes(q) ||
        (c.last_message ?? '').toLowerCase().includes(q)
      );
    });
  }, [chats, search, filterMode]);

  return (
    <aside className="w-full bg-[#111b21] border-r border-[#2a3942] flex flex-col h-full relative">
      {/* Top Bar */}
      <div className="px-4 py-3 bg-[#202c33] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {branding.app_logo_url && (
            <img
              src={branding.app_logo_url}
              alt={branding.app_name}
              className="w-8 h-8 rounded-full object-cover border border-[#2a3942] shrink-0"
            />
          )}
          <div className="min-w-0">
            <div className="text-base font-bold text-[#e9edef] leading-tight truncate">
              {branding.app_name}
            </div>
            {branding.app_tagline && (
              <div className="text-[11px] text-[#8696a0] truncate">{branding.app_tagline}</div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onNewChat}
            className="p-2 rounded-full text-[#aebac1] hover:bg-[#2a3942] hover:text-white transition"
            title="New chat"
            aria-label="New chat"
          >
            <MessageSquarePlus className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={onOpenUserSettings}
            className="p-2 rounded-full text-[#aebac1] hover:bg-[#2a3942] hover:text-white transition"
            title="User Settings & Tokens"
            aria-label="User Settings & Tokens"
          >
            <UserIcon className="w-5 h-5" />
          </button>
          {user.role === 'admin' && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className={`p-2 rounded-full transition ${
                activeView === 'admin'
                  ? 'bg-[#00a884]/20 text-[#00a884]'
                  : 'text-[#aebac1] hover:bg-[#2a3942] hover:text-white'
              }`}
              title="Admin Panel"
              aria-label="Admin Panel"
            >
              <Settings2 className="w-5 h-5" />
            </button>
          )}
          <button
            type="button"
            onClick={onHideSidebarDesktop}
            className="hidden md:inline-flex p-2 rounded-full text-[#aebac1] hover:bg-[#2a3942] hover:text-white transition"
            title="Hide sidebar"
            aria-label="Hide sidebar"
          >
            <PanelLeftClose className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="p-2 rounded-full text-[#aebac1] hover:bg-[#2a3942] hover:text-rose-300 transition"
            title="Sign Out"
            aria-label="Sign Out"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* WhatsApp Search + Filter Chips */}
      <div className="px-3 pt-2.5 pb-2 space-y-2 border-b border-[#202c33] shrink-0">
        <div className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-[#202c33]">
          <Search className="w-4 h-4 text-[#8696a0] shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search or start new chat"
            className="w-full bg-transparent text-sm text-[#e9edef] placeholder-[#8696a0] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5">
          {[
            { id: 'all', label: 'All' },
            { id: 'censored', label: 'Safe' },
            ...((user.age ?? 18) >= 18 ? [{ id: 'private', label: 'Private' }] : []),
          ].map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setFilterMode(pill.id as 'all' | 'censored' | 'private')}
              className={`px-3 py-1 rounded-full text-xs font-medium transition ${
                filterMode === pill.id
                  ? 'bg-[#00a884]/20 text-[#00a884]'
                  : 'bg-[#202c33] text-[#8696a0] hover:text-[#e9edef]'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {/* WhatsApp Chat List */}
      <div className="flex-1 overflow-y-auto">
        {filteredChats.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-[#8696a0]">
            {chats.length === 0
              ? 'No chats yet. Tap the new chat button to start talking.'
              : 'No conversations match your search.'}
          </div>
        ) : (
          filteredChats.map((chat) => {
            const isSelected = activeView === 'chat' && activeChatId === chat.id;
            return (
              <div
                key={chat.id}
                onClick={() => onSelectChat(chat.id)}
                className={`group flex items-center gap-3 px-3.5 py-3 cursor-pointer transition border-b border-[#202c33]/70 ${
                  isSelected ? 'bg-[#2a3942]' : 'hover:bg-[#202c33]'
                }`}
              >
                <PersonaAvatar
                  name={chat.persona_name}
                  avatarUrl={getUserPersonaDp(user.id, chat.persona_id) ?? chat.persona_avatar_url}
                  avatarEmoji={chat.persona_avatar}
                  accentColor={chat.persona_color}
                  sizeClass="w-12 h-12"
                  textClass="text-xl"
                  roundedClass="rounded-full"
                />

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[15px] font-medium text-[#e9edef] truncate">
                        {chat.persona_name}
                      </span>
                      {chat.mode === 'private' ? (
                        <span title="Private Chat">
                          <Lock className="w-3 h-3 text-[#00a884] shrink-0" />
                        </span>
                      ) : (
                        <span title="Safe Chat">
                          <ShieldCheck className="w-3 h-3 text-[#8696a0] shrink-0" />
                        </span>
                      )}
                      {Number(chat.interactive_mode ?? 0) === 1 && (
                        <span title="Interactive Mode">
                          <Zap className="w-3 h-3 text-[#00a884] shrink-0" />
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-[#8696a0] shrink-0">
                      {formatListTime(chat.updated_at)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <div className="text-[13px] text-[#8696a0] truncate">
                      {chat.last_message || chat.persona_tagline}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmChat(chat);
                      }}
                      className="md:opacity-0 md:group-hover:opacity-100 p-1 rounded text-[#8696a0] hover:text-rose-400 transition shrink-0"
                      title="Delete chat"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Mobile Floating New Chat FAB (WhatsApp style) */}
      <button
        type="button"
        onClick={onNewChat}
        className="md:hidden fixed bottom-16 right-5 z-20 w-14 h-14 rounded-2xl bg-[#00a884] hover:bg-[#029070] text-[#111b21] shadow-xl flex items-center justify-center transition active:scale-95"
        aria-label="Start new chat"
      >
        <MessageSquarePlus className="w-6 h-6" />
      </button>

      {/* Bottom Compact User Settings Trigger */}
      <button
        type="button"
        onClick={onOpenUserSettings}
        className="w-full px-4 py-3 border-t border-[#2a3942] bg-[#202c33]/70 hover:bg-[#202c33] flex items-center justify-between gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] shrink-0 text-left transition"
      >
        <div className="min-w-0 flex items-center gap-2">
          <UserIcon className="w-4 h-4 text-[#00a884] shrink-0" />
          <span className="text-xs font-semibold text-[#e9edef] truncate">
            {user.display_name}
          </span>
          {user.role === 'admin' && (
            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-[#00a884]/20 text-[#00a884]">
              ADMIN
            </span>
          )}
        </div>
        <span className="text-[11px] text-[#8696a0] shrink-0">User settings</span>
      </button>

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
